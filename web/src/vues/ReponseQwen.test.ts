import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LecturesQwen } from "./ReponseQwen";
import type { MessageChat } from "../types";

type Locale = NonNullable<MessageChat["local"]>;
const rendre = (plus: Partial<Locale>) => renderToStaticMarkup(createElement(LecturesQwen, { local: { modele: "qwen", lectures: [], depots: [], dureeMs: 9_000, ...plus } }));

describe("lectures de Qwen", () => {
  it("dit qu'une réponse n'a lu aucune source, même quand une lecture a échoué", () => {
    expect(rendre({})).toContain("Réponse sans source lue");
    const html = rendre({ lectures: [{ nom: "vault_read", cible: "notes/absente.md", ok: false, ms: 4 }] });
    expect(html).toContain("Réponse sans source lue");
    expect(html).toContain("(échec)");
  });
  it("compte les lectures réussies et traite leur cible comme du texte", () => {
    const html = rendre({ lectures: [{ nom: "Read", cible: "<script>x</script>", ok: true, ms: 4 }, { nom: "outil_futur", cible: "", ok: true, ms: 4 }] });
    expect(html).toContain("2 lectures");
    expect(html).toContain("Fichier de code");
    expect(html).toContain("outil_futur");
    expect(html).not.toContain("<script>");
  });
});
