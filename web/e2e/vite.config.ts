import { defineConfig, type Plugin } from "vite";
import cockpit from "../vite.config.js";

const mutations = {
  navigation: {
    fichier: "/src/vues/Pipelines.tsx",
    avant: "onClick={suivreLien(aller, href)}",
    apres: "onClick={suivreLien(() => {}, href)}",
  },
  soumission: {
    fichier: "/src/vues/Demander.tsx",
    avant: "const peutEnvoyer = !envoi &&",
    apres: "const peutEnvoyer =",
  },
  // Parcours serveur (20.2) : la planification relit la liste au lieu d'écrire. La réponse
  // est un 200, le formulaire se ferme comme après un succès, et rien n'est enregistré.
  raccordement: {
    fichier: "/src/calendrier/api.ts",
    avant: 'planifier: (demande) => appeler<Objectif>("objectifs", demande),',
    apres: 'planifier: (_demande) => appeler<Objectif>("objectifs"),',
  },
};

function mutationMaquette(nom: string | undefined): Plugin[] {
  if (!nom) return [];
  if (!(nom in mutations)) {
    throw new Error(`Mutation inconnue : ${nom}`);
  }
  const { fichier, avant, apres } = mutations[nom as keyof typeof mutations];
  return [{
    name: "mutation-maquette",
    enforce: "pre",
    transform(code, id) {
      if (!id.endsWith(fichier)) return;
      if (code.split(avant).length !== 2) {
        this.error(`Le point de mutation « ${nom} » doit apparaître une fois dans ${fichier}`);
      }
      return { code: code.replace(avant, apres), map: null };
    },
  }];
}

export default defineConfig({
  ...cockpit,
  plugins: [...mutationMaquette(process.env.MUTATION_MAQUETTE || process.env.MUTATION_SERVEUR), ...(cockpit.plugins ?? [])],
  // Pas de proxy vers l'API du cockpit. Vite ne sert que le front.
  server: { ws: false },
});
