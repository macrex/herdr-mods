// Só para os testes: o xterm de verdade precisa de canvas e medidas que o jsdom não tem.
type Ouvinte<T> = (v: T) => void;
const evento = <T>(lista: Ouvinte<T>[]) => (fn: Ouvinte<T>) => {
  lista.push(fn);
  return { dispose: () => lista.splice(lista.indexOf(fn), 1) };
};

type Id = { prefix?: string; intermediates?: string; final: string };
type Manipulador = { id: Id; fn: (dados: any) => boolean | Promise<boolean> };

// Como o xterm de verdade, responde às consultas do programa pelo onData, a menos que um
// manipulador registrado em `parser` devolva true (os registrados por último vêm primeiro).
const CSI = /\x1b\[([<-?]?)([\d;:]*)([ -/]*)([@-~])/g;
const OSC = /\x1b\](\d+);([^\x07\x1b]*)(?:\x07|\x1b\\)/g;
const DCS = /\x1bP([<-?]?)([\d;]*)([ -/]*)([@-~])([^\x1b]*)\x1b\\/g;
function respostaPadrao(tipo: "csi" | "osc" | "dcs", m: RegExpMatchArray): string | null {
  if (tipo === "osc") return m[2].split(";").includes("?") ? `\x1b]${m[1]};rgb:0000/0000/0000\x1b\\` : null;
  if (tipo === "dcs") return m[3] === "$" && m[4] === "q" ? "\x1bP1$r0m\x1b\\" : null;
  const [, prefixo, params, inter, final] = m;
  if (final === "c" && prefixo === "") return "\x1b[?1;2c";
  if (final === "c" && prefixo === ">") return "\x1b[>0;276;0c";
  if (final === "n" && params === "6") return `\x1b[${prefixo}1;1R`;
  if (final === "p" && inter === "$") return `\x1b[${prefixo}${params};0$y`;
  return null;
}

export const RIS = "\x1bc";

export class TerminalFalso {
  static instancias: TerminalFalso[] = [];
  cols: number;
  rows: number;
  options: Record<string, unknown>;
  modes = { applicationCursorKeysMode: false };
  /** Tudo o que foi escrito, na ordem; o RIS (reset) entra como a string `RIS`. */
  escritos: Array<string | Uint8Array> = [];
  descartado = false;
  element?: HTMLElement;
  private foco = false;
  private dados: Ouvinte<string>[] = [];
  private binarios: Ouvinte<string>[] = [];
  private redims: Ouvinte<{ cols: number; rows: number }>[] = [];
  private csi: Manipulador[] = [];
  private osc: Manipulador[] = [];
  private dcs: Manipulador[] = [];
  private texto = new TextDecoder();
  onData = evento(this.dados);
  onBinary = evento(this.binarios);
  onResize = evento(this.redims);
  parser = {
    registerCsiHandler: (id: Id, fn: Manipulador["fn"]) => this.registrar(this.csi, { id, fn }),
    registerDcsHandler: (id: Id, fn: Manipulador["fn"]) => this.registrar(this.dcs, { id, fn }),
    registerOscHandler: (ident: number, fn: Manipulador["fn"]) => this.registrar(this.osc, { id: { final: String(ident) }, fn }),
  };

  constructor(opcoes: Record<string, unknown> = {}) {
    this.options = { ...opcoes };
    this.cols = Number(opcoes.cols ?? 80);
    this.rows = Number(opcoes.rows ?? 24);
    TerminalFalso.instancias.push(this);
  }
  private registrar(lista: Manipulador[], m: Manipulador) {
    lista.unshift(m);
    return { dispose: () => lista.splice(lista.indexOf(m), 1) };
  }
  private calado(lista: Manipulador[], id: Id, dados: unknown) {
    const igual = (a?: string, b?: string) => (a ?? "") === (b ?? "");
    return lista.some((m) => igual(m.id.prefix, id.prefix) && igual(m.id.intermediates, id.intermediates) && m.id.final === id.final && m.fn(dados) === true);
  }
  open(el: HTMLElement) {
    this.element = el;
  }
  write(d: string | Uint8Array) {
    this.escritos.push(d);
    const s = typeof d === "string" ? d : this.texto.decode(d, { stream: true });
    const responder = (r: string | null) => r && this.dados.forEach((f) => f(r));
    for (const m of s.matchAll(CSI)) {
      const params = m[2] ? m[2].split(";").map(Number) : [];
      if (this.calado(this.csi, { prefix: m[1], intermediates: m[3], final: m[4] }, params)) continue;
      if (m[1] === "?" && m[4] === "h" && params.includes(1004)) this.foco = true;
      responder(respostaPadrao("csi", m));
    }
    for (const m of s.matchAll(OSC)) if (!this.calado(this.osc, { final: m[1] }, m[2])) responder(respostaPadrao("osc", m));
    for (const m of s.matchAll(DCS)) if (!this.calado(this.dcs, { prefix: m[1], intermediates: m[3], final: m[4] }, m[5])) responder(respostaPadrao("dcs", m));
  }
  resize(cols: number, rows: number) {
    this.cols = cols;
    this.rows = rows;
    this.redims.forEach((f) => f({ cols, rows }));
  }
  focus() {}
  dispose() {
    this.descartado = true;
  }
  /** Simula o usuário digitando: um evento onData. */
  digitar(d: string) {
    this.dados.forEach((f) => f(d));
  }
  /** Simula a aba do navegador ganhando ou perdendo o foco (relatório só com ?1004h ligado). */
  mudarFoco(ganhou: boolean) {
    if (this.foco) this.dados.forEach((f) => f(ganhou ? "\x1b[I" : "\x1b[O"));
  }
}
