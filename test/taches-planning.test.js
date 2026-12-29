// Module C (serveur) : lancement fail-closed, transitions de statut, ordre des priorités,
// contrôle au départ du runner.
const assert = require("node:assert");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { EventEmitter } = require("node:events");
const { DatabaseSync } = require("node:sqlite");
const test = require("node:test");

const taches = require("../src/taches-vault");
const planning = require("../src/taches-planning");
const pc = require("../src/taches-vault-pc");
const { creerRouteurTaches } = require("../src/api-taches-vault");

const dossier = (nom) => fs.mkdtempSync(path.join(os.tmpdir(), `planning-${nom}-`));

function texteNote({ id, extra = "", corps = "Objectif du run." }) {
  return `---\ntags: [cockpit/tache]\nid: ${id}\nprojet: business-pipelines\ncriteres:\n  - Les tests passent\n${extra}---\n# Tâche ${id}\n\n${corps}\n`;
}

function recevoir(base, chemin, texte, frontmatter) {
  return taches.recevoirNote(base, { chemin, empreinte: pc.empreinteTexte(texte), frontmatter, ...pc.titreEtObjectif(texte, chemin) });
}

const fm = (id, plus = {}) => ({ tags: ["cockpit/tache"], id, projet: "business-pipelines", criteres: ["Les tests passent"], ...plus });

// Les trois tables du moteur que lit le suivi, réduites aux colonnes utilisées.
function magasin() {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE commands (id TEXT PRIMARY KEY, kind TEXT, status TEXT, run_id TEXT, payload_json TEXT, created_at TEXT);
    CREATE TABLE runs (id TEXT PRIMARY KEY, status TEXT);
    CREATE TABLE deliveries (run_id TEXT PRIMARY KEY, status TEXT, pr_number INTEGER);`);
  let n = 0;
  return {
    db,
    commande(id, { statut = "pending", runId = null } = {}) {
      n += 1;
      db.prepare("INSERT INTO commands VALUES (?, 'run.start', ?, ?, ?, ?)").run(`c${n}`, statut, runId,
        JSON.stringify({ mission: { resolution: { spec: { _tacheVault: { id } } } } }), new Date(Date.UTC(2026, 11, 14, 0, n)).toISOString());
    },
    run(id, statut) { db.prepare("INSERT OR REPLACE INTO runs VALUES (?, ?)").run(id, statut); },
    livraison(runId, statut, pr) { db.prepare("INSERT OR REPLACE INTO deliveries VALUES (?, ?, ?)").run(runId, statut, pr); },
  };
}

// ---------- transitions ----------

test("transitions de statut à partir du run et de la livraison", () => {
  const t = { recette: true };
  assert.strictEqual(planning.transition(t, null), null);
  assert.deepStrictEqual(planning.transition(t, { commandeStatut: "pending", runId: null }), { statut: "en-cours", phase: "developpement", run: null, pr: null });
  assert.deepStrictEqual(planning.transition(t, { runId: "r1", runStatut: "waiting_quota" }), { statut: "en-cours", phase: "developpement", run: "r1", pr: null });
  assert.deepStrictEqual(planning.transition(t, { runId: "r1", runStatut: "failed" }).phase, "bloque");
  assert.deepStrictEqual(planning.transition(t, { commandeStatut: "failed", runId: null }).phase, "bloque");
  assert.deepStrictEqual(planning.transition(t, { runId: "r1", runStatut: "succeeded", livraison: { statut: "pr_open", pr: 12 } }), { statut: "en-cours", phase: "fusion-attendue", run: "r1", pr: 12 });
  assert.deepStrictEqual(planning.transition(t, { runId: "r1", runStatut: "succeeded", livraison: { statut: "merged", pr: 12 } }), { statut: "en-cours", phase: "recette-attendue", run: "r1", pr: 12 });
  assert.deepStrictEqual(planning.transition({ recette: false }, { runId: "r1", runStatut: "succeeded", livraison: { statut: "merged", pr: 12 } }), { statut: "fait", phase: null, run: "r1", pr: 12 });
  assert.strictEqual(planning.transition(t, { runId: "r1", runStatut: "succeeded", livraison: { statut: "failed", pr: 12 } }).phase, "bloque");
  // Un run documentaire n'a jamais de livraison : il attend sa recette, pas une fusion.
  assert.deepStrictEqual(planning.transition(t, { runId: "r1", runStatut: "succeeded", livraison: null }), { statut: "en-cours", phase: "recette-attendue", run: "r1", pr: null });
});

test("le suivi de toutes les tâches, en une lecture, rend le dernier lancement de chacune", () => {
  const store = magasin();
  store.commande("T-0001", { statut: "done", runId: "r1" });
  store.run("r1", "failed");
  store.commande("T-0002", { statut: "done", runId: "r2" });
  store.run("r2", "succeeded");
  store.livraison("r2", "pr_open", 7);
  store.commande("T-0001", { statut: "done", runId: "r3" });
  store.run("r3", "running");
  // Une commande lancée hors du Planning n'est rattachée à aucune tâche.
  store.db.prepare("INSERT INTO commands VALUES ('autre', 'run.start', 'done', 'r9', ?, '2026-12-14T01:00:00.000Z')").run(JSON.stringify({ mission: { objectif: "x" } }));
  const parTache = planning.suivis(store);
  assert.deepStrictEqual([...parTache.keys()].sort(), ["T-0001", "T-0002"]);
  for (const id of ["T-0001", "T-0002"]) assert.deepStrictEqual(parTache.get(id), planning.suivi(store, id));
  assert.strictEqual(parTache.get("T-0001").runId, "r3");
  assert.deepStrictEqual(parTache.get("T-0002").livraison, { statut: "pr_open", pr: 7 });
  assert.strictEqual(planning.suivi(store, "T-0003"), null);
});

test("réconciliation : une vraie transition s'écrit, une valeur posée à la main reste, la recette clôt", () => {
  const base = path.join(dossier("rec"), "c.sqlite");
  const store = magasin();
  const texte = texteNote({ id: "T-0001" });
  recevoir(base, "a.md", texte, fm("T-0001"));
  assert.deepStrictEqual(planning.reconcilier({ base, store }), []);

  store.commande("T-0001", { statut: "taken", runId: "r1" });
  store.run("r1", "running");
  assert.deepStrictEqual(planning.reconcilier({ base, store }), ["T-0001"]);
  const [e] = taches.ecrituresEnAttente(base);
  assert.deepStrictEqual(e.champs, { statut: "en-cours", phase: "developpement", run: "r1", pr: null });
  taches.rendreEcriture(base, e.seq, "ok");
  // La note renvoyée porte l'écriture : plus rien à écrire.
  const ecrite = texteNote({ id: "T-0001", extra: "statut: en-cours\nphase: developpement\nrun: \"r1\"\n" });
  recevoir(base, "a.md", ecrite, fm("T-0001", { statut: "en-cours", phase: "developpement", run: "r1" }));
  assert.deepStrictEqual(planning.reconcilier({ base, store }), []);

  // Raphaël met la phase à « bloque » à la main : le cockpit ne la réécrit pas tant que le run ne bouge pas.
  recevoir(base, "a.md", ecrite.replace("developpement", "bloque"), fm("T-0001", { statut: "en-cours", phase: "bloque", run: "r1" }));
  assert.strictEqual(taches.tache(base, "T-0001").horsCockpit, true);
  assert.deepStrictEqual(planning.reconcilier({ base, store }), []);

  // Le run réussit, la PR est fusionnée : recette attendue.
  store.run("r1", "succeeded");
  store.livraison("r1", "merged", 42);
  planning.reconcilier({ base, store });
  const e2 = taches.ecrituresEnAttente(base)[0];
  assert.deepStrictEqual(e2.champs, { statut: "en-cours", phase: "recette-attendue", run: "r1", pr: 42 });
  taches.rendreEcriture(base, e2.seq, "ok");
  const enRecette = texteNote({ id: "T-0001", extra: "statut: en-cours\nphase: recette-attendue\nrun: \"r1\"\npr: 42\n" });
  recevoir(base, "a.md", enRecette, fm("T-0001", { statut: "en-cours", phase: "recette-attendue", run: "r1", pr: 42 }));
  assert.throws(() => planning.validerRecette(base, "T-0001", "0".repeat(64)), planning.RefusLancement);
  planning.validerRecette(base, "T-0001", pc.empreinteTexte(enRecette));
  const e3 = taches.ecrituresEnAttente(base)[0];
  assert.deepStrictEqual(e3.champs, { statut: "fait", phase: null });
  taches.rendreEcriture(base, e3.seq, "ok");
  recevoir(base, "a.md", enRecette.replace("statut: en-cours\nphase: recette-attendue", "statut: fait\nphase:"), fm("T-0001", { statut: "fait", run: "r1", pr: 42 }));
  assert.deepStrictEqual(planning.reconcilier({ base, store }), []);
});

test("l'ordre du Planning réécrit priorite par pas de 10, seulement pour les notes déplacées", () => {
  const base = path.join(dossier("ordre"), "c.sqlite");
  for (const [i, id] of ["T-0001", "T-0002", "T-0003"].entries()) recevoir(base, `${id}.md`, texteNote({ id, extra: `priorite: ${(i + 1) * 10}\n` }), fm(id, { priorite: (i + 1) * 10 }));
  assert.deepStrictEqual(planning.ordonner(base, ["T-0001", "T-0003", "T-0002"]), { ecrites: 2 });
  assert.deepStrictEqual(taches.ecrituresEnAttente(base).map((e) => [e.id, e.champs]), [["T-0003", { priorite: 20 }], ["T-0002", { priorite: 30 }]]);
  // Avant le passage de l'agent PC, la liste suit déjà l'ordre demandé, et le même ordre
  // renvoyé (double geste, relecture du flux) n'enfile rien de plus.
  assert.deepStrictEqual(taches.lister(base).map((t) => t.id), ["T-0001", "T-0003", "T-0002"]);
  assert.strictEqual(taches.tache(base, "T-0003").priorite, 20);
  assert.deepStrictEqual(planning.ordonner(base, ["T-0001", "T-0003", "T-0002"]), { ecrites: 0 });
  assert.strictEqual(taches.nombreEcritures(base), 2);
  assert.throws(() => planning.ordonner(base, ["T-0001", "T-0001"]), (e) => e.code === 400);
  assert.throws(() => planning.ordonner(base, ["T-0009"]), (e) => e.code === 409);
});

// ---------- lancement ----------

function planificateurFactice({ statut = "lancable", lancees = [] } = {}) {
  class RefusPlan extends Error {}
  return {
    RefusPlan,
    lancees,
    planifier: ({ spec }) => ({ proposition: { statut, empreinte: "e".repeat(64), blocages: statut === "bloque" ? [{ message: "Aucun pipeline attaché." }] : [],
      plan: statut === "bloque" ? null : { pipeline: { titre: "Développement" }, avertissements: statut === "degrade" ? ["Relais indisponible."] : [] }, spec } }),
    lancer: ({ corps }) => { lancees.push(corps); return { id: `cmd-${lancees.length}`, status: "pending" }; },
  };
}

// Un agent PC qui répond aux contrôles sur le vault donné.
function agentPc(base, vault, signal) {
  signal.on("controle", (seq) => setImmediate(() => {
    const c = taches.controlesEnAttente(base).find((x) => x.seq === seq);
    if (!c) return;
    taches.rendreControle(base, seq, pc.verifierControle(vault, c));
    signal.emit(`controle:${seq}`);
  }));
}

function preparer() {
  const base = path.join(dossier("lance"), "c.sqlite");
  const vault = dossier("vault");
  const store = magasin();
  const ecrire = (chemin, texte, frontmatter) => {
    fs.writeFileSync(path.join(vault, chemin), texte);
    recevoir(base, chemin, texte, frontmatter);
    return pc.empreinteTexte(texte);
  };
  return { base, vault, store, ecrire };
}

const lancer = (o, plus = {}) => planning.lancer({ base: o.base, store: o.store, qui: { par: "op", canal: "tailnet" },
  planification: { params: {}, etat: {}, verifierBackend: () => {} }, delaiControleMs: 200, ...plus });

test("les refus du lancement, chacun avec son motif", async () => {
  const o = preparer();
  const signal = new EventEmitter();
  agentPc(o.base, o.vault, signal);
  const plan = planificateurFactice();
  const motif = async (plus) => {
    try {
      await lancer(o, { planificateur: plan, signal, ...plus });
    } catch (err) {
      assert.ok(err instanceof planning.RefusLancement, err.message);
      return err.message;
    }
    return "lancé";
  };
  const emp = o.ecrire("a.md", texteNote({ id: "T-0001" }), fm("T-0001"));
  assert.match(await motif({ id: "T-0099", empreinte: emp }), /n'est plus dans le vault/);
  assert.match(await motif({ id: "T-0001", empreinte: "0".repeat(64) }), /a changé depuis son affichage/);
  const vide = o.ecrire("b.md", texteNote({ id: "T-0002", corps: "" }), fm("T-0002"));
  assert.match(await motif({ id: "T-0002", empreinte: vide }), /objectif du run est vide/);
  const dep = o.ecrire("c.md", texteNote({ id: "T-0003", extra: "depend: [T-0001]\n" }), fm("T-0003", { depend: ["T-0001"] }));
  assert.match(await motif({ id: "T-0003", empreinte: dep }), /Dépendances pas encore terminées : T-0001/);
  const sansCritere = o.ecrire("d.md", texteNote({ id: "T-0004" }), fm("T-0004", { criteres: [] }));
  assert.match(await motif({ id: "T-0004", empreinte: sansCritere }), /aucun critère/);
  // Le statut de la note est contrôlé par le serveur, pas seulement par l'écran.
  const statut = (n, extra, plus) => o.ecrire(`s${n}.md`, texteNote({ id: `T-01${n}`, extra }), fm(`T-01${n}`, plus));
  const fait = statut(10, "statut: fait\n", { statut: "fait" });
  assert.match(await motif({ id: "T-0110", empreinte: fait }), /T-0110 est terminée/);
  const recette = statut(11, "statut: en-cours\nphase: recette-attendue\n", { statut: "en-cours", phase: "recette-attendue" });
  assert.match(await motif({ id: "T-0111", empreinte: recette }), /T-0111 est déjà en cours/);
  const echec = statut(12, "statut: en-cours\nphase: bloque\nrun: \"r-12\"\n", { statut: "en-cours", phase: "bloque", run: "r-12" });
  assert.match(await motif({ id: "T-0112", empreinte: echec }), /run de T-0112 est en échec : relance-le depuis la page Run/);
  assert.match(await motif({ id: "T-0001", empreinte: emp, planificateur: planificateurFactice({ statut: "degrade" }) }), /Pas de pipeline unique et sain.*Relais indisponible/);
  assert.match(await motif({ id: "T-0001", empreinte: emp, planificateur: planificateurFactice({ statut: "bloque" }) }), /Aucun pipeline attaché/);
  // Le PC ne répond pas : refus après le délai, et le contrôle est abandonné.
  assert.match(await motif({ id: "T-0001", empreinte: emp, signal: new EventEmitter() }), /n'a pas confirmé la note en 10 s/);
  assert.deepStrictEqual(taches.controlesEnAttente(o.base), []);
  // Modifiée hors d'Obsidian : le disque ne correspond plus à l'instantané.
  fs.appendFileSync(path.join(o.vault, "a.md"), "ajout depuis le téléphone\n");
  assert.match(await motif({ id: "T-0001", empreinte: emp }), /modifiée hors d'Obsidian/);
  assert.strictEqual(plan.lancees.length, 0);

  // Run déjà actif.
  o.store.commande("T-0005", { statut: "pending" });
  const actif = o.ecrire("e.md", texteNote({ id: "T-0005" }), fm("T-0005"));
  assert.match(await motif({ id: "T-0005", empreinte: actif }), /Un run est déjà actif pour T-0005/);
});

test("un lancement accepté porte l'objectif mot pour mot et la référence de la note", async () => {
  const o = preparer();
  const signal = new EventEmitter();
  agentPc(o.base, o.vault, signal);
  const plan = planificateurFactice();
  const corps = "Ajouter la page.\n\n- avec une liste\n- et du **gras**";
  const emp = o.ecrire("a.md", texteNote({ id: "T-0001", corps }), fm("T-0001"));
  const r = await lancer(o, { planificateur: plan, signal, id: "T-0001", empreinte: emp });
  assert.deepStrictEqual(r, { commande: { id: "cmd-1", statut: "pending" }, pipeline: "Développement" });
  const [demande] = plan.lancees;
  assert.strictEqual(demande.spec.objectif, corps);
  assert.deepStrictEqual(demande.spec.criteres, ["Les tests passent"]);
  assert.strictEqual(demande.spec.projectId, "business-pipelines");
  assert.strictEqual(demande.accepterDegrade, false);
  assert.strictEqual(demande.spec.agents, undefined);
  const ref = demande.spec.contexte._tacheVault;
  assert.deepStrictEqual([ref.id, ref.chemin, ref.empreinte], ["T-0001", "a.md", emp]);
  assert.deepStrictEqual(taches.ecrituresEnAttente(o.base).at(-1).champs, { statut: "en-cours", phase: "developpement" });

  // Au départ du runner : contenu inchangé, puis note modifiée, puis note retirée.
  const mission = { resolution: { spec: { _tacheVault: ref } } };
  planning.verifierDepart(mission, o.base);
  planning.verifierDepart({ resolution: { spec: {} } }, o.base);
  recevoir(o.base, "a.md", texteNote({ id: "T-0001", corps: "Autre objectif" }), fm("T-0001"));
  assert.throws(() => planning.verifierDepart(mission, o.base), /a changé depuis son lancement/);
  taches.retirerNote(o.base, "a.md");
  assert.throws(() => planning.verifierDepart(mission, o.base), /n'est plus dans le vault/);
});

test("par HTTP : opérateur exigé, contrôle par l'agent PC en requête gardée ouverte", async (t) => {
  const o = preparer();
  const JETON = "jeton";
  const json = (res, code, corps) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(corps)); };
  const lireCorps = async (req) => { const m = []; for await (const x of req) m.push(x); return JSON.parse(Buffer.concat(m).toString("utf8") || "{}"); };
  const plan = planificateurFactice();
  const routeur = creerRouteurTaches({ base: o.base, jetonSha256: crypto.createHash("sha256").update(JETON).digest("hex"), json, corpsAgent: lireCorps,
    attenteControleMs: 300,
    planning: { store: () => o.store, corpsJson: lireCorps, origineAutorisee: (req) => req.headers.origin === "https://cockpit", operateur: (qui) => qui?.par === "op",
      planificateur: plan, planification: () => ({ params: {}, etat: {}, verifierBackend: () => {} }), delaiControleMs: 3000 } });
  const serveur = http.createServer(async (req, res) => {
    const qui = { par: req.headers["x-qui"] || "", canal: "tailnet" };
    if (!(await routeur.router(req, res, req.url.split("?")[0], qui))) json(res, 404, {});
  });
  await new Promise((r) => serveur.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${serveur.address().port}`;
  let continuer = true;
  t.after(() => { continuer = false; serveur.close(); });

  const emp = o.ecrire("a.md", texteNote({ id: "T-0001" }), fm("T-0001"));
  const poster = (chemin, corps, entetes = {}) => fetch(`${url}${chemin}`, { method: "POST", headers: { "content-type": "application/json", origin: "https://cockpit", "x-qui": "op", ...entetes }, body: JSON.stringify(corps) });
  assert.strictEqual((await poster("/api/taches/T-0001/lancer", { empreinte: emp }, { "x-qui": "visiteur" })).status, 403);
  assert.strictEqual((await poster("/api/taches/T-0001/lancer", { empreinte: emp }, { origin: "https://autre" })).status, 403);

  // Réordonner écrit aussi dans les notes : un visiteur du tailnet ne le peut pas.
  for (const action of ["/api/taches/priorites", "/api/taches/T-0001/recette"]) {
    assert.strictEqual((await poster(action, { ordre: ["T-0001"], empreinte: emp }, { "x-qui": "visiteur" })).status, 403, action);
  }
  assert.strictEqual(taches.nombreEcritures(o.base), 0);
  const ordonnee = await poster("/api/taches/priorites", { ordre: ["T-0001"] });
  assert.deepStrictEqual([ordonnee.status, await ordonnee.json()], [200, { ecrites: 1 }]);

  const nas = pc.clientNas({ cockpit: url, jeton: JETON });
  const boucle = pc.suivreControles({ vault: o.vault, nas, continuer: () => continuer, pauseMs: 50 });
  const r = await poster("/api/taches/T-0001/lancer", { empreinte: emp });
  assert.strictEqual(r.status, 202, await r.clone().text());
  assert.deepStrictEqual((await r.json()).commande, { id: "cmd-1", statut: "pending" });

  const liste = await (await fetch(`${url}/api/taches`)).json();
  assert.strictEqual(liste.taches[0].lancement, null);
  o.store.commande("T-0001", { statut: "pending" });
  const apres = await (await fetch(`${url}/api/taches`)).json();
  assert.strictEqual(apres.taches[0].lancement.actif, true);
  assert.strictEqual((await poster("/api/taches/T-0001/lancer", { empreinte: emp })).status, 409);
  continuer = false;
  await boucle;
});
