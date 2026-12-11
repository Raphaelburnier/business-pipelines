#!/usr/bin/env node
"use strict";
// Service sortie-runner du compose NAS : seule route du runner vers l'extérieur (18.12).
const path = require("node:path");
const { lireListe, lireMaitre, creerProxy } = require("../src/sortie-runner");

const liste = process.env.SORTIE_LISTE || path.join(__dirname, "../deploy/nas/sorties-runner.json");
const port = Number(process.env.SORTIE_PORT || 8888);
const domaines = lireListe(liste);
const maitre = lireMaitre(process.env.ORCH_SORTIE_MAITRE);
if (!maitre) console.error(JSON.stringify({ event: "sortie.maitre-absent", message: "ORCH_SORTIE_MAITRE vide : le runner ne joindra pas le maître" }));

const serveur = creerProxy({ domaines, maitre });
serveur.listen(port, "0.0.0.0", () => {
  console.log(JSON.stringify({ event: "sortie.pret", port, domaines: [...domaines], maitre: Boolean(maitre) }));
});
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => serveur.close(() => process.exit(0)));
