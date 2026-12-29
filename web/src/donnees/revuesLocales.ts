export interface EtatRevueLocale {
  active: boolean;
  available: boolean;
  model: string;
  model_origin: "base" | "qlora";
  reason: string | null;
}
export interface RevueLocale {
  id: number;
  statut: "a_faire" | "en_cours" | "fait" | "echec" | "expire";
  perime: boolean;
  charge: {
    depot: string;
    pr: number;
    base_sha: string;
    head_sha: string;
    model: string;
    model_origin: "base" | "qlora";
  };
  erreur: string | null;
  resultat: null | {
    review: {
      verdict: "APPROVE" | "REQUEST_CHANGES";
      risk_level: "low" | "medium" | "high" | "critical";
      summary: string;
      findings: Array<{
        file: string;
        line: number;
        category: string;
        explanation: string;
        suggested_patch: string;
      }>;
    };
  };
}
