import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";

vi.mock("../api/conexao", () => ({ conexao: { ouvir: () => () => {}, pedir: vi.fn() } }));

import { temaParaVariaveis, useTemaStore } from "./tema";

describe("tema", () => {
  beforeEach(() => setActivePinia(createPinia()));

  it("tema_vira_variaveis_css", () => {
    const v = temaParaVariaveis({
      background: "#111111",
      accent_foreground: "#222222",
      ansi12: "#333333",
      fonte: { font_family: "JetBrains Mono", font_size: 14, ui_font_family: "Geist", ui_font_size: 13 },
    });
    expect(v).toMatchObject({
      "--background": "#111111",
      "--accent-foreground": "#222222",
      "--ansi12": "#333333",
      "--font-mono": '"JetBrains Mono"',
      "--font-ui": '"Geist"',
      "--font-size-mono": "14px",
      "--font-size-ui": "13px",
    });

    useTemaStore().aplicar({ foreground: "#abcdef", fonte: {} });
    expect(document.documentElement.style.getPropertyValue("--foreground")).toBe("#abcdef");
  });
});
