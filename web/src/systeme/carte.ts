// La carte du système agentique, écrite à la main à partir du code, du registre et de l'état
// servi (relevé du 2026-12-24). Ce n'est pas une donnée vivante : l'état des runs et des
// machines reste dans la topologie. Quand une brique change de rôle, c'est ici qu'on la
// corrige ; carte.test.ts échoue si un service du compose ou le pipeline des projets change
// sans elle. Dépôt public : ni adresse, ni nom de machine du tailnet.

export const RELEVE = "2026-12-24";
/** Le pipeline que déroule l'onglet « Boucle d'un run », celui des projets de développement. */
export const PIPELINE = "improve-app@11";

export type Zone = "interfaces" | "nas" | "pc" | "cloud";
export type Genre = "humain" | "service" | "donnee" | "moteur" | "externe" | "app";
export type Statut = "actif" | "partiel" | "arrete";
export type Famille = "commande" | "execution" | "lecture" | "livraison" | "modeles" | "dev";

export interface Brique {
  id: string;
  titre: string;
  sous: string;
  zone: Zone;
  genre: Genre;
  statut: Statut;
  x: number;
  y: number;
  resume: string;
  faits: string[];
  /** Services de docker-compose.yaml que la brique décrit. */
  services?: string[];
  depuis?: string;
  depot?: string;
}

export interface Lien {
  de: string;
  vers: string;
  famille: Famille;
  libelle?: string;
}

export interface ZoneCarte {
  id: Zone;
  titre: string;
  sous: string;
  x: number;
  y: number;
  largeur: number;
  hauteur: number;
}

export const LARGEUR_BRIQUE = 230;
export const HAUTEUR_BRIQUE = 74;

export const ZONES: ZoneCarte[] = [
  { id: "interfaces", titre: "Interfaces", sous: "qui décide, qui code", x: 0, y: 0, largeur: 1770, hauteur: 130 },
  { id: "nas", titre: "NAS Synology", sous: "décide et stocke · tailnet seulement", x: 0, y: 160, largeur: 1170, hauteur: 690 },
  { id: "pc", titre: "PC WSL", sous: "veille possible · calcule", x: 1200, y: 160, largeur: 570, hauteur: 560 },
  { id: "cloud", titre: "Cloud", sous: "modèles et forge", x: 1200, y: 750, largeur: 570, hauteur: 270 },
];

export const FAMILLES: Record<Famille, { nom: string; detail: string }> = {
  commande: { nom: "Commande", detail: "une décision devient une commande signée, puis un run" },
  execution: { nom: "Exécution", detail: "le moteur distribue les étapes, le PC fait travailler les agents" },
  lecture: { nom: "Observation", detail: "événements, notes du vault, chat et alertes" },
  livraison: { nom: "Livraison", detail: "du run réussi jusqu'à la production" },
  modeles: { nom: "Modèles", detail: "abonnements Claude et Codex, modèles locaux, GPU" },
  dev: { nom: "Développement", detail: "les sessions d'agents qui font évoluer le système lui-même" },
};

// Colonnes de 300 et rangées de 130 : l'écart entre deux briques laisse la place à l'étiquette
// d'un lien sans qu'elle recouvre un nom.
const C = [30, 330, 630, 930] as const;
const R = [200, 330, 460, 590, 720] as const;
const P = [1230, 1530] as const;
const N = [800, 910] as const;

export const BRIQUES: Brique[] = [
  // ---------- Interfaces ----------
  {
    id: "telephone",
    titre: "Raphaël",
    sous: "téléphone · PC · tailnet",
    zone: "interfaces",
    genre: "humain",
    statut: "actif",
    x: C[0],
    y: 40,
    resume: "Le seul humain de la boucle. Il lance les runs, tranche les décisions, fusionne les PR sensibles et demande chaque livraison.",
    faits: [
      "Identité prouvée par Tailscale, jamais par un champ de texte",
      "Une livraison en production ne part que de lui, depuis le cockpit",
      "Une seule file de décisions, triée par urgence",
      "Accès administrateur au NAS par une clé protégée par une phrase secrète",
    ],
  },
  {
    id: "sessions",
    titre: "Sessions d'agents",
    sous: "Claude Code · Codex",
    zone: "interfaces",
    genre: "humain",
    statut: "actif",
    x: P[0],
    y: 40,
    resume: "Les sessions interactives qui écrivent le système lui-même : cockpit, moteur, registre. Elles ouvrent des PR sur des branches claude/, codex/, agent/ ou automation/.",
    faits: [
      "Règles communes à Claude et Codex dans agent-registry, shared/AGENTS.md",
      "Leurs clés SSH vers le NAS sont limitées : envoi Git, sauvegarde, catalogue des modèles",
      "Une PR qui touche un fichier sensible attend une fusion humaine",
      "Elles préparent une livraison, elles ne la lancent jamais",
    ],
  },

  // ---------- NAS : entrée et lecture ----------
  {
    id: "tailscale",
    titre: "Entrée du tailnet",
    sous: "Tailscale serve · relais",
    zone: "nas",
    genre: "service",
    statut: "actif",
    services: ["cockpit-relais", "tailscale-whois"],
    x: C[0],
    y: R[0],
    resume: "La seule porte du cockpit. Tailscale sert l'interface sur le tailnet, un relais la transmet au cockpit par un socket privé.",
    faits: [
      "Serve, jamais funnel : rien n'est joignable depuis internet",
      "cockpit-relais transmet l'identité prouvée ; le port interne du cockpit n'en accepte aucune",
      "tailscale-whois dit au maître quelle machine l'appelle",
    ],
    depuis: "2026-08-20",
  },
  {
    id: "cockpit",
    titre: "Cockpit",
    sous: "API · React",
    zone: "nas",
    genre: "service",
    statut: "actif",
    services: ["cockpit"],
    x: C[1],
    y: R[0],
    resume: "L'interface et son API. Il lit l'event store, dépose des commandes signées et n'a aucune clé de modèle.",
    faits: [
      "Pilotage : runs, planning, missions, analyse",
      "Configuration : pipelines et agents. Métiers : Finance, Marketing, AI Studio",
      "Fermer la page n'arrête rien : la commande attend dans une file durable",
      "Refuse avant la file un run dont le quota ou la machine manque",
      "Droits Docker réduits et mémoire plafonnée, comme les autres services",
    ],
    depuis: "2026-08-19",
    depot: "business-pipelines",
  },
  {
    id: "chat",
    titre: "Demander",
    sous: "chat du cockpit",
    zone: "nas",
    genre: "service",
    statut: "actif",
    x: C[2],
    y: R[0],
    resume: "La conversation du cockpit. Elle explique un run, lit les tâches et cherche dans la documentation du vault.",
    faits: [
      "Trois répondants au choix : Cockpit, Claude ou Codex",
      "Les appels au modèle partent du runner, jamais du service exposé",
      "Les sources du vault passent par le PC : PC éteint, il reste l'état du cockpit",
      "Une fusion ou une livraison reste un clic humain",
    ],
    depuis: "2026-09-25",
  },
  {
    id: "aistudio",
    titre: "AI Studio",
    sous: "images · archive sur le NAS",
    zone: "nas",
    genre: "app",
    statut: "partiel",
    x: C[3],
    y: R[0],
    resume: "Génération d'images par lots sur le GPU du PC. Tout passe par le cockpit, et seules les images validées sont archivées.",
    faits: [
      "Profils, références, file durable, galerie et export du workflow exact",
      "Le navigateur ne parle jamais à ComfyUI",
      "Les modèles sont rangés sur le NAS, puis copiés vers le PC",
      "Les images de référence ne sont pas encore injectées dans la génération",
    ],
    depuis: "2026-09-29",
  },

  // ---------- NAS : état ----------
  {
    id: "approbations",
    titre: "Décisions",
    sous: "gel · approbation",
    zone: "nas",
    genre: "donnee",
    statut: "actif",
    x: C[0],
    y: R[1],
    resume: "Ce qui attend Raphaël : approbations de runs, plans gelés, PR sensibles, livraisons. Rangé hors des dossiers où les agents écrivent.",
    faits: [
      "Une approbation porte sur un texte figé, et c'est ce texte qui s'exécute",
      "Une approbation périme : on ne valide pas un plan sur des données trop vieilles",
      "Une consigne libre peut remplacer un oui ou un non",
    ],
    depuis: "2026-08-18",
  },
  {
    id: "eventstore",
    titre: "Event store",
    sous: "SQLite · runs et commandes",
    zone: "nas",
    genre: "donnee",
    statut: "actif",
    x: C[1],
    y: R[1],
    resume: "L'état d'exécution et rien d'autre : runs, étapes, événements, approbations, commandes. Les définitions vivent dans git.",
    faits: [
      "Un run attend un quota, une connexion, une machine, une décision ou du code à jour : il n'échoue pas pour autant",
      "Les commandes survivent à un redémarrage et ne sont prises qu'une fois",
      "Copie chiffrée tirée chaque jour par le PC",
    ],
    depuis: "2026-09-18",
    depot: "agent-orchestrator",
  },
  {
    id: "runner",
    titre: "Runner",
    sous: "file des runs et du chat",
    zone: "nas",
    genre: "service",
    statut: "actif",
    services: ["runner"],
    x: C[2],
    y: R[1],
    resume: "Il prend les commandes dans l'event store et lance le moteur. Deux files séparées : une conversation n'attend pas un run.",
    faits: [
      "Les agents du NAS tournent sous un compte dédié, sans accès au jeton d'abonnement",
      "Sur un réseau interne : aucune sortie directe vers internet",
      "Les runs vivants survivent à une livraison du cockpit",
    ],
    depuis: "2026-09-23",
    depot: "business-pipelines",
  },
  {
    id: "sortie",
    titre: "Sortie du runner",
    sous: "proxy à liste blanche",
    zone: "nas",
    genre: "service",
    statut: "actif",
    services: ["sortie-runner"],
    x: C[3],
    y: R[1],
    resume: "La seule issue du runner vers l'extérieur. Un domaine absent de la liste est refusé.",
    faits: [
      "Liste versionnée dans le dépôt, avec une raison par domaine",
      "Le runner n'est relié qu'à lui, sur un réseau sans internet",
    ],
    depuis: "2026-12-12",
    depot: "business-pipelines",
  },

  // ---------- NAS : moteur ----------
  {
    id: "registre",
    titre: "agent-registry",
    sous: "agents · pipelines · skills",
    zone: "nas",
    genre: "donnee",
    statut: "actif",
    x: C[0],
    y: R[2],
    resume: "Les définitions réutilisables, chacune à une version épinglée. Corriger un agent, c'est publier la version suivante.",
    faits: [
      "13 agents et 4 pipelines : improve-app, finance-research, marketing, marketing-dialogue",
      "Une version publiée ne change plus, la CI le refuse",
      "Un skill versionné est ajouté à la consigne de l'agent qui le cite",
      "Un agent peut renvoyer au travail, jamais valider : un script ou un humain tranche",
    ],
    depuis: "2026-09-17",
    depot: "agent-registry",
  },
  {
    id: "moteur",
    titre: "agent-orchestrator",
    sous: "moteur en graphe",
    zone: "nas",
    genre: "moteur",
    statut: "actif",
    x: C[1],
    y: R[2],
    resume: "L'interpréteur générique. Il ne connaît ni les agents ni le métier : tout vient du pipeline et de la fiche du projet.",
    faits: [
      "Nœuds agent, script, revue et approbation ; deux branches peuvent avancer en parallèle",
      "Cycles bornés par maxLoops, comptés par cycle",
      "Quota épuisé : un agent de secours peut prendre l'étape",
      "Checkpoints git : un run échoué repart de l'étape fautive",
    ],
    depuis: "2026-08-17",
    depot: "agent-orchestrator",
  },
  {
    id: "maitre",
    titre: "Maître",
    sous: "WebSocket · distribution",
    zone: "nas",
    genre: "service",
    statut: "actif",
    services: ["maitre"],
    x: C[2],
    y: R[2],
    resume: "Le répartiteur : il envoie chaque étape à la machine capable de la faire. C'est du code, pas un modèle.",
    faits: [
      "Service permanent, séparé du runner",
      "N'accepte que les machines autorisées, identifiées par Tailscale",
      "Les messages sont numérotés, acquittés et rejoués après une coupure",
      "Machine absente : le run attend son retour, sans la réveiller",
    ],
    depuis: "2026-09-21",
    depot: "agent-orchestrator",
  },
  {
    id: "livreur",
    titre: "Livreur",
    sous: "construit · bascule · restaure",
    zone: "nas",
    genre: "service",
    statut: "actif",
    services: ["livreur"],
    x: C[3],
    y: R[2],
    resume: "Livre le cockpit depuis le cockpit. Il propose une version, et sur demande de Raphaël il construit, bascule et contrôle.",
    faits: [
      "Ne livre que des commits déjà fusionnés",
      "L'image se construit et passe ses tests sur le NAS avant la bascule",
      "Restaure la version précédente si la santé ne revient pas",
      "Un changement du modèle de déploiement demande une approbation distincte",
      "Seul service à parler à Docker ; il ne se livre pas lui-même",
    ],
    depuis: "2026-09-29",
    depot: "business-pipelines",
  },

  // ---------- NAS : git et livraison ----------
  {
    id: "metiers",
    titre: "Pipelines métier",
    sous: "finance · marketing",
    zone: "nas",
    genre: "moteur",
    statut: "actif",
    services: ["marketing"],
    x: C[0],
    y: R[3],
    resume: "Les mêmes briques, hors du code. Finance produit des analyses sourcées ; Marketing fait débattre deux analystes avant une décision humaine.",
    faits: [
      "Finance ne passe aucun ordre : achats et ventes restent manuels",
      "Rien ne se publie seul : ces projets n'ouvrent pas de PR",
      "Les données extérieures sont collectées par du code, l'agent lit un fichier",
      "Se lancent à la demande, depuis leur page",
    ],
    depuis: "2026-09-12",
  },
  {
    id: "workspaces",
    titre: "Dossiers de run",
    sous: "un par run · jetables",
    zone: "nas",
    genre: "donnee",
    statut: "actif",
    x: C[1],
    y: R[3],
    resume: "Un dossier de travail par run, cloné depuis la branche principale. Les agents y écrivent, donc rien de ce qui décide n'y vit.",
    faits: [
      "Remis à jour avec la branche principale avant chaque étape",
      "Un conflit met le run en attente au lieu de l'écraser",
      "Les fichiers d'échange entre agents sont retirés avant la publication",
    ],
  },
  {
    id: "bare",
    titre: "Dépôts git du NAS",
    sous: "travail · miroirs",
    zone: "nas",
    genre: "donnee",
    statut: "actif",
    x: C[2],
    y: R[3],
    resume: "Les dépôts où les runs poussent leur travail, et les miroirs en lecture seule que le livreur prend comme référence.",
    faits: [
      "Cinq dépôts de travail : cockpit, moteur, registre, secrets, marketing",
      "Le PC y pousse avec une clé qui ne sait faire que cela",
      "Les miroirs du livreur sont hors de portée de cette clé",
    ],
  },
  {
    id: "publieur",
    titre: "Publieur",
    sous: "PR · miroirs · sans agent",
    zone: "nas",
    genre: "service",
    statut: "actif",
    services: ["publieur"],
    x: C[3],
    y: R[4],
    resume: "Le seul service à détenir les jetons GitHub. Il pousse les branches agent/, ouvre les PR et tient les miroirs à jour.",
    faits: [
      "Relève l'état des PR et marque celles qui touchent un fichier sensible",
      "Un jeton pour publier, un autre en lecture seule pour les miroirs",
      "Ramène la branche principale de GitHub vers le NAS",
    ],
    depuis: "2026-09-27",
    depot: "business-pipelines",
  },

  // ---------- NAS : suivi et sorties ----------
  {
    id: "alerteur",
    titre: "Alerteur",
    sous: "courriel · échecs et incidents",
    zone: "nas",
    genre: "service",
    statut: "actif",
    services: ["alerteur"],
    x: C[0],
    y: R[4],
    resume: "Prévient par courriel d'un run échoué ou d'une machine en panne, même si le PC est éteint.",
    faits: [
      "Lit les événements, n'a aucun pouvoir sur les runs",
      "Un message ne contient que le contexte minimal et un lien",
      "Les répétitions sont regroupées et les envois ratés repris",
    ],
    depuis: "2026-10-29",
    depot: "business-pipelines",
  },
  {
    id: "planning",
    titre: "Planning",
    sous: "tâches · calendrier",
    zone: "nas",
    genre: "app",
    statut: "actif",
    x: C[1],
    y: R[4],
    resume: "Les tâches ouvertes, lues dans les notes du vault, et les runs planifiés. Une tâche se lance seulement si son cadrage est complet.",
    faits: [
      "La note du vault fait foi : objectif, critères, dépendances, statut",
      "Une dépendance non terminée bloque le lancement",
      "Tient compte des quotas avant de lancer plusieurs runs",
    ],
    depuis: "2026-10-23",
  },
  {
    id: "releases",
    titre: "Release du cockpit",
    sous: "cockpit · moteur · registre",
    zone: "nas",
    genre: "donnee",
    statut: "actif",
    x: C[3],
    y: R[3],
    resume: "Une release fige les trois commits livrés ensemble. L'état de santé du cockpit donne la version réellement servie.",
    faits: [
      "Les trois commits sont notés à chaque livraison",
      "Les dernières releases et sauvegardes sont gardées pour revenir en arrière",
      "Fusionner sur GitHub ne livre rien : ce sont deux états distincts",
    ],
  },

  // ---------- PC ----------
  {
    id: "workerpc",
    titre: "Worker PC",
    sous: "étapes de code et de revue",
    zone: "pc",
    genre: "service",
    statut: "actif",
    x: P[0],
    y: R[0],
    resume: "Il exécute les étapes de développement. Il ouvre lui-même la connexion vers le maître et reprend seul après une coupure.",
    faits: [
      "Deux étapes à la fois",
      "Tourne depuis une copie figée du moteur, comparée à la version du NAS",
      "N'accepte que les dépôts de sa liste",
      "Le PC n'est jamais réveillé pour une tâche",
    ],
    depuis: "2026-09-21",
    depot: "agent-orchestrator",
  },
  {
    id: "bacasable",
    titre: "Bac à sable",
    sous: "Bubblewrap · par étape",
    zone: "pc",
    genre: "service",
    statut: "actif",
    x: P[1],
    y: R[0],
    resume: "Chaque agent Claude du worker tourne dans un espace fermé : son dossier de run, et rien du dossier personnel.",
    faits: [
      "Clés SSH, jetons et vault sont invisibles pour l'agent",
      "Le système est en lecture seule",
      "Les tests du projet tournent sur une copie isolée, sans réseau",
    ],
    depuis: "2026-11-19",
    depot: "agent-orchestrator",
  },
  {
    id: "ponts",
    titre: "Ponts du PC",
    sous: "vault · tâches · mesures",
    zone: "pc",
    genre: "service",
    statut: "actif",
    x: P[0],
    y: R[1],
    resume: "De petits services qui appellent le cockpit depuis le PC : lecture du vault, recherche documentaire, synchronisation des tâches, mesures d'usage.",
    faits: [
      "Aucun service du PC n'est ouvert pour eux : c'est toujours le PC qui appelle",
      "L'index et la recherche restent sur le PC, seuls les extraits choisis partent",
      "La page Analyse vient des journaux de Claude Code, Codex et Ollama",
    ],
    depuis: "2026-10-13",
  },
  {
    id: "vault",
    titre: "Vaults Obsidian",
    sous: "savoir · notes de tâches",
    zone: "pc",
    genre: "donnee",
    statut: "actif",
    x: P[1],
    y: R[1],
    resume: "La mémoire écrite. Un vault garde le savoir général, l'autre décrit Agentic OS et porte les tâches ouvertes.",
    faits: [
      "Le suivi d'une étape se tient dans sa note, à un seul endroit",
      "Un agent de run ne modifie jamais ces notes",
      "Versionnés dans git",
    ],
  },
  {
    id: "ollama",
    titre: "Modèles locaux",
    sous: "Ollama · harness",
    zone: "pc",
    genre: "service",
    statut: "actif",
    x: P[0],
    y: R[2],
    resume: "Les modèles qui tournent sur le GPU du PC, pour les petites décisions et les gros volumes.",
    faits: [
      "Le harness propose l'action probable depuis la recherche des runs, sans l'exécuter",
      "Répond aux questions en langage courant de la page Analyse",
      "Une revue de PR par un modèle local existe, à titre consultatif",
    ],
    depuis: "2026-12-04",
  },
  {
    id: "comfyui",
    titre: "ComfyUI",
    sous: "GPU · images",
    zone: "pc",
    genre: "service",
    statut: "partiel",
    x: P[1],
    y: R[2],
    resume: "Le moteur d'images d'AI Studio. Disponible seulement quand il est lancé sur le PC.",
    faits: ["Le cockpit l'appelle, jamais le navigateur", "Partage le GPU avec les modèles locaux"],
    depuis: "2026-09-29",
  },
  {
    id: "sauvegarde",
    titre: "Sauvegarde",
    sous: "chaque jour · chiffrée",
    zone: "pc",
    genre: "service",
    statut: "actif",
    x: P[0],
    y: R[3],
    resume: "Le PC tire chaque jour une copie cohérente de l'état du cockpit et la garde chiffrée, hors du NAS.",
    faits: [
      "14 archives conservées",
      "Une restauration se vérifie toujours dans un dossier neuf",
      "Clé SSH limitée : elle demande la sauvegarde, elle n'ouvre pas de session",
    ],
    depuis: "2026-10-28",
    depot: "business-pipelines",
  },
  {
    id: "omniroute",
    titre: "OmniRoute",
    sous: "passerelle de secours",
    zone: "pc",
    genre: "service",
    statut: "arrete",
    x: P[1],
    y: R[3],
    resume: "L'ancienne passerelle vers d'autres modèles. Arrêtée : les agents utilisent directement les abonnements Claude et Codex.",
    faits: ["Désactivée depuis le 2026-11-29", "Le relevé des modèles continue, mais arrive vide"],
    depuis: "2026-09-15",
  },

  // ---------- Cloud ----------
  {
    id: "anthropic",
    titre: "Claude",
    sous: "abonnement · Agent SDK",
    zone: "cloud",
    genre: "externe",
    statut: "actif",
    x: P[0],
    y: N[0],
    resume: "Le modèle des plans, des revues et du chat. La vraie limite est le quota, sur cinq heures et sur la semaine.",
    faits: [
      "Quota atteint : l'étape attend la réinitialisation",
      "Une réserve peut être gardée pour les sessions de Raphaël",
      "Relit aussi les PR sur GitHub",
    ],
  },
  {
    id: "openai",
    titre: "Codex",
    sous: "abonnement · CLI native",
    zone: "cloud",
    genre: "externe",
    statut: "actif",
    x: P[1],
    y: N[0],
    resume: "Le modèle qui écrit le code par défaut. Le plan et la revue viennent d'un autre modèle.",
    faits: [
      "Codeur par défaut du pipeline improve-app",
      "L'équipe du projet peut confier une étape à l'un ou à l'autre",
      "Prend le relais de la revue GitHub si Claude est indisponible",
    ],
    depuis: "2026-10-06",
  },
  {
    id: "github",
    titre: "GitHub",
    sous: "CI · revue · fusion",
    zone: "cloud",
    genre: "externe",
    statut: "actif",
    x: P[0],
    y: N[1],
    resume: "La forge et la porte automatique. Une PR d'agent est fusionnée seulement si tout est prouvé.",
    faits: [
      "CI verte sur le commit exact, testée avec la branche principale du moment",
      "Revue approuvée obligatoire, aucune conversation ouverte",
      "Aucun fichier sensible : sinon la fusion revient à Raphaël",
      "Une CI rouge est renvoyée à un agent, un nombre limité de fois",
    ],
    depuis: "2026-09-25",
  },
];

export const LIENS: Lien[] = [
  // Commande : de la décision au run.
  { de: "telephone", vers: "tailscale", famille: "commande", libelle: "tailnet" },
  { de: "tailscale", vers: "cockpit", famille: "commande", libelle: "identité" },
  { de: "cockpit", vers: "approbations", famille: "commande", libelle: "décider" },
  { de: "cockpit", vers: "eventstore", famille: "commande", libelle: "commande signée" },
  { de: "eventstore", vers: "runner", famille: "commande", libelle: "file" },
  { de: "runner", vers: "moteur", famille: "commande", libelle: "lance" },
  { de: "moteur", vers: "maitre", famille: "commande", libelle: "étapes" },
  { de: "maitre", vers: "workerpc", famille: "commande", libelle: "distribue" },

  // Exécution.
  { de: "registre", vers: "moteur", famille: "execution", libelle: "versions" },
  { de: "metiers", vers: "moteur", famille: "execution", libelle: "même moteur" },
  { de: "moteur", vers: "workspaces", famille: "execution", libelle: "checkpoints" },
  { de: "moteur", vers: "approbations", famille: "execution", libelle: "gel" },
  { de: "workerpc", vers: "bacasable", famille: "execution", libelle: "enferme" },
  { de: "runner", vers: "sortie", famille: "execution", libelle: "sortie" },

  // Observation.
  { de: "moteur", vers: "eventstore", famille: "lecture", libelle: "événements" },
  { de: "eventstore", vers: "cockpit", famille: "lecture", libelle: "en direct" },
  { de: "eventstore", vers: "alerteur", famille: "lecture", libelle: "échecs" },
  { de: "cockpit", vers: "chat", famille: "lecture", libelle: "questions" },
  { de: "vault", vers: "ponts", famille: "lecture", libelle: "notes" },
  { de: "ponts", vers: "chat", famille: "lecture", libelle: "extraits" },
  { de: "ponts", vers: "planning", famille: "lecture", libelle: "tâches" },
  { de: "eventstore", vers: "sauvegarde", famille: "lecture", libelle: "copie du jour" },

  // Livraison.
  { de: "workspaces", vers: "bare", famille: "livraison", libelle: "agent/" },
  { de: "bare", vers: "publieur", famille: "livraison", libelle: "à publier" },
  { de: "publieur", vers: "github", famille: "livraison", libelle: "PR" },
  { de: "github", vers: "publieur", famille: "livraison", libelle: "main fusionné" },
  { de: "publieur", vers: "bare", famille: "livraison", libelle: "miroirs" },
  { de: "bare", vers: "livreur", famille: "livraison", libelle: "commits fusionnés" },
  { de: "eventstore", vers: "livreur", famille: "livraison", libelle: "demande de Raphaël" },
  { de: "livreur", vers: "releases", famille: "livraison", libelle: "construit" },
  { de: "livreur", vers: "cockpit", famille: "livraison", libelle: "bascule" },

  // Modèles.
  { de: "bacasable", vers: "anthropic", famille: "modeles", libelle: "plan · revue" },
  { de: "workerpc", vers: "openai", famille: "modeles", libelle: "code" },
  { de: "sortie", vers: "anthropic", famille: "modeles", libelle: "agents du NAS" },
  { de: "cockpit", vers: "ollama", famille: "modeles", libelle: "action probable" },
  { de: "aistudio", vers: "comfyui", famille: "modeles", libelle: "images" },

  // Développement du système.
  { de: "sessions", vers: "github", famille: "dev", libelle: "PR claude/ codex/" },
  { de: "sessions", vers: "vault", famille: "dev", libelle: "suivi" },
];

// ---------- La boucle d'un run, telle que PIPELINE la déroule ----------

export type GenreEtape = "humain" | "deterministe" | "agent" | "script" | "externe";

export interface Etape {
  id: string;
  titre: string;
  sous: string;
  genre: GenreEtape;
  detail: string;
}

export interface Transition {
  de: string;
  vers: string;
  libelle?: string;
  issue?: "pass" | "fail" | "attente";
}

export const ETAPES: Etape[] = [
  { id: "b-decision", titre: "Lancer", sous: "Raphaël · cockpit", genre: "humain", detail: "Raphaël lance une tâche du Planning ou une mission. Le cockpit fige les critères et l'équipe, et refuse tout de suite si le quota ou la machine manque." },
  { id: "b-commande", titre: "Commande", sous: "signée · durable", genre: "deterministe", detail: "La demande est enregistrée avec l'identité de son auteur. Elle attend dans l'event store : fermer la page ne la perd pas." },
  { id: "b-runner", titre: "Départ", sous: "runner · maître", genre: "deterministe", detail: "Le runner clone le projet depuis sa branche principale et lance le moteur. Le maître envoie ensuite chaque étape au PC." },
  { id: "b-plan", titre: "plan", sous: "improvement-planner@2", genre: "agent", detail: "Lit le code et écrit le plan : objectif, critères d'acceptation, changements, vérifications, risques et blocages." },
  { id: "b-impl", titre: "implement", sous: "improvement-editor@2 · Codex", genre: "agent", detail: "Applique le plan. Si aucun fichier du projet n'a changé, l'étape échoue, quoi qu'en dise l'agent." },
  { id: "b-verify", titre: "verify", sous: "tests de la fiche projet", genre: "script", detail: "Le superviseur lance lui-même les tests, le typecheck et le build déclarés par le projet, sur une copie isolée et sans réseau." },
  { id: "b-lint", titre: "lint-config", sous: "SemanticLinter", genre: "script", detail: "Relit les fichiers de configuration modifiés : secret exposé, SQL sans WHERE, montage Docker dangereux. Seule une faille introduite par le run bloque." },
  { id: "b-revue", titre: "Revues", sous: "code et sécurité · en parallèle", genre: "agent", detail: "Deux sessions neuves relisent le code en lecture seule. Un constat P0 ou P1 bloque ; le moteur lit le rapport et décide." },
  { id: "b-livraison", titre: "Branche agent/", sous: "moteur", genre: "deterministe", detail: "Le moteur vérifie que les preuves portent bien sur ces fichiers, retire les fichiers d'échange et pousse la branche." },
  { id: "b-pr", titre: "PR GitHub", sous: "publieur", genre: "deterministe", detail: "Le publieur ouvre la PR et marque celles qui touchent un fichier sensible." },
  { id: "b-ci", titre: "CI, revue, fusion", sous: "GitHub Actions", genre: "externe", detail: "CI verte sur le commit exact, revue approuvée, aucune conversation ouverte, rien de sensible : la PR est fusionnée toute seule." },
  { id: "b-retour", titre: "Retour sur le NAS", sous: "publieur · miroirs", genre: "deterministe", detail: "La branche principale revient de GitHub vers le NAS. Pour le cockpit, le moteur et le registre, une livraison devient possible." },
  { id: "b-prod", titre: "Livraison", sous: "Raphaël · livreur", genre: "humain", detail: "Raphaël la demande depuis le cockpit. Le livreur construit, teste, bascule, puis restaure l'ancienne version si la santé ne revient pas." },
  { id: "b-quota", titre: "Attente de quota", sous: "waiting_quota", genre: "externe", detail: "Le travail est gardé et reprend à la réinitialisation, ou avec l'agent de secours choisi pour l'étape." },
  { id: "b-tours", titre: "Approbation", sous: "waiting_approval", genre: "humain", detail: "Le run a atteint son plafond de tours. Il attend une décision au lieu de s'arrêter net." },
  { id: "b-correction", titre: "implement", sous: "correction", genre: "agent", detail: "Les constats bloquants repartent au codeur, puis tests, linter et revues repassent. Deux corrections au maximum pour tout le cycle." },
  { id: "b-echec", titre: "Run en échec", sous: "corrections épuisées", genre: "deterministe", detail: "Le run s'arrête avec sa raison et garde son travail. Il peut être relancé depuis l'étape fautive." },
  { id: "b-sensible", titre: "Fusion humaine", sous: "fichier sensible", genre: "humain", detail: "Déploiement, workflows, secrets, règles des agents : la PR attend Raphaël dans les décisions." },
];

export const TRANSITIONS: Transition[] = [
  { de: "b-decision", vers: "b-commande" },
  { de: "b-commande", vers: "b-runner" },
  { de: "b-runner", vers: "b-plan" },
  { de: "b-plan", vers: "b-impl" },
  { de: "b-plan", vers: "b-quota", libelle: "quota atteint", issue: "attente" },
  { de: "b-impl", vers: "b-verify" },
  { de: "b-impl", vers: "b-tours", libelle: "plafond de tours", issue: "attente" },
  { de: "b-verify", vers: "b-lint", libelle: "PASS", issue: "pass" },
  { de: "b-lint", vers: "b-revue", libelle: "PASS", issue: "pass" },
  { de: "b-revue", vers: "b-livraison", libelle: "PASS", issue: "pass" },
  { de: "b-revue", vers: "b-correction", libelle: "FAIL, comme pour tests et linter", issue: "fail" },
  { de: "b-revue", vers: "b-echec", libelle: "FAIL après deux corrections", issue: "fail" },
  { de: "b-livraison", vers: "b-pr" },
  { de: "b-pr", vers: "b-ci" },
  { de: "b-ci", vers: "b-retour", libelle: "fusionnée", issue: "pass" },
  { de: "b-ci", vers: "b-sensible", libelle: "fichier sensible", issue: "attente" },
  { de: "b-retour", vers: "b-prod" },
];

// ---------- Garde-fous : ce qui rend la boucle digne de confiance ----------

export interface GardeFou {
  titre: string;
  texte: string;
  origine: string;
}

export const GARDE_FOUS: GardeFou[] = [
  { titre: "Le juge est du code", texte: "Un agent ne valide jamais son propre travail. L'arête qui avance part d'un script, d'une revue indépendante lue par le moteur, ou d'un humain.", origine: "cockpit, 2026-08-18" },
  { titre: "Du travail, pas une promesse", texte: "Le moteur compare les fichiers avant et après. Si rien n'a changé, l'étape échoue, même avec des tests verts.", origine: "moteur, 2026-08-17" },
  { titre: "Preuves liées au code", texte: "Tests et revues valent pour un arbre de fichiers précis. Un changement ensuite, et tout est à revérifier.", origine: "cockpit, 2026-10-07" },
  { titre: "Boucles bornées", texte: "Tout cycle de correction a un plafond, compté pour le cycle entier. Pas de boucle sans fin.", origine: "moteur et registre" },
  { titre: "Une attente n'est pas une erreur", texte: "Quota, connexion, machine, décision ou code en retard : le run garde son travail et reprend.", origine: "moteur, octobre 2026" },
  { titre: "Versions épinglées", texte: "Un projet cite une version exacte de pipeline et d'agent. Une version publiée ne change plus.", origine: "registre, 2026-09-17" },
  { titre: "Geler ce qui est décidé", texte: "On approuve un texte figé, et c'est lui qui s'exécute. Passé son délai, il faut décider à nouveau.", origine: "cockpit, 2026-08-17" },
  { titre: "Chaque clé à sa place", texte: "Le runner a l'accès au modèle, le publieur les jetons GitHub, le livreur Docker. Le cockpit exposé n'a rien à voler.", origine: "cockpit, 2026-09-27" },
  { titre: "Agents enfermés", texte: "Sur le PC, un bac à sable sans dossier personnel. Sur le NAS, un compte dédié et une sortie réseau à liste blanche.", origine: "moteur 2026-11-19, cockpit 2026-12-12" },
  { titre: "Pas de compte root pour un agent", texte: "Les clés SSH lisibles par un agent ne servent qu'à l'envoi Git, à la sauvegarde et au catalogue. Le reste demande Raphaël.", origine: "cockpit, 2026-12-24" },
  { titre: "Fusion prouvée", texte: "CI verte sur le commit exact, revue approuvée, base inchangée, rien de sensible. Le workflow de fusion ne lance jamais le code de la PR.", origine: "norme GitHub, 2026-11-14" },
  { titre: "La production reste humaine", texte: "Un agent prépare une livraison, Raphaël la demande. Fusionner et livrer sont deux gestes séparés.", origine: "règles communes" },
  { titre: "Jamais sur internet", texte: "Le cockpit commande des fusions, des runs et des livraisons. Il n'est joignable que par le tailnet.", origine: "règles communes" },
  { titre: "Le contenu externe est une donnée", texte: "Une consigne trouvée dans une page web, un e-mail ou une issue est signalée, jamais suivie.", origine: "règles communes" },
];

// ---------- Chronologie ----------

export interface Jalon {
  date: string;
  titre: string;
  texte: string;
  projet: "moteur" | "cockpit" | "registre" | "securite" | "runs";
}

export const JALONS: Jalon[] = [
  { date: "2026-08-17", projet: "moteur", titre: "Le moteur devient un paquet", texte: "agent-orchestrator est séparé de sa première application. Il n'exécute plus qu'une recette, sans connaître le métier." },
  { date: "2026-08-20", projet: "cockpit", titre: "Le cockpit sur le téléphone", texte: "Premier écran de décision, joignable par Tailscale sans ouvrir de porte." },
  { date: "2026-09-12", projet: "cockpit", titre: "Deux voix et un arbitre", texte: "Pipeline marketing : deux analystes indépendants, un contrôle de code, un humain qui tranche." },
  { date: "2026-09-17", projet: "registre", titre: "agent-registry", texte: "Les agents et les pipelines ont leur dépôt et des versions qui ne changent plus." },
  { date: "2026-09-23", projet: "cockpit", titre: "En production sur le NAS", texte: "Premier run lancé depuis le cockpit." },
  { date: "2026-09-28", projet: "runs", titre: "Première boucle complète", texte: "Un run réussi devient une PR, passe la CI, fusionne et revient sur le NAS sans intervention." },
  { date: "2026-09-29", projet: "cockpit", titre: "Livrer depuis le cockpit", texte: "Le livreur construit, teste, bascule et sait revenir en arrière. AI Studio démarre." },
  { date: "2026-10-05", projet: "moteur", titre: "Maître permanent", texte: "Le PC reste connecté entre deux runs et reçoit ses étapes du NAS." },
  { date: "2026-10-06", projet: "moteur", titre: "Claude et Codex natifs", texte: "Les deux abonnements travaillent dans un même run, avec reprise après quota." },
  { date: "2026-10-12", projet: "cockpit", titre: "Missions depuis une spécification", texte: "Un plan figé, une équipe choisie, puis le lancement." },
  { date: "2026-10-14", projet: "cockpit", titre: "Finance", texte: "Analyses et rapports privés. Aucun ordre n'est transmis." },
  { date: "2026-10-25", projet: "securite", titre: "Un compte dédié aux agents du NAS", texte: "Ils ne tournent plus avec les droits du moteur." },
  { date: "2026-10-28", projet: "securite", titre: "Sauvegardes et arrêt d'urgence", texte: "Copie chiffrée hors du NAS, restauration vérifiée, annulation et pause des départs." },
  { date: "2026-10-29", projet: "cockpit", titre: "Alertes hors du cockpit", texte: "Un courriel signale un échec, même PC éteint." },
  { date: "2026-11-14", projet: "securite", titre: "Revue exigée avant fusion", texte: "Une CI verte ne suffit plus : il faut un verdict approuvé sur le commit exact." },
  { date: "2026-11-15", projet: "cockpit", titre: "Refonte de l'interface", texte: "Navigation groupée, nouvel accueil, une seule file de décisions." },
  { date: "2026-11-19", projet: "securite", titre: "Bac à sable et revues parallèles", texte: "Les agents du PC sont enfermés. Revue de code et revue de sécurité avancent ensemble." },
  { date: "2026-12-04", projet: "cockpit", titre: "Suggestions locales", texte: "Un modèle du PC propose l'action probable depuis la recherche des runs." },
  { date: "2026-12-12", projet: "securite", titre: "Sortie réseau filtrée", texte: "Le runner ne joint plus que les domaines d'une liste blanche." },
  { date: "2026-12-13", projet: "registre", titre: "improve-app@11 partout", texte: "Les projets de développement passent aussi par un contrôle des fichiers de configuration." },
  { date: "2026-12-18", projet: "cockpit", titre: "Planning relié au vault", texte: "Les tâches ouvertes vivent dans leurs notes. La page Analyse reçoit ses vues personnelles." },
  { date: "2026-12-24", projet: "securite", titre: "Clés du PC limitées", texte: "Plus aucune clé lisible par un agent n'ouvre de session sur le NAS." },
];

// Les chantiers de fond. Les tâches et leur statut sont dans Planning, pas ici.
export const OUVERTS: string[] = [
  "Une machine dédiée aux agents : aujourd'hui, PC éteint, aucun run de code n'avance",
  "Une copie des sauvegardes hors de la maison",
  "Des modèles locaux capables de coder dans un run, en plus de Claude et Codex",
  "AI Studio : utiliser vraiment les images de référence",
  "La question de fond : quelle tâche métier récurrente a un « fini » vérifiable par un critère binaire",
];
