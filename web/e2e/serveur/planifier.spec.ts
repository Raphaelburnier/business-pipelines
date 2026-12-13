import { expect, test, type Page, type Request, type TestInfo } from "@playwright/test";
import { DatabaseSync } from "node:sqlite";
import path from "node:path";

// Lot 20.2 : planifier un run depuis le Calendrier, du geste navigateur jusqu'à la base
// temporaire du vrai cockpit (cockpit-temporaire.mjs). La date de la page est figée loin
// devant : aucun départ ne devient dû, et le cockpit ne crée de toute façon aucune commande
// de run (le runner du maître les programme, il ne tourne pas ici).
const instant = new Date("2030-03-06T09:00:00Z");
const jour = "2030-03-06";
const identite = "recette-e2e@example.test";
const base = () => path.join(process.env.E2E_ETAT!, "etat", "etat.sqlite");
const port = () => process.env.E2E_PORT!;

interface Ligne { id: string; title: string; owner: string; channel: string | null; local_date: string; active: number }

function lignes(titre: string): Ligne[] {
  const db = new DatabaseSync(base(), { readOnly: true });
  try {
    return db.prepare("SELECT id, title, owner, channel, local_date, active FROM atelier_goals WHERE title = ?").all(titre) as unknown as Ligne[];
  } finally { db.close(); }
}

function commandesDeRun(): number {
  const db = new DatabaseSync(base(), { readOnly: true });
  try { return Number((db.prepare("SELECT COUNT(*) AS n FROM commands").get() as { n: number }).n); }
  finally { db.close(); }
}

// Un titre par format : bureau et mobile écrivent dans la même base.
const titre = (info: TestInfo, cas: string) => `Recette 20.2 ${cas} (${info.project.name})`;

const estPlanification = (r: Request) => r.method() === "POST" && new URL(r.url()).pathname === "/api/atelier/objectifs";

async function ouvrirFormulaire(page: Page, adresse = "/calendrier") {
  await page.clock.setFixedTime(instant);
  await page.goto(adresse);
  await page.getByRole("button", { name: "Planifier un run", exact: true }).click();
  const formulaire = page.locator("form.cal-form");
  await expect(formulaire.getByLabel("Pipeline")).toHaveValue("registre:recette:note-recette@1");
  return formulaire;
}

async function remplir(formulaire: ReturnType<Page["locator"]>, objectif: string) {
  await formulaire.getByLabel("Objectif").fill(objectif);
  await formulaire.getByLabel("Critères de réussite").fill("Note de recette produite");
  await expect(formulaire.getByLabel("Date")).toHaveValue(jour);
  await formulaire.getByLabel(/^Heure/).fill("10:30");
}

const carte = (page: Page, objectif: string) => page.locator("ol.cal-semaine").getByRole("button", { name: new RegExp(objectif.replace(/[()]/g, "\\$&")) });

// Toutes les requêtes de planification portent le même identifiant ; la première a une réponse.
async function reponseUnique(envois: Request[], quoi: string) {
  expect(envois.length, `${quoi} : aucun POST /api/atelier/objectifs n'a quitté le navigateur`).toBeGreaterThan(0);
  const reponse = await envois[0]!.response();
  expect(reponse, `${quoi} : requête sans réponse`).not.toBeNull();
  return reponse!;
}

async function joindre(info: TestInfo, preuves: Record<string, unknown>) {
  await info.attach("api-et-base.json", { body: JSON.stringify(preuves, null, 2), contentType: "application/json" });
}

test("planifier au double clic n'enregistre qu'un objectif, relu après rechargement", async ({ page }, info) => {
  const objectif = titre(info, "double clic");
  const envois: Request[] = [];
  page.on("request", (r) => { if (estPlanification(r)) envois.push(r); });
  const formulaire = await ouvrirFormulaire(page);
  await remplir(formulaire, objectif);

  await formulaire.getByRole("button", { name: "Planifier", exact: true }).dblclick();
  // Le formulaire se ferme comme après un succès ; reste à prouver ce que le serveur a reçu.
  await expect(formulaire).toBeHidden();
  const r = await reponseUnique(envois, "planification");
  expect(r.status()).toBe(201);
  const cree = await r.json();
  expect(cree).toMatchObject({ titre: objectif, projectId: "recette", date: jour, heure: "10:30", active: true });
  await expect(carte(page, objectif)).toBeVisible();

  // Chaque requête éventuelle porte le même identifiant : le serveur n'a qu'une ligne.
  const identifiants = [...new Set(envois.map((e) => e.postDataJSON().requestId))];
  expect(identifiants).toEqual([cree.id]);
  const enBase = lignes(objectif);
  expect(enBase).toEqual([{ id: cree.id, title: objectif, owner: identite, channel: "tailnet", local_date: jour, active: 1 }]);
  expect(commandesDeRun()).toBe(0);

  // Le bouton désactivé suffit en général à n'émettre qu'un envoi. Le serveur, lui, doit
  // rendre le même objectif si la demande arrive une seconde fois (coupure, onglet dupliqué).
  const rejeu = await page.request.post("/api/atelier/objectifs", {
    data: envois[0]!.postDataJSON(), headers: { origin: new URL(page.url()).origin },
  });
  expect(rejeu.status()).toBe(201);
  expect((await rejeu.json()).id).toBe(cree.id);
  expect(lignes(objectif)).toHaveLength(1);

  const liste = await (await page.request.get("/api/atelier/objectifs")).json();
  const lus = liste.objectifs.filter((o: { titre: string }) => o.titre === objectif);
  expect(lus).toHaveLength(1);

  await page.reload();
  await expect(carte(page, objectif)).toBeVisible();
  await carte(page, objectif).click();
  const detail = page.getByRole("region", { name: `Détail de ${objectif}` });
  await expect(detail).toBeVisible();
  await expect(detail.getByLabel("Prochain départ")).toHaveValue(jour);
  await expect(detail.getByLabel("Heure")).toHaveValue("10:30");

  await joindre(info, { requetes: envois.length, identifiants, reponse: cree, base: enBase, relectureApi: lus });
});

test("une panne de la base est affichée, puis la relance enregistre une seule fois", async ({ page }, info) => {
  const objectif = titre(info, "relance");
  const envois: Request[] = [];
  page.on("request", (r) => { if (estPlanification(r)) envois.push(r); });
  const formulaire = await ouvrirFormulaire(page);
  await remplir(formulaire, objectif);

  // Un autre écrivain tient la base : la transaction du serveur échoue à l'expiration de son
  // délai d'attente SQLite, sans rien écrire.
  const verrou = new DatabaseSync(base());
  verrou.exec("BEGIN IMMEDIATE");
  let panne;
  try {
    await formulaire.getByRole("button", { name: "Planifier", exact: true }).click();
    // Le serveur attend son délai SQLite (5 s) avant de répondre.
    await expect(formulaire.getByRole("alert")).toHaveText(/database is locked/, { timeout: 15_000 });
    panne = await reponseUnique(envois, "envoi pendant la panne");
    expect(panne.status()).toBe(400);
  } finally {
    verrou.exec("ROLLBACK");
    verrou.close();
  }
  expect(lignes(objectif)).toEqual([]);

  await formulaire.getByRole("button", { name: "Planifier", exact: true }).click();
  await expect(formulaire).toBeHidden();
  expect(envois, "deux envois : la panne puis la relance").toHaveLength(2);
  expect((await envois[1]!.response())!.status()).toBe(201);
  await expect(carte(page, objectif)).toBeVisible();

  // La relance reprend l'identifiant du premier envoi.
  const identifiants = envois.map((e) => e.postDataJSON().requestId);
  expect(identifiants).toHaveLength(2);
  expect(new Set(identifiants).size).toBe(1);
  const enBase = lignes(objectif);
  expect(enBase).toHaveLength(1);
  expect(enBase[0]!.id).toBe(identifiants[0]);

  await joindre(info, { identifiants, panne: { statut: panne.status(), corps: await panne.json() }, base: enBase });
});

test("sans identité du tailnet, la planification est refusée et rien n'est écrit", async ({ page }, info) => {
  const objectif = titre(info, "sans identité");
  // Le relais [::1] fait ce que ferait un appel qui n'est pas passé par tailscale serve.
  const formulaire = await ouvrirFormulaire(page, `http://[::1]:${port()}/calendrier`);
  await remplir(formulaire, objectif);

  const envois: Request[] = [];
  page.on("request", (r) => { if (estPlanification(r)) envois.push(r); });
  await formulaire.getByRole("button", { name: "Planifier", exact: true }).click();
  await expect(formulaire.getByRole("alert")).toHaveText("écriture refusée : dans le conteneur, seul le tailnet identifie qui décide");
  const r = await reponseUnique(envois, "envoi sans identité");
  expect(r.status()).toBe(403);
  await expect(formulaire).toBeVisible();
  expect(lignes(objectif)).toEqual([]);

  await joindre(info, { refus: { statut: r.status(), corps: await r.json() }, base: lignes(objectif) });
});
