// Module B : instantané des tâches sur le NAS, agent PC et trajet complet plugin -> PC -> NAS -> note.
const assert = require("node:assert");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { Readable } = require("node:stream");
const test = require("node:test");

const taches = require("../src/taches-vault");
const pc = require("../src/taches-vault-pc");
const { creerRouteurTaches } = require("../src/api-taches-vault");

const JETON = "jeton-de-test";
const JETON_SHA = crypto.createHash("sha256").update(JETON).digest("hex");

function dossier(nom) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `taches-${nom}-`));
}

function texteNote({ id = null, extra = "", titre = "Ajouter la page", corps = "Objectif du run.\n\nDeuxième ligne." } = {}) {
  return `---\ntags: [cockpit/tache]\n${id ? `id: ${id}\n` : ""}projet: business-pipelines\npriorite: 30\n${extra}---\n# ${titre}\n\n${corps}\n`;
}

function ecrire(vault, chemin, texte) {
  fs.mkdirSync(path.dirname(path.join(vault, chemin)), { recursive: true });
  fs.writeFileSync(path.join(vault, chemin), texte);
}

// Le frontmatter tel qu'Obsidian l'analyse pour les notes de ces tests.
function fmDe(texte) {
  const fm = {};
  for (const ligne of pc.decouper(texte).frontmatter.split("\n")) {
    const m = ligne.match(/^(\w+):\s*(.*)$/);
    if (!m) continue;
    fm[m[1]] = m[1] === "tags" ? m[2].replace(/[[\]]/g, "").split(",").map((t) => t.trim()) : /^\d+$/.test(m[2]) ? Number(m[2]) : m[2].replace(/^"(.*)"$/, "$1");
  }
  return fm;
}

const noteNas = (chemin, texte, plus = {}) => ({
  chemin, empreinte: pc.empreinteTexte(texte), frontmatter: fmDe(texte), ...pc.titreEtObjectif(texte, chemin), ...plus,
});

// ---------- instantané NAS ----------

test("une note sans id reçoit un id et une écriture qui le pose", () => {
  const base = path.join(dossier("nas"), "c.sqlite");
  const texte = texteNote();
  const r = taches.recevoirNote(base, noteNas("Tâches/a.md", texte));
  assert.strictEqual(r.id, "T-0001");
  const [e] = taches.ecrituresEnAttente(base);
  assert.deepStrictEqual(e.champs, { id: "T-0001" });
  assert.strictEqual(e.empreinteAttendue, pc.empreinteTexte(texte));
  // Renvoyée sans id (écriture pas encore faite) : même tâche, pas de second id ni de seconde écriture.
  assert.strictEqual(taches.recevoirNote(base, noteNas("Tâches/a.md", texte)).id, "T-0001");
  assert.strictEqual(taches.ecrituresEnAttente(base).length, 1);
  const [t] = taches.lister(base);
  assert.strictEqual(t.titre, "Ajouter la page");
  assert.strictEqual(t.objectif, "Objectif du run.\n\nDeuxième ligne.");
  assert.strictEqual(t.idDansNote, false);
  assert.strictEqual(t.recette, true);
});

test("un id porté par une autre note est refusé, un renommage garde la tâche", () => {
  const base = path.join(dossier("nas"), "c.sqlite");
  taches.recevoirNote(base, noteNas("a.md", texteNote({ id: "T-0042" })));
  assert.throws(() => taches.recevoirNote(base, noteNas("copie.md", texteNote({ id: "T-0042" }))), (e) => e.code === 409);
  taches.recevoirNote(base, noteNas("b.md", texteNote({ id: "T-0042" }), { ancienChemin: "a.md" }));
  assert.deepStrictEqual(taches.lister(base).map((t) => [t.id, t.chemin]), [["T-0042", "b.md"]]);
  // Le prochain id ne reprend pas un numéro existant.
  assert.strictEqual(taches.recevoirNote(base, noteNas("c.md", texteNote())).id, "T-0043");
});

test("une note sans le tag ou hors contrat est refusée", () => {
  const base = path.join(dossier("nas"), "c.sqlite");
  const n = noteNas("a.md", texteNote());
  assert.throws(() => taches.recevoirNote(base, { ...n, frontmatter: { tags: ["autre"] } }), (e) => e.code === 400);
  assert.throws(() => taches.recevoirNote(base, { ...n, chemin: "../hors.md" }), (e) => e.code === 400);
  assert.throws(() => taches.recevoirNote(base, { ...n, empreinte: "abc" }), (e) => e.code === 400);
});

test("l'inventaire remplace l'instantané en entier, ou pas du tout", () => {
  const base = path.join(dossier("nas"), "c.sqlite");
  taches.recevoirNote(base, noteNas("ancienne.md", texteNote({ id: "T-0001" })));
  const sansId = noteNas("nouvelle.md", texteNote());
  const avecId = noteNas("gardee.md", texteNote({ id: "T-0005" }));
  // Une note invalide annule tout : l'ancienne tâche reste.
  assert.throws(() => taches.remplacerInventaire(base, [avecId, { ...sansId, empreinte: "x" }]), (e) => e.code === 400);
  assert.deepStrictEqual(taches.lister(base).map((t) => t.id), ["T-0001"]);
  const r = taches.remplacerInventaire(base, [sansId, avecId]);
  assert.deepStrictEqual(r, { taches: 2, retirees: 1 });
  assert.deepStrictEqual(taches.lister(base).map((t) => [t.id, t.chemin]).sort(), [["T-0005", "gardee.md"], ["T-0006", "nouvelle.md"]]);
});

test("une modification humaine d'un champ du cockpit est signalée, pas écrasée", () => {
  const base = path.join(dossier("nas"), "c.sqlite");
  const texte = texteNote({ id: "T-0001" });
  taches.recevoirNote(base, noteNas("a.md", texte));
  const { seq } = taches.demanderEcriture(base, "T-0001", { statut: "en-cours", phase: "developpement" });
  assert.throws(() => taches.demanderEcriture(base, "T-0001", { corps: "x" }), (e) => e.code === 400);
  taches.rendreEcriture(base, seq, "ok");
  taches.recevoirNote(base, noteNas("a.md", texteNote({ id: "T-0001", extra: "statut: en-cours\nphase: developpement\n" })));
  assert.strictEqual(taches.lister(base)[0].horsCockpit, false);
  taches.recevoirNote(base, noteNas("a.md", texteNote({ id: "T-0001", extra: "statut: fait\nphase: developpement\n" })));
  assert.strictEqual(taches.lister(base)[0].horsCockpit, true);
  assert.strictEqual(taches.ecrituresEnAttente(base).length, 0);
});

// ---------- agent PC ----------

test("écriture conditionnelle : appliquée sur la bonne version, conflit sinon, corps intact", () => {
  const vault = dossier("vault");
  const texte = texteNote({ extra: "statut: a-faire   # commentaire\n" });
  ecrire(vault, "Tâches/a.md", texte);
  const empreinte = pc.empreinteTexte(texte);
  assert.strictEqual(pc.appliquerEcriture(vault, { chemin: "Tâches/a.md", empreinteAttendue: "0".repeat(64), champs: { id: "T-0001" } }), "conflit");
  assert.strictEqual(fs.readFileSync(path.join(vault, "Tâches/a.md"), "utf8"), texte);
  assert.strictEqual(pc.appliquerEcriture(vault, { chemin: "Tâches/absente.md", empreinteAttendue: empreinte, champs: { id: "T-0001" } }), "absente");
  assert.strictEqual(pc.appliquerEcriture(vault, { chemin: "Tâches/a.md", empreinteAttendue: empreinte, champs: { id: "T-0001", statut: "en-cours", run: "1234", pr: 12 } }), "ok");
  const apres = fs.readFileSync(path.join(vault, "Tâches/a.md"), "utf8");
  assert.match(apres, /\nid: T-0001\n/);
  assert.match(apres, /\nstatut: en-cours\n/);
  assert.match(apres, /\nrun: "1234"\n/);
  assert.match(apres, /\npr: 12\n/);
  assert.strictEqual(pc.decouper(apres).corps, pc.decouper(texte).corps);
  // Aucun fichier temporaire ne reste à côté de la note.
  assert.deepStrictEqual(fs.readdirSync(path.join(vault, "Tâches")), ["a.md"]);
});

test("un acquittement perdu ne transforme pas une écriture appliquée en conflit", async () => {
  const base = path.join(dossier("nas"), "c.sqlite");
  const vault = dossier("vault");
  const texteA = texteNote({ id: "T-0001" });
  const texteB = texteNote({ id: "T-0002" });
  ecrire(vault, "Tâches/a.md", texteA);
  ecrire(vault, "Tâches/b.md", texteB);
  taches.recevoirNote(base, noteNas("Tâches/a.md", texteA));
  taches.recevoirNote(base, noteNas("Tâches/b.md", texteB));
  taches.demanderEcriture(base, "T-0001", { statut: "en-cours", run: "r1" });
  taches.demanderEcriture(base, "T-0002", { priorite: 5 });
  const rendus = [];
  const rendreNas = async (seq, resultat, empreinte) => {
    rendus.push([seq, resultat]);
    return taches.rendreEcriture(base, seq, resultat, Date.now(), empreinte ?? null);
  };
  // Premier tour : la note a est écrite, mais son acquittement n'atteint pas le NAS.
  const [ea, eb] = taches.ecrituresEnAttente(base);
  const perdu = { ecritures: async () => ({ ecritures: [ea, eb] }), rendre: async (seq, ...r) => { if (seq === ea.seq) throw new Error("NAS injoignable"); return rendreNas(seq, ...r); } };
  assert.strictEqual(await pc.traiterEcritures({ vault, nas: perdu }), 1);
  // L'écriture suivante du lot a quand même été traitée.
  assert.deepStrictEqual(rendus, [[eb.seq, "ok"]]);
  const ecritA = fs.readFileSync(path.join(vault, "Tâches/a.md"), "utf8");
  assert.match(ecritA, /\nstatut: en-cours\n/);
  // Tour suivant : le NAS redonne l'écriture, le PC la reconnaît appliquée et rend « ok ».
  const [redonnee] = taches.ecrituresEnAttente(base);
  assert.strictEqual(redonnee.seq, ea.seq);
  const nas = { ecritures: async () => ({ ecritures: [redonnee] }), rendre: rendreNas };
  assert.strictEqual(await pc.traiterEcritures({ vault, nas }), 1);
  assert.deepStrictEqual(rendus.at(-1), [ea.seq, "ok"]);
  assert.strictEqual(fs.readFileSync(path.join(vault, "Tâches/a.md"), "utf8"), ecritA);
  assert.strictEqual(taches.nombreEcritures(base), 0);
  // Une écriture dont un champ a été changé à la main reste un conflit.
  ecrire(vault, "Tâches/a.md", ecritA.replace("statut: en-cours", "statut: fait"));
  assert.strictEqual(pc.appliquerEcriture(vault, { chemin: "Tâches/a.md", empreinteAttendue: redonnee.empreinteAttendue, champs: { statut: "en-cours", run: "r1" } }), "conflit");
});

test("une demande arrivée pendant qu'une écriture est remise au PC attend derrière elle", async () => {
  const base = path.join(dossier("nas"), "c.sqlite");
  const vault = dossier("vault");
  const texte = texteNote({ id: "T-0001" });
  ecrire(vault, "Tâches/a.md", texte);
  taches.recevoirNote(base, noteNas("Tâches/a.md", texte));
  taches.demanderEcriture(base, "T-0001", { priorite: 20 });
  // Le PC lit la file : l'écriture est remise, elle s'applique peut-être déjà.
  const [remise] = taches.ecrituresEnAttente(base);
  assert.deepStrictEqual(remise.champs, { priorite: 20 });
  // Le cockpit demande un autre champ avant le retour du PC : rien n'est fusionné dans la remise.
  taches.demanderEcriture(base, "T-0001", { statut: "en-cours" });
  assert.deepStrictEqual(taches.ecrituresEnAttente(base).map((e) => [e.seq, e.champs]), [[remise.seq, { priorite: 20 }]]);
  // Le PC applique la remise et rend l'empreinte écrite ; seul priorite compte comme écrit.
  const nas = { ecritures: async () => ({ ecritures: [remise] }), rendre: async (seq, resultat, empreinte) => taches.rendreEcriture(base, seq, resultat, Date.now(), empreinte ?? null) };
  assert.strictEqual(await pc.traiterEcritures({ vault, nas }), 1);
  const ecrit = fs.readFileSync(path.join(vault, "Tâches/a.md"), "utf8");
  assert.match(ecrit, /\npriorite: 20\n/);
  assert.doesNotMatch(ecrit, /statut:/);
  // La demande suivante est rebasée sur la version écrite, puis s'applique.
  const [suivante] = taches.ecrituresEnAttente(base);
  assert.deepStrictEqual(suivante.champs, { statut: "en-cours" });
  assert.strictEqual(suivante.empreinteAttendue, pc.empreinteTexte(ecrit));
  const nas2 = { ...nas, ecritures: async () => ({ ecritures: [suivante] }) };
  assert.strictEqual(await pc.traiterEcritures({ vault, nas: nas2 }), 1);
  assert.match(fs.readFileSync(path.join(vault, "Tâches/a.md"), "utf8"), /\nstatut: en-cours\n/);
  assert.strictEqual(taches.nombreEcritures(base), 0);
  // Une empreinte sans « ok » est refusée.
  assert.throws(() => taches.rendreEcriture(base, suivante.seq, "conflit", Date.now(), "a".repeat(64)), (e) => e.code === 400);
});

test("une valeur sur plusieurs lignes ou un chemin hors du vault n'est jamais réécrit", () => {
  const vault = dossier("vault");
  const texte = texteNote({ extra: "phase:\n  - bloque\n" });
  ecrire(vault, "a.md", texte);
  assert.strictEqual(pc.appliquerEcriture(vault, { chemin: "a.md", empreinteAttendue: pc.empreinteTexte(texte), champs: { phase: "developpement" } }), "conflit");
  assert.strictEqual(fs.readFileSync(path.join(vault, "a.md"), "utf8"), texte);
  assert.throws(() => pc.appliquerEcriture(vault, { chemin: "../x.md", empreinteAttendue: "0".repeat(64), champs: {} }), pc.Ecart);
  assert.strictEqual(pc.avecChamps("---\r\ntags: [cockpit/tache]\r\n---\r\ncorps\r\n", { statut: "fait" }), "---\r\ntags: [cockpit/tache]\r\nstatut: fait\r\n---\r\ncorps\r\n");
});

function requete({ adresse = "127.0.0.1", entetes = {}, corps = {}, url = "/taches", methode = "POST" }) {
  const req = Readable.from([Buffer.from(JSON.stringify(corps))]);
  Object.assign(req, { method: methode, url, socket: { remoteAddress: adresse }, headers: { "content-type": "application/json", ...entetes } });
  let fin;
  const termine = new Promise((r) => { fin = r; });
  const res = {
    writeHead(code) { this.code = code; },
    end(texte) { fin({ code: this.code, corps: JSON.parse(texte) }); },
  };
  return { req, res, termine };
}

async function appeler(gestionnaire, options) {
  const { req, res, termine } = requete(options);
  await gestionnaire(req, res);
  return termine;
}

test("l'agent refuse ce qui ne vient pas de la boucle locale ou d'Obsidian", async () => {
  const appels = [];
  const g = pc.creerGestionnaire({ vault: dossier("vault"), nas: { note: async (n) => appels.push(n), retrait: async () => {}, inventaire: async () => {} } });
  assert.strictEqual((await appeler(g, { adresse: "192.168.1.20", corps: { type: "evenements", evenements: [] } })).code, 403);
  assert.strictEqual((await appeler(g, { entetes: { origin: "https://site.example" }, corps: { type: "evenements", evenements: [] } })).code, 403);
  assert.strictEqual((await appeler(g, { entetes: { "content-type": "text/plain" } })).code, 415);
  assert.strictEqual((await appeler(g, { entetes: { origin: "app://obsidian.md" }, corps: { type: "evenements", evenements: [] } })).code, 200);
  assert.strictEqual(appels.length, 0);
});

test("l'agent ne relaie qu'une note vérifiée sur le disque", async () => {
  const vault = dossier("vault");
  const texte = texteNote({ id: "T-0001" });
  ecrire(vault, "a.md", texte);
  const relayees = [];
  const retraits = [];
  const g = pc.creerGestionnaire({ vault, nas: { note: async (n) => (relayees.push(n), { id: "T-0001" }), retrait: async (r) => retraits.push(r), inventaire: async () => {} } });
  const ev = { type: "note", chemin: "a.md", empreinte: pc.empreinteTexte(texte), frontmatter: { ...fmDe(texte), position: { start: 0 } } };
  const forgee = { type: "note", chemin: "inventee.md", empreinte: "0".repeat(64), frontmatter: { tags: ["cockpit/tache"] } };
  const perimee = { ...ev, empreinte: "1".repeat(64) };
  const retraitFaux = { type: "retrait", chemin: "a.md" };
  const { corps } = await appeler(g, { corps: { type: "evenements", evenements: [ev, forgee, perimee, retraitFaux] } });
  assert.deepStrictEqual(corps.resultats.map((r) => r.ok), [true, false, false, false]);
  assert.strictEqual(relayees.length, 1);
  assert.strictEqual(relayees[0].objectif, "Objectif du run.\n\nDeuxième ligne.");
  assert.ok(!("position" in relayees[0].frontmatter));
  // Tag retiré : le retrait passe.
  ecrire(vault, "a.md", texte.replace("tags: [cockpit/tache]", "tags: [archive]"));
  const { corps: c2 } = await appeler(g, { corps: { type: "evenements", evenements: [retraitFaux] } });
  assert.strictEqual(c2.resultats[0].ok, true);
  assert.deepStrictEqual(retraits, [{ chemin: "a.md" }]);
});

test("une panne passagère du NAS est marquée à renvoyer, un refus du NAS non", async () => {
  const vault = dossier("vault");
  const texte = texteNote({ id: "T-0001" });
  ecrire(vault, "a.md", texte);
  const ev = { type: "note", chemin: "a.md", empreinte: pc.empreinteTexte(texte), frontmatter: fmDe(texte) };
  const avecStatut = (statut) => pc.creerGestionnaire({ vault, nas: {
    note: async () => { throw Object.assign(new Error(`HTTP ${statut}`), statut ? { statut } : {}); },
    retrait: async () => {}, inventaire: async () => {},
  } });
  const resultat = async (statut) => (await appeler(avecStatut(statut), { corps: { type: "evenements", evenements: [ev] } })).corps.resultats[0];
  assert.strictEqual((await resultat(503)).transitoire, true);
  assert.strictEqual((await resultat(undefined)).transitoire, true);
  assert.strictEqual((await resultat(409)).transitoire, undefined);
});

test("le tag est reconnu sur le disque quelle que soit l'écriture de la liste", () => {
  const vault = dossier("vault");
  const formes = ["tags: cockpit/tache,autre", "tags: [cockpit/tache,autre]", "tags: [autre,cockpit/tache]", "tags: autre, cockpit/tache", "tags:\n  - autre\n  - cockpit/tache"];
  for (const [i, forme] of formes.entries()) {
    const texte = `---\n${forme}\nid: T-0001\n---\n# T\n\ncorps\n`;
    ecrire(vault, `f${i}.md`, texte);
    assert.doesNotThrow(() => pc.noteVerifiee(vault, { chemin: `f${i}.md`, empreinte: pc.empreinteTexte(texte), frontmatter: { tags: ["autre", "cockpit/tache"], id: "T-0001" } }), forme);
  }
  const sans = "---\ntags: cockpit/tacheX\n---\ncorps\n";
  ecrire(vault, "x.md", sans);
  assert.throws(() => pc.noteVerifiee(vault, { chemin: "x.md", empreinte: pc.empreinteTexte(sans), frontmatter: { tags: ["cockpit/tache"] } }));
});

test("au-delà de 500 événements, le reste n'est pas relayé mais marqué à renvoyer", async () => {
  const relayes = [];
  const g = pc.creerGestionnaire({ vault: dossier("vault"), nas: { note: async () => {}, retrait: async (r) => relayes.push(r), inventaire: async () => {} } });
  const evenements = Array.from({ length: 501 }, (_, i) => ({ type: "retrait", chemin: `n${i}.md` }));
  const { code, corps } = await appeler(g, { corps: { type: "evenements", evenements } });
  assert.strictEqual(code, 200);
  assert.strictEqual(corps.resultats.length, 501);
  assert.deepStrictEqual(corps.resultats[500], { chemin: "n500.md", ok: false, transitoire: true, erreur: "lot de plus de 500 événements : à renvoyer" });
  assert.ok(corps.resultats.slice(0, 500).every((r) => !r.transitoire));
});

// ---------- trajet complet ----------

async function nasDeTest(base) {
  const json = (res, code, corps) => {
    res.writeHead(code, { "Content-Type": "application/json" });
    res.end(JSON.stringify(corps));
  };
  const corpsAgent = async (req) => {
    const morceaux = [];
    for await (const m of req) morceaux.push(m);
    return JSON.parse(Buffer.concat(morceaux).toString("utf8") || "{}");
  };
  const routeur = creerRouteurTaches({ base, jetonSha256: JETON_SHA, json, corpsAgent, battementMs: 50 });
  const serveur = http.createServer(async (req, res) => {
    if (!(await routeur.router(req, res, req.url.split("?")[0]))) json(res, 404, { erreur: "route inconnue" });
  });
  await new Promise((r) => serveur.listen(0, "127.0.0.1", r));
  return { serveur, url: `http://127.0.0.1:${serveur.address().port}`, routeur };
}

test("trajet complet : inventaire, id posé dans la note, renommage, retrait, flux", async (t) => {
  const base = path.join(dossier("nas"), "c.sqlite");
  const vault = dossier("vault");
  const { serveur, url, routeur } = await nasDeTest(base);
  t.after(() => serveur.close());
  const maj = [];
  routeur.signal.on("maj", (m) => maj.push(m.raison));

  const refuse = await fetch(`${url}/api/taches/vault/ecritures`, { headers: { Authorization: "Bearer faux" } });
  assert.strictEqual(refuse.status, 401);

  const nas = pc.clientNas({ cockpit: url, jeton: JETON });
  const g = pc.creerGestionnaire({ vault, nas });
  const texte = texteNote();
  ecrire(vault, "Tâches/a.md", texte);
  const inv = await appeler(g, { corps: { type: "inventaire", notes: [{ chemin: "Tâches/a.md", empreinte: pc.empreinteTexte(texte), frontmatter: fmDe(texte) }] } });
  assert.strictEqual(inv.code, 200);

  // La boucle du pont vault applique l'écriture de l'id, puis le plugin renvoie la note.
  assert.strictEqual(await pc.traiterEcritures({ vault, nas }), 1);
  const avecId = fs.readFileSync(path.join(vault, "Tâches/a.md"), "utf8");
  assert.match(avecId, /\nid: T-0001\n/);
  fs.renameSync(path.join(vault, "Tâches/a.md"), path.join(vault, "Tâches/b.md"));
  const ev = { type: "note", chemin: "Tâches/b.md", ancienChemin: "Tâches/a.md", empreinte: pc.empreinteTexte(avecId), frontmatter: fmDe(avecId) };
  assert.deepStrictEqual((await appeler(g, { corps: { type: "evenements", evenements: [ev] } })).corps.resultats[0], { chemin: "Tâches/b.md", ok: true, id: "T-0001" });

  const lu = await (await fetch(`${url}/api/taches`)).json();
  assert.deepStrictEqual(lu.taches.map((x) => [x.id, x.chemin, x.idDansNote, x.ecritureEnAttente]), [["T-0001", "Tâches/b.md", true, false]]);

  // Flux : un navigateur ouvert reçoit taches.maj au retrait.
  const controle = new AbortController();
  const flux = await fetch(`${url}/api/taches/flux`, { signal: controle.signal });
  const lecteur = flux.body.getReader();
  await lecteur.read();
  fs.rmSync(path.join(vault, "Tâches/b.md"));
  await appeler(g, { corps: { type: "evenements", evenements: [{ type: "retrait", chemin: "Tâches/b.md" }] } });
  let recu = "";
  while (!recu.includes("taches.maj")) recu += new TextDecoder().decode((await lecteur.read()).value);
  controle.abort();
  assert.match(recu, /event: taches.maj\ndata: \{"raison":"retrait"/);
  assert.deepStrictEqual((await (await fetch(`${url}/api/taches`)).json()).taches, []);
  assert.deepStrictEqual(maj, ["inventaire", "ecriture", "note", "retrait"]);
});
