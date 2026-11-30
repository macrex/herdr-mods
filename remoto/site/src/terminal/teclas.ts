// Teclas especiais da fileira de toque, nos mesmos bytes que o xterm mandaria pelo teclado.

export type Tecla = "esc" | "tab" | "shiftTab" | "cima" | "baixo" | "esquerda" | "direita" | "ctrlC" | "enter";

export const FILEIRA: ReadonlyArray<{ tecla: Tecla; rotulo: string; titulo: string }> = [
  { tecla: "esc", rotulo: "Esc", titulo: "Esc" },
  { tecla: "tab", rotulo: "Tab", titulo: "Tab" },
  { tecla: "shiftTab", rotulo: "⇧Tab", titulo: "Shift+Tab" },
  { tecla: "cima", rotulo: "↑", titulo: "Seta para cima" },
  { tecla: "baixo", rotulo: "↓", titulo: "Seta para baixo" },
  { tecla: "esquerda", rotulo: "←", titulo: "Seta para a esquerda" },
  { tecla: "direita", rotulo: "→", titulo: "Seta para a direita" },
  { tecla: "ctrlC", rotulo: "Ctrl+C", titulo: "Ctrl+C" },
  { tecla: "enter", rotulo: "Enter", titulo: "Enter" },
];

const ESC = "\x1b";
const SETAS: Partial<Record<Tecla, string>> = { cima: "A", baixo: "B", direita: "C", esquerda: "D" };
const FIXAS: Partial<Record<Tecla, string>> = { esc: ESC, tab: "\t", shiftTab: `${ESC}[Z`, ctrlC: "\x03", enter: "\r" };

/** Os bytes da tecla; com o modo de cursor de aplicação (DECCKM) ligado, as setas viram ESC O x. */
export function bytesDaTecla(tecla: Tecla, cursorDeAplicacao = false): Uint8Array {
  const seta = SETAS[tecla];
  const texto = seta ? `${ESC}${cursorDeAplicacao ? "O" : "["}${seta}` : FIXAS[tecla]!;
  return Uint8Array.from(texto, (c) => c.charCodeAt(0));
}
