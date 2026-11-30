import { defineStore } from "pinia";

type Fonte = Record<string, string | number | boolean>;
export type Tema = Record<string, string | Fonte | undefined>;

const aspas = (nome: unknown) => `"${String(nome).replace(/"/g, "")}"`;

/** Cada cor do `theme()` do herdr-app vira `--<nome com - no lugar de _>`; a fonte vira --font-*. */
export function temaParaVariaveis(tema: Tema): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const [chave, valor] of Object.entries(tema)) {
    if (chave === "fonte" || typeof valor !== "string") continue;
    vars[`--${chave.replace(/_/g, "-")}`] = valor;
  }
  const f = (tema.fonte ?? {}) as Fonte;
  if (f.font_family) vars["--font-mono"] = aspas(f.font_family);
  if (f.ui_font_family) vars["--font-ui"] = aspas(f.ui_font_family);
  if (f.font_size) vars["--font-size-mono"] = `${f.font_size}px`;
  if (f.ui_font_size) vars["--font-size-ui"] = `${f.ui_font_size}px`;
  if (f.font_weight) vars["--font-weight"] = String(f.font_weight);
  if (f.font_weight_bold) vars["--font-weight-bold"] = String(f.font_weight_bold);
  return vars;
}

/** O tema vem no `estado` do computador aberto; quem aplica é o store do computador, para o aberto valer. */
export const useTemaStore = defineStore("tema", () => {
  let aplicadas: string[] = [];

  /** Remove as variáveis aplicadas; voltam os padrões de tokens.css. */
  function limpar() {
    const raiz = document.documentElement;
    for (const nome of aplicadas) raiz.style.removeProperty(nome);
    aplicadas = [];
  }

  function aplicar(tema: Tema) {
    limpar();
    const raiz = document.documentElement;
    for (const [nome, valor] of Object.entries(temaParaVariaveis(tema))) {
      raiz.style.setProperty(nome, valor);
      aplicadas.push(nome);
    }
  }

  return { aplicar, limpar };
});
