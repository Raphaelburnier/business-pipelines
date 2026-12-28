import { expect, test, type Page, type Request, type TestInfo } from "@playwright/test";
import crypto from "node:crypto";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import path from "node:path";

// Planning du vault (module C) : changer la priorité d'une tâche dans l'onglet Tâches, du
// geste navigateur jusqu'à la file d'écritures du vrai cockpit (cockpit-temporaire.mjs). Le
// parcours joue aussi l'agent PC qui relaie les notes : il dépose l'inventaire par l'API de
// l'agent, avec le jeton tiré pour ce passage. Aucune note réelle n'est lue ni écrite.
const base = () => path.join(process.env.E2E_ETAT!, "etat", "conseiller.sqlite");
const jetonAgent = () => fs.readFileSync(path.join(process.env.E2E_ETAT!, "jeton-agent"), "utf8").trim();
const port = () => process.env.E2E_PORT!;
const IDS = ["T-0001", "T-0002", "T-0003"] as const;

interface Ecriture { id: string; champs: string; etat: string }

// Le cockpit écrit dans la même base : sans délai d'attente, une lecture qui tombe sur un verrou
// bref échoue aussitôt (« database is locked ») alors que l'écriture a réussi.
function lire<T>(requete: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(base(), { readOnly: true });
  try {
    db.exec("PRAGMA busy_timeout = 5000");
    return requete(db);
  } finally { db.close(); }
}

// La base est partagée par les tests et les deux formats : chaque test ne lit que les
// écritures enfilées après le dépôt de son inventaire.
function dernierSeq(): number {
  return lire((db) => Number((db.prepare("SELECT COALESCE(MAX(seq), 0) AS n FROM taches_ecritures").get() as { n: number }).n));
}

function ecritures(depuis: number): Ecriture[] {
  return lire((db) => db.prepare("SELECT id, champs, etat FROM taches_ecritures WHERE seq > ? ORDER BY seq").all(depuis) as unknown as Ecriture[]);
}

// Trois notes, priorités 10, 20 et 30, sous un dossier propre au test et à l'essai : l'inventaire
// remplace tout l'instantané, la file d'écritures des notes retirées est annulée. Au même chemin,
// une relance garderait l'ordre demandé par l'essai échoué.
async function deposerInventaire(page: Page, info: TestInfo, cas: string, statuts: readonly ("a-faire" | "en-cours" | "fait")[] = []): Promise<{ titres: string[]; depuis: number }> {
  const titres = IDS.map((id) => `${id} ${cas} (${info.project.name})`);
  const notes = IDS.map((id, i) => {
    const chemin = `Tâches/${cas}-${info.project.name}-${info.repeatEachIndex}-${info.retry}/${id}.md`;
    return {
      chemin,
      empreinte: crypto.createHash("sha256").update(`${chemin}:${i}`).digest("hex"),
      frontmatter: { tags: ["cockpit/tache"], id, projet: "recette", priorite: (i + 1) * 10, criteres: ["Note de recette produite"], ...(statuts[i] ? { statut: statuts[i] } : {}) },
      titre: titres[i],
      objectif: `Objectif de ${id}.`,
    };
  });
  const r = await page.request.put("/api/taches/vault", { data: { notes }, headers: { authorization: `Bearer ${jetonAgent()}` } });
  expect(r.status(), await r.text()).toBe(200);
  return { titres, depuis: dernierSeq() };
}

const lignes = (page: Page) => page.locator("ol.tv-liste > li .tv-titre");
const estOrdre = (r: Request) => r.method() === "POST" && new URL(r.url()).pathname === "/api/taches/priorites";

async function ouvrir(page: Page, adresse = "/taskboard/taches") {
  await page.goto(adresse);
  await expect(page.getByRole("tabpanel", { name: "Tâches" })).toBeVisible();
}

async function joindre(info: TestInfo, preuves: Record<string, unknown>) {
  await info.attach("api-et-base.json", { body: JSON.stringify(preuves, null, 2), contentType: "application/json" });
}

test("les tâches en cours précèdent les tâches à faire et les terminées sans réécrire les priorités", async ({ page }, info) => {
  const { titres: [a, b, c], depuis } = await deposerInventaire(page, info, "statuts", ["fait", "en-cours", "a-faire"]);
  const envois: Request[] = [];
  page.on("request", (r) => { if (estOrdre(r)) envois.push(r); });
  await ouvrir(page);
  await expect(lignes(page)).toHaveText([b!, c!, a!]);
  // Une tâche seule dans son groupe ne peut franchir une frontière de statut.
  for (const id of IDS) {
    await expect(page.getByRole("button", { name: `Monter ${id}` })).toBeDisabled();
    await expect(page.getByRole("button", { name: `Descendre ${id}` })).toBeDisabled();
  }
  await page.reload();
  await expect(lignes(page)).toHaveText([b!, c!, a!]);
  const priorites = (await (await page.request.get("/api/taches")).json()).taches.map((t: { id: string; priorite: number }) => [t.id, t.priorite]);
  expect(priorites).toEqual([["T-0001", 10], ["T-0002", 20], ["T-0003", 30]]);
  expect(envois).toHaveLength(0);
  expect(ecritures(depuis)).toEqual([]);
  await joindre(info, { priorites, requetes: envois.length, base: ecritures(depuis) });
});

test("monter une tâche n'écrit que les notes déplacées, ordre relu après rechargement", async ({ page }, info) => {
  const { titres: [a, b, c], depuis } = await deposerInventaire(page, info, "ordre");
  const envois: Request[] = [];
  page.on("request", (r) => { if (estOrdre(r)) envois.push(r); });
  await ouvrir(page);
  await expect(lignes(page)).toHaveText([a!, b!, c!]);
  // Le Calendrier n'offre plus de planification manuelle.
  await expect(page.getByRole("button", { name: "Planifier un run" })).toHaveCount(0);

  await page.getByRole("button", { name: "Monter T-0003" }).click();
  await expect(lignes(page)).toHaveText([a!, c!, b!]);
  await expect.poll(() => envois.length, { message: "aucun POST /api/taches/priorites n'a quitté le navigateur" }).toBe(1);
  const reponse = await envois[0]!.response();
  expect(reponse!.status()).toBe(200);
  expect(envois[0]!.postDataJSON()).toEqual({ ordre: ["T-0001", "T-0003", "T-0002"] });
  const corps = await reponse!.json();
  expect(corps).toEqual({ ecrites: 2 });

  const file = ecritures(depuis);
  expect(file).toEqual([
    { id: "T-0003", champs: JSON.stringify({ priorite: 20 }), etat: "attente" },
    { id: "T-0002", champs: JSON.stringify({ priorite: 30 }), etat: "attente" },
  ]);

  // Le même ordre renvoyé (onglet dupliqué, coupure) n'enfile rien de plus.
  const rejeu = await page.request.post("/api/taches/priorites", { data: envois[0]!.postDataJSON(), headers: { origin: new URL(page.url()).origin } });
  expect(rejeu.status()).toBe(200);
  expect(await rejeu.json()).toEqual({ ecrites: 0 });
  expect(ecritures(depuis)).toHaveLength(2);

  // L'agent PC n'est pas passé : la liste suit déjà l'ordre demandé.
  const lues = (await (await page.request.get("/api/taches")).json()).taches.map((t: { id: string }) => t.id);
  expect(lues).toEqual(["T-0001", "T-0003", "T-0002"]);
  await page.reload();
  await expect(lignes(page)).toHaveText([a!, c!, b!]);

  await joindre(info, { requetes: envois.length, reponse: corps, base: file, relectureApi: lues });
});

test("une panne de la base est signalée, l'ordre revient, puis la relance écrit une fois", async ({ page }, info) => {
  const { titres: [a, b, c], depuis } = await deposerInventaire(page, info, "panne");
  const envois: Request[] = [];
  page.on("request", (r) => { if (estOrdre(r)) envois.push(r); });
  await ouvrir(page);
  await expect(lignes(page)).toHaveText([a!, b!, c!]);

  // Un autre écrivain tient la base : la transaction du serveur échoue à l'expiration de son
  // délai d'attente SQLite (5 s), sans rien écrire.
  const verrou = new DatabaseSync(base());
  verrou.exec("BEGIN IMMEDIATE");
  let panne;
  let corpsPanne: unknown;
  try {
    await page.getByRole("button", { name: "Monter T-0003" }).click();
    await expect(page.getByText(/Ordre non enregistré : .*database is locked/)).toBeVisible({ timeout: 15_000 });
    panne = (await envois[0]!.response())!;
    expect(panne.status()).toBe(500);
    corpsPanne = await panne.json();
  } finally {
    verrou.exec("ROLLBACK");
    verrou.close();
  }
  await expect(lignes(page)).toHaveText([a!, b!, c!]);
  expect(ecritures(depuis)).toEqual([]);

  await page.getByRole("button", { name: "Monter T-0003" }).click();
  await expect(lignes(page)).toHaveText([a!, c!, b!]);
  await expect.poll(() => envois.length).toBe(2);
  expect((await envois[1]!.response())!.status()).toBe(200);
  const file = ecritures(depuis);
  expect(file.map((e) => e.id)).toEqual(["T-0003", "T-0002"]);

  await joindre(info, { panne: { statut: panne.status(), corps: corpsPanne }, base: file });
});

test("sans identité du tailnet, le nouvel ordre est refusé et rien n'est écrit", async ({ page }, info) => {
  const { titres: [a, b, c], depuis } = await deposerInventaire(page, info, "sans-identite");
  // Le relais [::1] fait ce que ferait un appel qui n'est pas passé par tailscale serve.
  await ouvrir(page, `http://[::1]:${port()}/taskboard/taches`);
  await expect(lignes(page)).toHaveText([a!, b!, c!]);

  const envois: Request[] = [];
  page.on("request", (r) => { if (estOrdre(r)) envois.push(r); });
  await page.getByRole("button", { name: "Monter T-0003" }).click();
  await expect(page.getByText("Ordre non enregistré : écriture refusée : dans le conteneur, seul le tailnet identifie qui décide")).toBeVisible();
  await expect.poll(() => envois.length).toBe(1);
  const r = (await envois[0]!.response())!;
  expect(r.status()).toBe(403);
  const corpsRefus = await r.json();
  await expect(lignes(page)).toHaveText([a!, b!, c!]);
  expect(ecritures(depuis)).toEqual([]);

  await joindre(info, { refus: { statut: r.status(), corps: corpsRefus }, base: ecritures(depuis) });
});
