// Funções comuns do painel direito (caminhos, pesquisa e formatação), as mesmas regras do mod `conversas`.

/** Junta pasta e nome com a barra da máquina de destino: `\` se a pasta é de Windows, `/` nas demais. */
export function juntar(pasta: string, nome: string): string {
  const windows = /^[A-Za-z]:/.test(pasta) || pasta.includes("\\");
  const sep = windows ? "\\" : "/";
  return pasta.replace(/[\\/]+$/, "") + sep + nome;
}

/** Último trecho de um caminho. */
export const nomeDe = (p: string) => p.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || p;

/** Pesquisa sem caixa nem acento: "acao" acha "Ação". */
export const plano = (s: string | null | undefined) => (s ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Bytes em KB, MB ou GB, com vírgula: "531 MB", "7,2 MB". */
export function tamanho(b: number): string {
  const [n, u] = b >= 1e9 ? [b / 1e9, "GB"] : b >= 1e6 ? [b / 1e6, "MB"] : [b / 1e3, "KB"];
  return `${(n >= 100 ? Math.round(n) : Math.round(n * 10) / 10).toString().replace(".", ",")} ${u}`;
}

/** Hora de hoje ("14:05") ou dia e mês ("28/11"), a partir de segundos Unix. */
export function quando(seg: number): string {
  const d = new Date(seg * 1000);
  if (Number.isNaN(d.getTime())) return "";
  if (d.toDateString() === new Date().toDateString()) {
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export const quandoIso = (iso: string) => {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? "" : quando(ms / 1000);
};

/** Nome da máquina na tela: null é este computador; as demais ficam com a inicial maiúscula ("fedora" vira "Fedora"). */
export const nomeDaMaquina = (m: string | null) => (m ? m[0].toUpperCase() + m.slice(1) : "Este computador");

/** Os painéis do lado direito, na ordem dos botões da barra de abas do herdr-app. */
export type Painel = "files" | "changes" | "conversas";
export const BOTOES_PAINEL: Array<{ id: Painel; rotulo: string }> = [
  { id: "files", rotulo: "Files" },
  { id: "changes", rotulo: "Changes" },
  { id: "conversas", rotulo: "Conversas" },
];
