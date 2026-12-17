// Plugin Obsidian « Cockpit tâches » (module B de docs/SPEC-planning-vault.md, dépôt
// business-pipelines). Il ne lit le vault que lorsqu'Obsidian signale un changement : aucune
// relecture périodique. Il ne connaît ni le NAS ni aucun jeton, seulement l'agent local
// (bin/taches-vault-pc.js) sur 127.0.0.1 : le vault est dans OneDrive, aucun secret n'y entre.
//
// Obsidian impose une classe qui étend Plugin : c'est la seule classe de ce fichier.
const { Plugin, PluginSettingTab, Setting, TFile, requestUrl } = require("obsidian");

const TAG = "cockpit/tache";
const REBOND_MS = 1000;
// Seulement après un envoi en échec (agent arrêté) : sans échec, rien ne se répète.
const NOUVEL_ESSAI_MS = 60_000;
// Plafond d'un lot accepté par l'agent local ; le reste part à l'envoi suivant.
const LOT_MAX = 500;
const DEFAUTS = { port: 47811 };

function tagsDe(frontmatter) {
  const brut = frontmatter && (frontmatter.tags ?? frontmatter.tag);
  const liste = Array.isArray(brut) ? brut : typeof brut === "string" ? brut.split(/[,\s]+/) : [];
  return liste.filter((t) => typeof t === "string").map((t) => t.trim().replace(/^#/, ""));
}

const estTache = (cache) => Boolean(cache && cache.frontmatter && tagsDe(cache.frontmatter).includes(TAG));

async function empreinte(texte) {
  const octets = new TextEncoder().encode(texte.replace(/^﻿/, ""));
  const hache = await crypto.subtle.digest("SHA-256", octets);
  return Array.from(new Uint8Array(hache), (b) => b.toString(16).padStart(2, "0")).join("");
}

function frontmatterSimple(frontmatter) {
  const { position, ...reste } = frontmatter || {};
  return JSON.parse(JSON.stringify(reste));
}

module.exports = class CockpitTaches extends Plugin {
  async onload() {
    this.reglages = Object.assign({}, DEFAUTS, await this.loadData());
    // Chemins des notes connues comme tâches : un retrait n'est envoyé que pour elles.
    this.taches = new Set();
    // chemin -> { type: "note" | "retrait", ancienChemin? }
    this.attente = new Map();
    this.minuteur = null;
    this.inventaireEnAttente = true;
    this.addSettingTab(new ReglagesCockpitTaches(this.app, this));

    const demarrer = () => this.inventaire();
    if (this.app.metadataCache.resolved) this.app.workspace.onLayoutReady(demarrer);
    else {
      const ref = this.app.metadataCache.on("resolved", () => {
        this.app.metadataCache.offref(ref);
        demarrer();
      });
      this.registerEvent(ref);
    }

    this.registerEvent(this.app.metadataCache.on("changed", (fichier, _donnees, cache) => {
      if (!(fichier instanceof TFile) || fichier.extension !== "md") return;
      if (estTache(cache)) this.planifier(fichier.path, { type: "note" });
      else if (this.taches.has(fichier.path)) this.planifier(fichier.path, { type: "retrait" });
      else this.retirerRenommee(fichier.path);
    }));
    // Une note renommée n'entre dans `this.taches` qu'à la confirmation du NAS. D'ici là, le NAS
    // la connaît encore sous son chemin d'origine, gardé dans `ancienChemin` de l'événement en
    // attente : un second renommage ou une suppression doit partir de ce chemin-là.
    this.registerEvent(this.app.vault.on("delete", (fichier) => {
      const enAttente = this.attente.get(fichier.path);
      if (enAttente && enAttente.ancienChemin) {
        this.attente.delete(fichier.path);
        this.planifier(enAttente.ancienChemin, { type: "retrait" });
      } else if (this.taches.has(fichier.path)) this.planifier(fichier.path, { type: "retrait" });
      else this.attente.delete(fichier.path);
    }));
    this.registerEvent(this.app.vault.on("rename", (fichier, ancien) => {
      if (!(fichier instanceof TFile)) return;
      const enAttente = this.attente.get(ancien);
      const connue = this.taches.has(ancien);
      if (!connue && !(enAttente && enAttente.type === "note")) return;
      const origine = (enAttente && enAttente.ancienChemin) || (connue ? ancien : null);
      this.taches.delete(ancien);
      this.attente.delete(ancien);
      this.planifier(fichier.path, origine ? { type: "note", ancienChemin: origine } : { type: "note" });
    }));
  }

  onunload() {
    if (this.minuteur) window.clearTimeout(this.minuteur);
  }

  // Une note renommée, pas encore confirmée, qui perd son tag : le NAS la connaît encore
  // sous son chemin d'origine, c'est lui qu'il faut retirer.
  retirerRenommee(chemin) {
    const enAttente = this.attente.get(chemin);
    if (!enAttente || !enAttente.ancienChemin) return;
    this.attente.delete(chemin);
    this.planifier(enAttente.ancienChemin, { type: "retrait" });
  }

  planifier(chemin, evenement) {
    const avant = this.attente.get(chemin);
    // Un renommage suivi d'une modification garde son ancien chemin.
    if (avant && avant.ancienChemin && evenement.type === "note" && !evenement.ancienChemin) {
      evenement = { ...evenement, ancienChemin: avant.ancienChemin };
    }
    this.attente.set(chemin, evenement);
    this.relancer(REBOND_MS);
  }

  relancer(delai) {
    if (this.minuteur) window.clearTimeout(this.minuteur);
    this.minuteur = window.setTimeout(() => this.vider(), delai);
  }

  url() {
    return `http://127.0.0.1:${Number(this.reglages.port) || DEFAUTS.port}/taches`;
  }

  async envoyer(corps) {
    const reponse = await requestUrl({
      url: this.url(),
      method: "POST",
      contentType: "application/json",
      body: JSON.stringify(corps),
      throw: false,
    });
    return reponse;
  }

  async decrire(fichier) {
    const texte = await this.app.vault.read(fichier);
    const cache = this.app.metadataCache.getFileCache(fichier);
    if (!estTache(cache)) return null;
    return { chemin: fichier.path, empreinte: await empreinte(texte), frontmatter: frontmatterSimple(cache.frontmatter) };
  }

  async inventaire() {
    const notes = [];
    for (const fichier of this.app.vault.getMarkdownFiles()) {
      if (!estTache(this.app.metadataCache.getFileCache(fichier))) continue;
      const note = await this.decrire(fichier);
      if (note) notes.push(note);
    }
    this.taches = new Set(notes.map((n) => n.chemin));
    try {
      const reponse = await this.envoyer({ type: "inventaire", notes });
      if (reponse.status !== 200) throw new Error(`HTTP ${reponse.status}`);
      this.inventaireEnAttente = false;
    } catch (err) {
      console.warn(`cockpit-taches : inventaire non envoyé (${err.message}), nouvel essai dans 60 s`);
      this.inventaireEnAttente = true;
      this.relancer(NOUVEL_ESSAI_MS);
    }
  }

  async vider() {
    this.minuteur = null;
    // Un inventaire refusé (par ex. id en double) ne doit pas bloquer les événements.
    if (this.inventaireEnAttente) await this.inventaire();
    const lot = [...this.attente.entries()].slice(0, LOT_MAX);
    for (const [chemin] of lot) this.attente.delete(chemin);
    if (!lot.length) return undefined;
    const evenements = [];
    for (const [chemin, ev] of lot) {
      if (ev.type === "retrait") {
        evenements.push({ type: "retrait", chemin });
        continue;
      }
      const fichier = this.app.vault.getAbstractFileByPath(chemin);
      const note = fichier instanceof TFile ? await this.decrire(fichier) : null;
      if (note) evenements.push({ type: "note", ...note, ...(ev.ancienChemin ? { ancienChemin: ev.ancienChemin } : {}) });
      else if (this.taches.has(chemin)) evenements.push({ type: "retrait", chemin });
      else if (ev.ancienChemin) evenements.push({ type: "retrait", chemin: ev.ancienChemin });
    }
    try {
      const reponse = await this.envoyer({ type: "evenements", evenements });
      if (reponse.status !== 200) throw new Error(`HTTP ${reponse.status}`);
      const resultats = (reponse.json && reponse.json.resultats) || [];
      for (const ev of evenements) {
        const r = resultats.find((x) => x.chemin === ev.chemin);
        if (r && r.ok) {
          if (ev.type === "note") this.taches.add(ev.chemin);
          else this.taches.delete(ev.chemin);
        } else if (r && r.ecart) {
          // La note a encore changé entre la lecture et la vérification : sa prochaine
          // modification la renverra, et l'événement « changed » arrive déjà en général.
          console.warn(`cockpit-taches : ${r.erreur}`);
          // Un renommage non confirmé garde son ancien chemin pour le prochain envoi.
          if (ev.type === "note" && ev.ancienChemin) {
            const avant = this.attente.get(ev.chemin);
            if (!avant) this.attente.set(ev.chemin, { type: "note", ancienChemin: ev.ancienChemin });
            else if (avant.type === "note" && !avant.ancienChemin) this.attente.set(ev.chemin, { ...avant, ancienChemin: ev.ancienChemin });
            // 60 s et non 1 s : un écart qui dure ne doit pas faire tourner une boucle serrée.
            this.relancer(NOUVEL_ESSAI_MS);
          }
        } else if (!r || r.transitoire) {
          // Sans résultat, l'agent n'a rien tranché : l'événement est renvoyé comme après une panne.
          console.warn(`cockpit-taches : ${ev.chemin} non relayée (${r ? r.erreur : "aucun résultat"}), nouvel essai dans 60 s`);
          const avant = this.attente.get(ev.chemin);
          if (!avant) this.attente.set(ev.chemin, ev.type === "retrait" ? { type: "retrait" } : { type: "note", ...(ev.ancienChemin ? { ancienChemin: ev.ancienChemin } : {}) });
          else if (ev.type === "note" && ev.ancienChemin && avant.type === "note" && !avant.ancienChemin) this.attente.set(ev.chemin, { ...avant, ancienChemin: ev.ancienChemin });
          this.relancer(NOUVEL_ESSAI_MS);
        } else if (r) {
          console.warn(`cockpit-taches : ${ev.chemin} refusée par le cockpit : ${r.erreur}`);
        }
      }
    } catch (err) {
      console.warn(`cockpit-taches : envoi impossible (${err.message}), nouvel essai dans 60 s`);
      for (const [chemin, ev] of lot) if (!this.attente.has(chemin)) this.attente.set(chemin, ev);
      this.relancer(NOUVEL_ESSAI_MS);
    }
    // Un lot plafonné laisse des événements en attente : sans échec programmé, ils partent tout de suite.
    if (this.attente.size && this.minuteur === null) this.relancer(REBOND_MS);
    return undefined;
  }
};

class ReglagesCockpitTaches extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    this.containerEl.empty();
    new Setting(this.containerEl)
      .setName("Port de l'agent local")
      .setDesc("Port de bin/taches-vault-pc.js sur 127.0.0.1 (TACHES_PC_PORT). Aucun jeton ici : le vault est synchronisé par OneDrive.")
      .addText((champ) => champ.setValue(String(this.plugin.reglages.port)).onChange(async (valeur) => {
        const port = Number(valeur);
        if (!Number.isInteger(port) || port < 1024 || port > 65535) return;
        this.plugin.reglages.port = port;
        await this.plugin.saveData(this.plugin.reglages);
      }));
  }
}
