// Contrat approuvé : docs/SPEC-revue-locale-qwen.md. Résultat consultatif seulement.
const FIXE = Object.freeze({
  version: 1,
  model: "qwen2.5-coder:7b",
  model_digest:
    "dae161e27b0e90dd1856c8bb3209201fd6736d8eb66298e75ed87571486f4364",
  model_origin: "base",
  prompt_version: "ci-review-v1",
});
const MAX_MS = 240000;
const ERREURS = new Set([
  "Contexte trop long : revue complète indisponible.",
  "Revue complète limitée à 12 fichiers.",
  "Renommage ou suppression non pris en charge.",
  "PR fermée ou révisions périmées.",
  "Modèle attendu ou client indisponible.",
  "Sortie tronquée ou template différent.",
  "Lien, sous-module ou fichier trop volumineux.",
  "Revue locale expirée.",
  "Source GitHub indisponible ou trop volumineuse.",
  "Client de revue locale indisponible.",
]);
const erreurPublique = (v) =>
  ERREURS.has(v)
    ? v
    : "Revue indisponible sur le PC : validation, accès ou client en échec.";
const identiteCles = [
  ...Object.keys(FIXE),
  "depot",
  "pr",
  "base_sha",
  "head_sha",
];
const sha = (v) => typeof v === "string" && /^[a-f0-9]{40}$/.test(v);
const digest = (v) => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const objet = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const exact = (v, keys) =>
  objet(v) &&
  Object.keys(v).length === keys.length &&
  keys.every((k) => Object.hasOwn(v, k));
const texte = (v, min, max) =>
  typeof v === "string" && v.trim().length >= min && v.length <= max;
const chemin = (v) =>
  texte(v, 1, 300) &&
  !/[\s\\\x00-\x1f]/.test(v) &&
  !v.startsWith("/") &&
  !v.split("/").some((p) => ["", ".", "..", ".git"].includes(p));
function refuser(message = "Résultat de revue locale invalide.") {
  throw new Error(message);
}
function charge(v) {
  if (
    !exact(v, identiteCles) ||
    !Object.entries(FIXE).every(([k, val]) => v[k] === val) ||
    !texte(v.depot, 3, 200) ||
    !/^[\w.-]+\/[\w.-]+$/.test(v.depot) ||
    !Number.isSafeInteger(v.pr) ||
    v.pr < 1 ||
    !sha(v.base_sha) ||
    !sha(v.head_sha)
  )
    refuser();
  return v;
}
function capacite(v) {
  if (
    !exact(v, [...Object.keys(FIXE), "available", "reason"]) ||
    !Object.entries(FIXE).every(([k, val]) => v[k] === val) ||
    typeof v.available !== "boolean" ||
    !(v.reason === null || texte(v.reason, 1, 200))
  )
    return null;
  return v;
}
function resultat(v, attendu) {
  charge(attendu);
  if (
    Buffer.byteLength(JSON.stringify(v) ?? "") > 150000 ||
    !exact(v, [...identiteCles, "input_sha256", "coverage", "review"]) ||
    identiteCles.some((k) => v[k] !== attendu[k]) ||
    !digest(v.input_sha256)
  )
    refuser("Identité du résultat incorrecte.");
  const c = v.coverage;
  if (
    !exact(c, ["complete", "visible_ranges", "omitted_files"]) ||
    c.complete !== true ||
    !Array.isArray(c.omitted_files) ||
    c.omitted_files.length ||
    !objet(c.visible_ranges) ||
    Object.keys(c.visible_ranges).length < 1 ||
    Object.keys(c.visible_ranges).length > 12
  )
    refuser("Couverture incomplète.");
  for (const [file, ranges] of Object.entries(c.visible_ranges)) {
    if (
      !chemin(file) ||
      !Array.isArray(ranges) ||
      ranges.length !== 1 ||
      !Array.isArray(ranges[0]) ||
      ranges[0].length !== 2 ||
      ranges[0][0] !== 1 ||
      !Number.isSafeInteger(ranges[0][1]) ||
      ranges[0][1] < 1
    )
      refuser();
  }
  const r = v.review;
  if (
    !exact(r, ["verdict", "risk_level", "summary", "findings"]) ||
    !["APPROVE", "REQUEST_CHANGES"].includes(r.verdict) ||
    !["low", "medium", "high", "critical"].includes(r.risk_level) ||
    !texte(r.summary, 5, 1200) ||
    !Array.isArray(r.findings) ||
    r.findings.length > 20 ||
    (r.verdict === "APPROVE"
      ? r.risk_level !== "low" || r.findings.length !== 0
      : r.risk_level === "low" || !r.findings.length)
  )
    refuser();
  const deja = new Set();
  for (const f of r.findings) {
    if (
      !exact(f, [
        "file",
        "line",
        "category",
        "explanation",
        "suggested_patch",
      ]) ||
      !Object.hasOwn(c.visible_ranges, f.file) ||
      !Number.isSafeInteger(f.line) ||
      f.line < 1 ||
      f.line > c.visible_ranges[f.file][0][1] ||
      !["security", "logic", "concurrency", "performance"].includes(
        f.category,
      ) ||
      !texte(f.explanation, 12, 4000) ||
      !texte(f.suggested_patch, 1, 20000) ||
      !f.suggested_patch.startsWith(`--- a/${f.file}\n+++ b/${f.file}\n@@ `)
    )
      refuser();
    const key = JSON.stringify([f.file, f.line, f.category]);
    if (deja.has(key)) refuser();
    deja.add(key);
  }
  return v;
}
module.exports = { FIXE, MAX_MS, erreurPublique, charge, capacite, resultat };
