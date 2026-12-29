// Données de démonstration de la page d'analyse : réalistes, déterministes, marquées
// `source = 'seed'`. Elles servent à juger la page tant que l'historique réel est mince ;
// la page ne les montre que si on le demande, et un bouton les retire.
const JOUR = 86_400_000;

function generateur(graine) {
  let s = graine >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MODELES = [
  { provider: "anthropic", model: "claude-sonnet-5", local: false, tokS: 70, ttft: 1400, poids: 5 },
  { provider: "anthropic", model: "claude-opus-5", local: false, tokS: 45, ttft: 2100, poids: 2 },
  { provider: "openai", model: "gpt-5.6-terra:medium", local: false, tokS: 60, ttft: 1700, poids: 3 },
  { provider: "ollama", model: "gemma4:12b", local: true, tokS: 38, ttft: 420, vram: 9800, poids: 3 },
  { provider: "ollama", model: "qwen2.5-coder:14b", local: true, tokS: 29, ttft: 610, vram: 10900, poids: 2 },
];
const PIPELINES = [
  { nom: "improve-app", projet: "agent-orchestrator", roles: ["improvement-planner@2", "improvement-editor@2"], gates: ["verify:test", "lint-config", "semantic-linter", "review", "review-security"] },
  { nom: "marketing", projet: "business-pipelines", roles: ["redacteur@1", "relecteur@1"], gates: ["review", "brand-check"] },
  { nom: "finance-report", projet: "finance", roles: ["analyste@1"], gates: ["verify:test", "preuves"] },
];
const TAUX_PASSAGE = { "verify:test": 0.82, "lint-config": 0.95, "semantic-linter": 0.74, review: 0.8, "review-security": 0.9, "brand-check": 0.88, preuves: 0.93 };

function generer({ jours = 30, maintenant = Date.now(), graine = 22 } = {}) {
  const r = generateur(graine);
  const choisir = (liste) => liste[Math.floor(r() * liste.length)];
  const pondere = (liste) => {
    const total = liste.reduce((a, x) => a + x.poids, 0);
    let t = r() * total;
    return liste.find((x) => (t -= x.poids) < 0) || liste[0];
  };
  const executions = [];
  const gates = [];
  const quotas = [];
  let n = 0;
  for (let j = jours; j >= 0; j--) {
    const runs = 2 + Math.floor(r() * 5);
    for (let k = 0; k < runs; k++) {
      const p = choisir(PIPELINES);
      const runId = `seed-run-${j}-${k}`;
      let t = maintenant - j * JOUR + Math.floor(r() * JOUR * 0.9) - JOUR;
      if (t > maintenant) t = maintenant - Math.floor(r() * 3_600_000);
      for (const role of p.roles) {
        const m = pondere(MODELES);
        const tokensOut = 800 + Math.floor(r() * 9000);
        const tokS = m.tokS * (0.7 + r() * 0.6);
        const duree = (tokensOut / tokS) * 1000 + m.ttft;
        const tirage = r();
        const status = tirage < 0.05 ? "quota" : tirage < 0.1 ? "tool_error" : tirage < 0.12 ? "timeout" : "success";
        t += duree;
        executions.push({
          event_uid: `seed:exec:${n++}`, source: "seed", timestamp: new Date(t).toISOString(), run_id: runId, pipeline_name: p.nom,
          project_id: p.projet, machine_id: m.local ? "pc" : choisir(["pc", "nas"]), step_type: "agent", agent_role: role,
          provider: m.provider, model_name: m.model, is_local: m.local ? 1 : 0,
          tokens_in: 20_000 + Math.floor(r() * 200_000), tokens_out: tokensOut, tokens_cache_read: m.local ? 0 : Math.floor(r() * 150_000),
          cout_equivalent_usd: null, ttft_ms: m.ttft * (0.6 + r() * 1.2), duration_ms: duree, tokens_per_sec: tokS,
          vram_mb: m.vram ? m.vram + Math.floor(r() * 600) : null, attempt: r() < 0.15 ? 2 : 1, loop_index: 0, status,
          error_category: status === "quota" ? "rate_limited" : status === "timeout" ? "timeout" : status === "tool_error" ? choisir(["outil introuvable", "format de sortie", "workspace sale"]) : null,
        });
      }
      for (const g of p.gates) {
        let essai = 0;
        let ok = false;
        while (!ok && essai < 3) {
          ok = r() < (TAUX_PASSAGE[g] || 0.85);
          t += 5_000 + r() * 60_000;
          gates.push({
            event_uid: `seed:gate:${n++}`, source: "seed", timestamp: new Date(t).toISOString(), run_id: runId, pipeline_name: p.nom, project_id: p.projet,
            tool_or_gate_name: g, gate_kind: g.startsWith("review") ? "review" : g.includes(":") ? "commande" : "script",
            passed: ok ? 1 : 0, retry_count: essai, duration_ms: 3_000 + r() * 90_000, details: ok ? "PASS" : "FAIL",
          });
          essai++;
        }
      }
    }
    for (let h = 0; h < 24; h += 2) {
      const ts = maintenant - j * JOUR - (24 - h) * 3_600_000;
      if (ts > maintenant) continue;
      const cinq = Math.min(100, ((h % 5) / 5) * 70 + r() * 25);
      quotas.push({ event_uid: `seed:quota:${n++}`, source: "seed", timestamp: new Date(ts).toISOString(), runtime: "claude", fenetre: "cinq_heures", utilisation: Math.round(cinq * 10) / 10 });
      quotas.push({ event_uid: `seed:quota:${n++}`, source: "seed", timestamp: new Date(ts).toISOString(), runtime: "claude", fenetre: "sept_jours", utilisation: Math.round((((jours - j) % 7) / 7) * 90 + r() * 8) });
    }
  }
  return { executions, gates, quotas };
}

module.exports = { generer };
