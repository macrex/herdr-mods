// As cores e a fonte do xterm a partir do `theme()` do PC, com os padrões de tokens.css na falta.
import type { ITheme } from "@xterm/xterm";
import type { Tema } from "../stores/tema";

const ANSI = [
  "black", "red", "green", "yellow", "blue", "magenta", "cyan", "white",
  "brightBlack", "brightRed", "brightGreen", "brightYellow", "brightBlue", "brightMagenta", "brightCyan", "brightWhite",
] as const;

/** `padrao` lê a variável CSS (`background`, `terminal-foreground`...) quando o tema não traz a cor. */
export function temaParaXterm(tema: Tema | null | undefined, padrao: (variavel: string) => string): ITheme {
  const cor = (...chaves: string[]) => {
    for (const c of chaves) {
      const v = tema?.[c];
      if (typeof v === "string" && v) return v;
    }
    for (const c of chaves) {
      const v = padrao(c.replace(/_/g, "-")).trim();
      if (v) return v;
    }
    return undefined;
  };
  const t: ITheme = {
    background: cor("background"),
    foreground: cor("terminal_foreground", "foreground"),
    cursor: cor("cursor", "terminal_foreground", "foreground"),
    cursorAccent: cor("background"),
    selectionBackground: cor("selection"),
  };
  ANSI.forEach((nome, i) => (t[nome] = cor(`ansi${i}`)));
  return t;
}

export function fonteParaXterm(tema: Tema | null | undefined, padrao: (variavel: string) => string) {
  const f = (tema?.fonte ?? {}) as Record<string, unknown>;
  const familia = typeof f.font_family === "string" && f.font_family ? `"${f.font_family.replace(/"/g, "")}", monospace` : "";
  const tamanho = Number(f.font_size);
  return {
    fontFamily: familia || padrao("font-mono").trim() || "monospace",
    fontSize: tamanho > 0 ? tamanho : 14,
  };
}
