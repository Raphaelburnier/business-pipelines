const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { promisify } = require("node:util");
const execFile = promisify(require("node:child_process").execFile);
const conseiller = require("../src/conseiller");
const contrat = require("../src/revue-locale");
const routes = require("../src/routes-revues-locales");
const creerRouteur = require("../src/api-conseiller").creerRouteurConseiller;
const crypto = require("node:crypto");
const CHARGE = {
  ...contrat.FIXE,
  depot: "example/project",
  pr: 3,
  base_sha: "a".repeat(40),
  head_sha: "b".repeat(40),
};
const resultat = () => ({
  ...CHARGE,
  input_sha256: "c".repeat(64),
  coverage: {
    complete: true,
    visible_ranges: { "module.py": [[1, 2]] },
    omitted_files: [],
  },
  review: {
    verdict: "APPROVE",
    risk_level: "low",
    summary: "Aucun défaut démontré.",
    findings: [],
  },
});
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "revue-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const base = path.join(dir, "pont.db");
  const autorises = path.join(dir, "autorises.json");
  fs.writeFileSync(
    autorises,
    JSON.stringify({ autorises: ["operateur-test"] }),
  );
  const instantane = path.join(dir, "pull-requests.json");
  fs.writeFileSync(
    instantane,
    JSON.stringify({
      releveLe: new Date().toISOString(),
      depots: [
        {
          depot: CHARGE.depot,
          ouvertes: [
            { numero: 3, sha: CHARGE.head_sha, baseSha: CHARGE.base_sha },
          ],
        },
      ],
    }),
  );
  const c = {
    ENV: { REVUE_LOCALE_ACTIVE: "1" },
    CONSEILLER_BASE: base,
    ERREUR_CONFIGURATION_CONSEILLER: null,
    PULL_REQUESTS: instantane,
    LIVRAISON_AUTORISES: autorises,
    PORTEE: { port: 4611 },
    json: (_res, status, body) => ({ status, body }),
    corpsJson: async (req) => req.body,
  };
  conseiller.battement(base, {
    revueCode: { ...contrat.FIXE, available: true, reason: null },
  });
  return { base, c };
}
const operateur = { par: "operateur-test", canal: "tailnet" };
const post = (body) => ({
  method: "POST",
  headers: { origin: "http://127.0.0.1:4611" },
  body,
});
test("déduplication interprocessus, ancien pont, bail et retour unique", async (t) => {
  const { base } = fixture(t);
  const script =
    "const c=require(process.argv[1]); console.log(JSON.stringify(c.demanderRevue(process.argv[2],JSON.parse(process.argv[3]))))";
  const args = [
    "-e",
    script,
    require.resolve("../src/conseiller"),
    base,
    JSON.stringify(CHARGE),
  ];
  const r = await Promise.all([
    execFile(process.execPath, args),
    execFile(process.execPath, args),
  ]);
  const ids = r.map((x) => JSON.parse(x.stdout).id);
  assert.equal(ids[0], ids[1]);
  assert.equal(conseiller.prendre(base), null);
  assert.equal(conseiller.prendre(base, { genres: ["graphique"] }), null);
  const travail = conseiller.prendre(base, { genres: ["revue-code"] });
  assert.deepEqual(travail.charge, CHARGE);
  assert.throws(
    () =>
      conseiller.rendre(base, travail.id, {
        bail: "ancien",
        resultat: resultat(),
      }),
    /Bail/,
  );
  assert.equal(conseiller.lireRevue(base, travail.id).statut, "en_cours");
  assert.deepEqual(
    conseiller.rendre(base, travail.id, {
      bail: travail.bail,
      resultat: resultat(),
    }),
    { statut: "fait" },
  );
  assert.throws(
    () =>
      conseiller.rendre(base, travail.id, {
        bail: travail.bail,
        resultat: resultat(),
      }),
    /Bail/,
  );
  assert.equal(
    conseiller.lireRevue(base, travail.id).resultat.review.verdict,
    "APPROVE",
  );
});
test("expiration sans réattribution et relance explicite", (t) => {
  const { base } = fixture(t);
  const r = conseiller.demanderRevue(base, CHARGE, 1000000);
  const travail = conseiller.prendre(base, {
    genres: ["revue-code"],
    maintenant: 1000001,
  });
  assert.equal(
    conseiller.prendre(base, { genres: ["revue-code"], maintenant: 1240001 }),
    null,
  );
  assert.equal(conseiller.lireRevue(base, r.id, 1240001).statut, "expire");
  assert.throws(
    () =>
      conseiller.rendre(
        base,
        r.id,
        { bail: travail.bail, resultat: resultat() },
        { maintenant: 1240001 },
      ),
    /Bail/,
  );
  assert.notEqual(conseiller.demanderRevue(base, CHARGE, 1240002).id, r.id);
});
test("identité, couverture et verdict incohérents : échec sans résultat", (t) => {
  const { base } = fixture(t);
  const mauvais = [
    { ...resultat(), head_sha: "d".repeat(40) },
    { ...resultat(), extra: true },
    {
      ...resultat(),
      coverage: {
        complete: false,
        visible_ranges: {},
        omitted_files: ["module.py"],
      },
    },
    { ...resultat(), review: { ...resultat().review, risk_level: "high" } },
  ];
  for (const x of mauvais) {
    const { id } = conseiller.demanderRevue(base, CHARGE);
    const travail = conseiller.prendre(base, { genres: ["revue-code"] });
    assert.equal(
      conseiller.rendre(base, id, { bail: travail.bail, resultat: x }).statut,
      "echec",
    );
    assert.equal(conseiller.lireRevue(base, id).resultat, null);
  }
});
test("droits, origine, activation et fraîcheur avant mise en file", async (t) => {
  const { base, c } = fixture(t);
  const demande = { depot: CHARGE.depot, pr: 3 };
  assert.equal(
    (await routes.traiter(post(demande), {}, "/api/revues-locales", {}, c))
      .status,
    403,
  );
  assert.equal(
    (
      await routes.traiter(
        { ...post(demande), headers: { origin: "https://external.invalid" } },
        {},
        "/api/revues-locales",
        operateur,
        c,
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await routes.traiter(
        post(demande),
        {},
        "/api/revues-locales",
        operateur,
        { ...c, ENV: {} },
      )
    ).status,
    409,
  );
  conseiller.battement(base, {});
  assert.equal(
    (
      await routes.traiter(
        post(demande),
        {},
        "/api/revues-locales",
        operateur,
        c,
      )
    ).status,
    503,
  );
  conseiller.battement(
    base,
    { revueCode: { ...contrat.FIXE, available: true, reason: null } },
    Date.now() - 121000,
  );
  assert.equal(
    (
      await routes.traiter(
        post(demande),
        {},
        "/api/revues-locales",
        operateur,
        c,
      )
    ).status,
    503,
  );
  conseiller.battement(base, {
    revueCode: { ...contrat.FIXE, available: true, reason: null },
  });
  assert.equal(
    (
      await routes.traiter(
        post({ ...demande, url: "https://external.invalid" }),
        {},
        "/api/revues-locales",
        operateur,
        c,
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await routes.traiter(
        post({ depot: "other/repo", pr: 3 }),
        {},
        "/api/revues-locales",
        operateur,
        c,
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await routes.traiter(
        post(demande),
        {},
        "/api/revues-locales",
        operateur,
        c,
      )
    ).status,
    202,
  );
});
test("résultat conservé mais périmé après changement de SHA", async (t) => {
  const { base, c } = fixture(t);
  const { id } = conseiller.demanderRevue(base, CHARGE);
  const travail = conseiller.prendre(base, { genres: ["revue-code"] });
  conseiller.rendre(base, id, { bail: travail.bail, resultat: resultat() });
  const lire = () =>
    routes.traiter(
      { method: "GET" },
      {},
      `/api/revues-locales/${id}`,
      operateur,
      c,
    );
  assert.equal((await lire()).body.perime, false);
  const snapshot = JSON.parse(fs.readFileSync(c.PULL_REQUESTS));
  snapshot.depots[0].ouvertes[0].sha = "d".repeat(40);
  fs.writeFileSync(c.PULL_REQUESTS, JSON.stringify(snapshot));
  const r = await lire();
  assert.equal(r.body.perime, true);
  assert.equal(r.body.resultat.review.verdict, "APPROVE");
});
test("authentification du pont avant lecture du corps ; erreurs brutes masquées", async (t) => {
  const { base } = fixture(t);
  let lu = false;
  let code;
  const route = creerRouteur({
    base,
    jetonSha256: crypto
      .createHash("sha256")
      .update("jeton-synthetique")
      .digest("hex"),
    json: (_r, c) => {
      code = c;
    },
    corpsAgent: async () => {
      lu = true;
      return {};
    },
  });
  await route(
    { method: "POST", headers: {} },
    {},
    "/api/conseiller/resultat",
    {},
  );
  assert.equal(code, 401);
  assert.equal(lu, false);
  assert.equal(
    contrat.erreurPublique("private-prompt-value"),
    "Revue indisponible sur le PC : validation, accès ou client en échec.",
  );
  assert.equal(
    contrat.erreurPublique("Contexte trop long : revue complète indisponible."),
    "Contexte trop long : revue complète indisponible.",
  );
});

test("désactivation : même un pont authentifié ne prend pas une revue en file", async (t) => {
  const { base } = fixture(t);
  conseiller.demanderRevue(base, CHARGE);
  let status;
  const route = creerRouteur({
    base,
    jetonSha256: crypto
      .createHash("sha256")
      .update("jeton-synthetique")
      .digest("hex"),
    json: (_r, c) => {
      status = c;
    },
    corpsAgent: async () => ({ genres: ["revue-code"] }),
  });
  await route(
    { method: "POST", headers: { authorization: "Bearer jeton-synthetique" } },
    {
      writeHead: (c) => {
        status = c;
      },
      end: () => {},
    },
    "/api/conseiller/travail",
    {},
  );
  assert.equal(status, 204);
  assert.equal(
    conseiller.prendre(base, { genres: ["revue-code"] }).genre,
    "revue-code",
  );
});

test("une prise tardive conserve le délai de calcul et accepte le résultat valide", (t) => {
  const { base } = fixture(t);
  const debut = 1000000;
  const { id } = conseiller.demanderRevue(base, CHARGE, debut);
  const travail = conseiller.prendre(base, {
    genres: ["revue-code"],
    maintenant: debut + 90000,
  });
  assert.equal(
    conseiller.lireRevue(base, id, debut + 250000).statut,
    "en_cours",
  );
  assert.deepEqual(
    conseiller.rendre(
      base,
      id,
      { bail: travail.bail, resultat: resultat() },
      { maintenant: debut + 310000 },
    ),
    { statut: "fait" },
  );
  assert.equal(
    conseiller.lireRevue(base, id, debut + 310001).resultat.review.verdict,
    "APPROVE",
  );
});

test("une revue jamais prise expire toujours après quatre minutes de file", (t) => {
  const { base } = fixture(t);
  const debut = 1000000;
  const { id } = conseiller.demanderRevue(base, CHARGE, debut);
  assert.equal(
    conseiller.prendre(base, {
      genres: ["revue-code"],
      maintenant: debut + 240000,
    }),
    null,
  );
  assert.equal(conseiller.lireRevue(base, id, debut + 240000).statut, "expire");
});
