// Cartes d'action rapides (21.1) : le serveur du cockpit face à un faux service de décision.
const assert = require("node:assert");
const http = require("node:http");
const test = require("node:test");
const { CARTES, baseHarness, proposer } = require("../src/decisions-rapides");
const routes = require("../src/routes-decisions");

/** Un faux harness : `decide(question)` rend le corps de /decide, `arret` celui de /killswitch. */
async function fauxHarness({ decide, arret = { active: false }, attenteMs = 0, statut = 200 }) {
  const recues = [];
  const serveur = http.createServer((req, res) => {
    let brut = "";
    req.on("data", (morceau) => (brut += morceau));
    req.on("end", () => {
      setTimeout(() => {
        res.writeHead(statut, { "content-type": "application/json" });
        if (req.url === "/killswitch") return res.end(JSON.stringify(arret));
        const corps = JSON.parse(brut);
        recues.push({ methode: req.method, chemin: req.url, corps });
        res.end(JSON.stringify(decide(corps.question)));
      }, attenteMs);
    });
  });
  await new Promise((ok) => serveur.listen(0, "127.0.0.1", ok));
  const url = `http://127.0.0.1:${serveur.address().port}`;
  return { url, recues, fermer: () => new Promise((ok) => serveur.close(ok)) };
}

const QUESTION = Object.fromEntries(CARTES.map((c) => [c.id, c.question]));
const reponse = (score, { provider = "ollama", actionable = true, confidence = 0.95 } = {}) => ({ score, confidence, provider, actionable });

test("sans HARNESS_URL la fonction est éteinte, sans appel réseau", async () => {
  assert.deepStrictEqual(await proposer("x", { url: "" }), { etat: "desactive" });
  assert.deepStrictEqual(await proposer("x", {}), { etat: "desactive" });
});

test("une adresse qui n'est pas http(s) donne un repli explicite", async () => {
  assert.strictEqual(baseHarness("file:///etc/passwd"), null);
  assert.strictEqual(baseHarness("pas une url"), null);
  assert.strictEqual(baseHarness("http://pc.tailnet:8765/"), "http://pc.tailnet:8765");
  const r = await proposer("x", { url: "ftp://pc:21" });
  assert.strictEqual(r.etat, "repli");
  assert.match(r.message, /HARNESS_URL/);
});

test("la carte au meilleur score est proposée, une requête par carte avec le contrat de la spec", async (t) => {
  const h = await fauxHarness({ decide: (q) => reponse(q === QUESTION.echecs ? 0.97 : 0.1) });
  t.after(h.fermer);
  const r = await proposer("le run marketing a planté", { url: h.url });
  assert.strictEqual(r.etat, "carte");
  assert.strictEqual(r.carte.id, "echecs");
  assert.strictEqual(r.carte.titre, "Voir les runs en échec");
  assert.strictEqual(r.fournisseur, "ollama");
  assert.strictEqual(h.recues.length, CARTES.length);
  for (const recue of h.recues) {
    assert.strictEqual(recue.methode, "POST");
    assert.strictEqual(recue.chemin, "/decide");
    assert.deepStrictEqual(Object.keys(recue.corps).sort(), ["question", "text"]);
    assert.strictEqual(recue.corps.text, "le run marketing a planté");
  }
});

test("un « non » très sûr est actionnable côté harness mais ne donne aucune carte", async (t) => {
  const h = await fauxHarness({ decide: () => reponse(0.02) });
  t.after(h.fermer);
  assert.deepStrictEqual(await proposer("bonjour", { url: h.url }), { etat: "aucune", fournisseur: "ollama" });
});

test("une meilleure réponse non actionnable ne donne aucune carte", async (t) => {
  const h = await fauxHarness({ decide: (q) => reponse(q === QUESTION.pause ? 0.9 : 0.1, { actionable: false }) });
  t.after(h.fermer);
  assert.strictEqual((await proposer("pause ?", { url: h.url })).etat, "aucune");
});

test("le fournisseur mock donne le badge de simulation et aucune carte", async (t) => {
  const h = await fauxHarness({ decide: () => reponse(0.99, { provider: "mock", actionable: false, confidence: 0 }) });
  t.after(h.fermer);
  const r = await proposer("pause", { url: h.url });
  assert.strictEqual(r.etat, "simulation");
  assert.strictEqual(r.carte, undefined);
});

for (const arret of [{ active: true }, {}, { active: "false" }]) {
  test(`arrêt d'urgence ${JSON.stringify(arret)} : repli sans carte, même avec une réponse actionnable`, async (t) => {
    const h = await fauxHarness({ decide: () => reponse(0.99), arret });
    t.after(h.fermer);
    const r = await proposer("pause", { url: h.url });
    assert.strictEqual(r.etat, "repli");
    assert.match(r.message, /arrêt d'urgence/);
  });
}

test("service injoignable : repli explicite", async () => {
  const h = await fauxHarness({ decide: () => reponse(0.9) });
  await h.fermer();
  const r = await proposer("pause", { url: h.url });
  assert.strictEqual(r.etat, "repli");
  assert.match(r.message, /indisponible/);
});

test("service en erreur 503 (Ollama arrêté) : repli explicite", async (t) => {
  const h = await fauxHarness({ decide: () => ({ detail: "Ollama injoignable" }), statut: 503 });
  t.after(h.fermer);
  const r = await proposer("pause", { url: h.url });
  assert.strictEqual(r.etat, "repli");
  assert.match(r.message, /503/);
});

test("délai dépassé : repli sans attendre la réponse", async (t) => {
  const h = await fauxHarness({ decide: () => reponse(0.99), attenteMs: 400 });
  t.after(h.fermer);
  const debut = Date.now();
  const r = await proposer("pause", { url: h.url, delaiMs: 100 });
  assert.ok(Date.now() - debut < 350, "le repli n'attend pas la réponse lente");
  assert.strictEqual(r.etat, "repli");
  assert.match(r.message, /0\.1 s/);
});

test("une réponse hors contrat donne un repli, jamais une carte", async (t) => {
  const h = await fauxHarness({ decide: () => ({ score: 2, confidence: 1, provider: "ollama", actionable: true }) });
  t.after(h.fermer);
  assert.strictEqual((await proposer("pause", { url: h.url })).etat, "repli");
});

function appelerRoute(methode, url, env = {}) {
  let rendu = null;
  const json = (_res, code, corps) => (rendu = { code, corps });
  return routes.traiter({ method: methode, url }, {}, url.split("?")[0], { par: "test" }, { ENV: env, json }).then((r) => (r === false ? false : rendu));
}

test("la route ne répond qu'à son chemin, en lecture seule, avec q borné", async () => {
  assert.strictEqual(await appelerRoute("GET", "/api/runs"), false);
  assert.strictEqual((await appelerRoute("POST", "/api/decisions-rapides?q=x")).code, 405);
  assert.strictEqual((await appelerRoute("GET", "/api/decisions-rapides?q=%20")).code, 400);
  assert.strictEqual((await appelerRoute("GET", `/api/decisions-rapides?q=${"a".repeat(501)}`)).code, 400);
  assert.deepStrictEqual(await appelerRoute("GET", "/api/decisions-rapides?q=pause"), { code: 200, corps: { etat: "desactive" } });
});

test("la route transmet HARNESS_URL au client", async (t) => {
  const h = await fauxHarness({ decide: (q) => reponse(q === QUESTION.livraisons ? 0.9 : 0.2) });
  t.after(h.fermer);
  const r = await appelerRoute("GET", `/api/decisions-rapides?q=${encodeURIComponent("livre la version")}`, { HARNESS_URL: h.url });
  assert.strictEqual(r.code, 200);
  assert.strictEqual(r.corps.carte.id, "livraisons");
});
