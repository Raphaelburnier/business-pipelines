// Qwen dans « Demander » (28.3) : la question part au PC, revient avec ses lectures, ou échoue en
// disant pourquoi. Le PC est joué par le routeur du pont, sans réseau.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { EventStore, cockpitRead } = require("agent-orchestrator");
const apiChat = require("../src/api-chat");
const conseiller = require("../src/conseiller");
const revue = require("../src/revue-locale");
const { MODELE } = require("../src/reponse-chat");
const { chat } = require("agent-orchestrator/packages/schemas/chat");
const { creerRouteurConseiller } = require("../src/api-conseiller");

const JETON = "jeton-de-test";
const ANNONCE = { available: true, model: MODELE.nom, digest: MODELE.empreinte, reason: null };
const RESULTAT = { version: 1, texte: "Le run r1 a échoué.", outils: [{ nom: "list_runs", cible: "", ok: true, ms: 12 }],
  depots: [{ id: "agent-orchestrator", sha: "a".repeat(40) }], duree_ms: 9_000, tokens: { entree: 1200, sortie: 80 } };

function monter(t, { actif = true, annonce = ANNONCE } = {}) {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), "reponse-chat-"));
  const store = new EventStore(path.join(dossier, "events.sqlite"));
  t.after(() => { store.fermer(); fs.rmSync(dossier, { recursive: true, force: true }); });
  const base = path.join(dossier, "conseiller.sqlite");
  const qwen = { base, actif };
  const lus = [];
  const router = creerRouteurConseiller({ base, qwenActif: actif, jetonSha256: crypto.createHash("sha256").update(JETON).digest("hex"),
    outilsQwen: () => cockpitRead.definitionsOutils({ store, etat: () => ({}), run: () => null,
      runs: (demande) => { lus.push(demande); if (demande.projet === "panne") throw new Error("base illisible\ndétail interne"); return { runs: [{ id: "r1" }] }; } }),
    json: (res, code, corps) => Object.assign(res, { code, corps }), corpsAgent: async (req) => req.corps });
  const pc = async (route, corps, jeton = JETON) => {
    const res = { writeHead: (code) => Object.assign(res, { code }), end: () => undefined };
    await router({ method: "POST", headers: { authorization: `Bearer ${jeton}` }, corps }, res, `/api/conseiller/${route}`);
    return { code: res.code, corps: res.corps };
  };
  if (annonce) conseiller.annoncerRepondant(base, annonce);
  const poser = (contenu, plus = {}) => apiChat.poser(store, { contenu, par: "test", plafondUsd: 10, agent: "qwen", qwen, ...plus });
  const reponse = (id) => apiChat.filDetaille(store, id, qwen).messages.at(-1);
  const prendre = async () => (await pc("travail", { genres: ["reponse-chat"] })).corps;
  // Vieillit un travail au lieu d'attendre.
  const vieillir = (ms) => { const db = new DatabaseSync(base); const d = new Date(Date.now() - ms).toISOString();
    db.prepare("UPDATE travaux SET cree_le = ?, pris_le = CASE WHEN pris_le IS NULL THEN NULL ELSE ? END").run(d, d); db.close(); };
  return { store, base, qwen, pc, poser, reponse, prendre, vieillir, lus };
}

test("une question va au PC sans commande, et revient avec ses lectures", async (t) => {
  const m = monter(t);
  const { code, corps } = m.poser("Quel run a échoué ?");
  assert.equal(code, 202);
  assert.equal(m.store.db.prepare("SELECT COUNT(*) AS n FROM commands").get().n, 0);
  assert.equal(m.reponse(corps.id).statut, "queued");
  const travail = await m.prendre();
  assert.equal(travail.genre, "reponse-chat");
  assert.deepEqual(travail.charge.messages, [{ role: "user", content: "Quel run a échoué ?" }]);
  assert.equal(travail.charge.model_digest, MODELE.empreinte);
  assert.equal(m.reponse(corps.id).statut, "streaming");
  assert.deepEqual((await m.pc("resultat", { id: travail.id, bail: travail.bail, resultat: RESULTAT })).corps, { statut: "fait" });
  const fil = chat.filDetaille.parse(apiChat.filDetaille(m.store, corps.id, m.qwen));
  const r = fil.messages.at(-1);
  assert.deepEqual([r.statut, r.contenu, r.agent, r.coutEquivalentUsd], ["complete", RESULTAT.texte, null, 0]);
  assert.deepEqual(r.local, { modele: MODELE.nom, lectures: RESULTAT.outils, depots: RESULTAT.depots, dureeMs: 9_000 });
  assert.ok(r.termineLe);
  // Désactivé ensuite, il reste lisible ; un autre répondant peut reprendre le fil.
  assert.equal(apiChat.filDetaille(m.store, corps.id, { base: m.base, actif: false }).messages.at(-1).local.lectures.length, 1);
  assert.equal(m.poser("Et ensuite ?", { threadId: corps.id, agent: "cockpit" }).code, 202);
});

test("bail faux, second retour, forme invalide et jeton faux sont refusés", async (t) => {
  const m = monter(t);
  const { corps } = m.poser("Question ?");
  const { id, bail } = await m.prendre();
  assert.equal((await m.pc("resultat", { id, bail, resultat: RESULTAT }, "autre")).code, 401);
  assert.equal((await m.pc("resultat", { id, bail: "faux", resultat: RESULTAT })).code, 409);
  assert.equal(m.reponse(corps.id).statut, "streaming");
  assert.equal((await m.pc("resultat", { id, bail, resultat: { ...RESULTAT, outils: [{ nom: "x" }] } })).code, 400);
  assert.match(m.reponse(corps.id).contenu, /forme inattendue/);
  assert.equal((await m.pc("resultat", { id, bail, resultat: RESULTAT })).code, 409);
  assert.equal(m.reponse(corps.id).statut, "failed");
});

test("un échec du PC s'affiche avec son motif", async (t) => {
  const m = monter(t);
  const { corps } = m.poser("Question ?");
  const { id, bail } = await m.prendre();
  assert.deepEqual((await m.pc("resultat", { id, bail, erreur: "réponse coupée après 240 s" })).corps, { statut: "echec" });
  const r = m.reponse(corps.id);
  assert.deepEqual([r.statut, r.contenu], ["failed", "Qwen n'a pas répondu : réponse coupée après 240 s."]);
});

test("les lectures tiennent au bail, à la liste et à leur numéro", async (t) => {
  const m = monter(t);
  m.poser("Question ?");
  const { id, bail } = await m.prendre();
  const lire = (plus) => m.pc("outil", { id, bail, appel: 1, nom: "list_runs", arguments: {}, ...plus });
  assert.equal((await lire({ bail: "faux" })).code, 409);
  assert.equal((await lire({ nom: "proposer_fusion" })).code, 400);
  assert.equal((await lire({ appel: 9 })).code, 400);
  assert.deepEqual(m.lus, []);
  assert.deepEqual((await lire({ arguments: { limite: 3 } })).corps, { ok: true, contenu: { runs: [{ id: "r1" }] } });
  assert.deepEqual(m.lus, [{ projet: null, statut: null, limite: 3 }]);
  assert.equal((await lire({})).code, 409, "un numéro d'appel ne sert qu'une fois");
  assert.match((await lire({ appel: 2, arguments: { limite: 500 } })).corps.erreur, /limite/);
  assert.match((await lire({ appel: 3, arguments: { autre: 1 } })).corps.erreur, /inconnu/);
  assert.deepEqual((await lire({ appel: 4, arguments: { projet: "panne" } })).corps, { erreur: "base illisible" });
  assert.match((await lire({ appel: 5, nom: "get_taskboard" })).corps.erreur, /indisponible/);
  await m.pc("resultat", { id, bail, resultat: RESULTAT });
  assert.equal((await lire({ appel: 6 })).code, 409, "plus de lecture après la réponse");
});

test("Qwen indisponible : la question est refusée avec le motif, sans rien laisser", (t) => {
  for (const [annonce, motif] of [[null, /PC indisponible/], [{ ...ANNONCE, available: false, reason: "mémoire de la carte insuffisante" }, /mémoire de la carte/],
    [{ ...ANNONCE, digest: "b".repeat(64) }, /non évalué/]]) {
    const m = monter(t, { annonce });
    const { code, corps } = m.poser("Question ?");
    assert.equal(code, 409);
    assert.match(corps.erreur, motif);
    assert.equal(m.store.filsChat().length, 0);
    const liste = chat.listeFils.parse(apiChat.listeFils(m.store, { plafondUsd: 10, modele: "sonnet" }, m.qwen));
    assert.equal(liste.repondantLocal.disponible, false);
    assert.match(liste.repondantLocal.motif, motif);
    assert.equal(m.poser("Question ?", { agent: "claude" }).code, 202, "les autres répondants marchent");
  }
  const m = monter(t);
  conseiller.annoncerRepondant(m.base, ANNONCE, Date.now() - 31_000);
  assert.match(m.poser("Question ?").corps.erreur, /PC indisponible/);
});

test("une seule question à la fois, tous fils confondus", async (t) => {
  const m = monter(t);
  m.poser("Une");
  assert.match(m.poser("Deux").corps.erreur, /occupé/);
  const { id, bail } = await m.prendre();
  assert.match(m.poser("Deux").corps.erreur, /occupé/);
  await m.pc("resultat", { id, bail, resultat: RESULTAT });
  assert.equal(m.poser("Deux").code, 202);
});

test("non prise en 15 s ou sans retour en 300 s, la question échoue et ne repart pas", async (t) => {
  const m = monter(t);
  const { corps } = m.poser("Question ?");
  m.vieillir(16_000);
  assert.equal((await m.pc("travail", { genres: ["reponse-chat"] })).code, 204);
  assert.match(m.reponse(corps.id).contenu, /PC indisponible/);
  assert.equal(m.poser("Encore", { threadId: corps.id }).code, 202, "le fil n'est pas bloqué");
  const { id, bail } = await m.prendre();
  m.vieillir(299_000);
  assert.equal(m.reponse(corps.id).statut, "streaming");
  m.vieillir(301_000);
  assert.match(m.reponse(corps.id).contenu, /PC perdu/);
  assert.equal((await m.pc("resultat", { id, bail, resultat: RESULTAT })).code, 409);
  assert.equal((await m.pc("travail", { genres: ["reponse-chat"] })).code, 204);
});

test("une réponse sans travail au PC échoue au lieu de rester en suspens", (t) => {
  const m = monter(t);
  const { corps } = m.poser("Question ?");
  const db = new DatabaseSync(m.base); db.exec("DELETE FROM travaux"); db.close();
  assert.equal(m.reponse(corps.id).statut, "queued");
  m.store.db.prepare("UPDATE chat_messages SET created_at = ?").run(new Date(Date.now() - 20_000).toISOString());
  assert.match(m.reponse(corps.id).contenu, /perdue/);
});

test("désactivé, Qwen est inconnu et rien ne part au PC", async (t) => {
  const m = monter(t, { actif: false });
  assert.equal(m.poser("Question ?").code, 400);
  assert.equal(apiChat.listeFils(m.store, { plafondUsd: 10, modele: "sonnet" }, m.qwen).repondantLocal, undefined);
  const f = m.store.creerFilChat({ title: "x", par: "test" });
  conseiller.demanderReponse(m.base, { threadId: f.id, messageId: "m1", messages: [{ id: "q", role: "user", content: "Déjà en file" }] });
  assert.equal((await m.pc("travail", { genres: ["reponse-chat"] })).code, 204);
  assert.equal((await m.pc("outil", {})).code, 409);
});

test("le plafond mensuel ne concerne pas Qwen, le mode documentaire oui", (t) => {
  const m = monter(t);
  assert.equal(m.poser("Question ?", { plafondUsd: 0, agent: "claude" }).code, 429);
  assert.equal(m.poser("Question ?", { mode: "rag", runId: "r" }).code, 400);
  assert.equal(m.poser("Question ?", { plafondUsd: 0 }).code, 202);
});

test("l'ancien pont ne reçoit pas ces questions, et les annonces ne se marchent pas dessus", async (t) => {
  const m = monter(t);
  const capacite = { ...revue.FIXE, available: true, reason: null };
  conseiller.battement(m.base, { version: "pont", revueCode: capacite });
  assert.equal((await m.pc("battement", { repondantLocal: ANNONCE })).code, 200);
  assert.equal(conseiller.etatRevuePc(m.base).disponible, true, "la revue 23.1 garde son état");
  await m.pc("battement", { version: "pont" });
  assert.equal(conseiller.etatRepondant(m.base).disponible, true);
  assert.equal((await m.pc("battement", { repondantLocal: { available: true } })).code, 400);
  m.poser("Question ?");
  assert.equal((await m.pc("travail", {})).code, 204);
  assert.equal((await m.pc("travail", { genres: ["note", "graphique", "revue-code"] })).code, 204);
  assert.equal((await m.prendre()).genre, "reponse-chat", "la relève de l'ancien pont ne l'a pas abandonnée");
});

test("seuls les vingt derniers messages utiles partent, bornés", async (t) => {
  const m = monter(t);
  const f = m.store.creerFilChat({ title: "long", par: "test" });
  for (let i = 0; i < 30; i += 1) m.store.ajouterMessageChat({ threadId: f.id, role: i % 2 ? "assistant" : "user", content: `m${i} ${"x".repeat(5_000)}` });
  m.store.ajouterMessageChat({ threadId: f.id, role: "assistant", content: "panne", status: "failed" });
  assert.equal(m.poser("La dernière", { threadId: f.id }).code, 202);
  const { messages } = (await m.prendre()).charge;
  assert.equal(messages.length, 20);
  assert.equal(messages.at(-1).content, "La dernière");
  assert.ok(messages.every((x) => x.content.length <= 4_000 && x.content !== "panne"));
});
