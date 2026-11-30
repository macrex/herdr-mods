// Terminais ao vivo: um fluxo por terminal aberto na página, cada um na sua
// conexão framed com o herdr-core (terminal.attach sem observe, para poder digitar).
import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";
import { ConexaoCore, QUADRO } from "./core.ts";
import { aoDesconectar, avisar, registrar } from "./despacho.ts";

// Linhas de histórico na primeira pintura (só a tela principal tem histórico).
const HISTORICO = 1000;

// Eventos: "saida" (bytes: Uint8Array), "tamanho" (cols, rows), "fim".
export class Fluxo extends EventEmitter {
  id = randomUUID();
  cols: number;
  rows: number;
  private con: ConexaoCore;
  private canal: number;
  private encerrado = false;

  constructor(con: ConexaoCore, canal: number, cols: number, rows: number) {
    super();
    this.con = con;
    this.canal = canal;
    this.cols = cols;
    this.rows = rows;
  }

  // Liga os canais do attach e dos eventos. Os quadros que chegaram antes ficam
  // guardados na conexão e são entregues agora.
  ligar(canalEventos: number) {
    if (this.encerrado) return;
    if (this.con.fechada) return this.terminar();
    this.con.on("fechada", () => this.terminar());
    this.con.ouvir(this.canal, (tipo, dados) => {
      if (tipo === QUADRO.DADOS) this.emit("saida", new Uint8Array(dados));
      else if (tipo === QUADRO.FECHAR) this.terminar();
    });
    let linhas = "";
    this.con.ouvir(canalEventos, (tipo, dados) => {
      if (tipo !== QUADRO.DADOS) return;
      linhas += dados.toString("utf8");
      let fim: number;
      while ((fim = linhas.indexOf("\n")) >= 0) {
        const linha = linhas.slice(0, fim);
        linhas = linhas.slice(fim + 1);
        try {
          const ev = JSON.parse(linha).params;
          if (ev?.type === "size") this.acompanharTamanho(ev.data.cols, ev.data.rows);
        } catch {}
      }
    });
  }

  // O tamanho é do PC: quando ele muda, este fluxo passa a usar o mesmo tamanho,
  // senão a próxima tecla vinda da página devolveria o terminal ao tamanho antigo.
  private acompanharTamanho(cols: number, rows: number) {
    if (this.encerrado || (cols === this.cols && rows === this.rows)) return;
    this.cols = cols;
    this.rows = rows;
    const tamanho = Buffer.alloc(4);
    tamanho.writeUInt16LE(cols, 0);
    tamanho.writeUInt16LE(rows, 2);
    this.con.quadro(this.canal, QUADRO.TAMANHO, tamanho);
    this.emit("tamanho", cols, rows);
  }

  digitar(bytes: Uint8Array) {
    if (!this.encerrado) this.con.quadro(this.canal, QUADRO.DADOS, bytes);
  }

  // Fechado pela página: solta o terminal sem avisar "fim".
  fechar() {
    if (this.encerrado) return;
    this.encerrado = true;
    this.con.quadro(this.canal, QUADRO.FECHAR);
    this.con.fechar();
  }

  // O terminal (ou o core) acabou com o fluxo.
  private terminar() {
    if (this.encerrado) return;
    this.encerrado = true;
    this.con.fechar();
    this.emit("fim");
  }
}

export async function abrirFluxo(terminal: string, caminho?: string): Promise<Fluxo> {
  const con = await ConexaoCore.abrir(caminho);
  try {
    // Assina os eventos antes de ler o tamanho, para não perder uma mudança no meio.
    const eventos = await con.chamar("events.subscribe", { terminal });
    const t = await con.chamar("terminal.get", { terminal });
    const params: Record<string, unknown> = { terminal, cols: t.cols, rows: t.rows, history: HISTORICO };
    if (process.env.HC_TERMINAL_ID) params.caller = process.env.HC_TERMINAL_ID;
    const anexo = await con.chamar("terminal.attach", params);
    const fluxo = new Fluxo(con, anexo.channel, t.cols, t.rows);
    // Liga só depois de quem pediu receber o fluxo e pôr os ouvintes.
    setImmediate(() => fluxo.ligar(eventos.channel));
    return fluxo;
  } catch (e) {
    con.fechar();
    throw e;
  }
}

const fluxos = new Map<string, Fluxo>();
// A liberação (hash) que abriu cada fluxo: quando ela vence, os fluxos dela fecham.
const donos = new Map<string, string>();

// Caiu a conexão com o servidor: a página reabre os fluxos quando voltar. Os que
// ficassem abertos seguiriam anexados ao terminal e participando do tamanho dele.
aoDesconectar(() => {
  for (const f of fluxos.values()) f.fechar();
  fluxos.clear();
  donos.clear();
});

function fluxoDe(id: unknown): Fluxo {
  const f = fluxos.get(String(id));
  if (!f) throw new Error(`Fluxo desconhecido: ${id}`);
  return f;
}

// `abrir` só é trocado nos testes. `aoVencer` é o da guarda da contrasenha.
export function registrarMetodosTerminal(
  abrir: (terminal: string) => Promise<Fluxo> = abrirFluxo,
  aoVencer?: (fn: (liberacao: string) => void) => void,
): void {
  aoVencer?.((liberacao) => {
    for (const [id, dono] of [...donos]) {
      if (dono !== liberacao) continue;
      fluxos.get(id)?.fechar();
      fluxos.delete(id);
      donos.delete(id);
    }
  });
  registrar("terminal.abrir", async ({ terminal }, { liberacao }) => {
    if (typeof terminal !== "string" || !terminal) throw new Error("terminal.abrir precisa de terminal");
    const f = await abrir(terminal);
    fluxos.set(f.id, f);
    donos.set(f.id, liberacao);
    f.on("saida", (b: Uint8Array) => avisar("terminal.saida", { fluxo: f.id, dados: Buffer.from(b).toString("base64") }));
    f.on("tamanho", (cols: number, rows: number) => avisar("terminal.tamanho", { fluxo: f.id, cols, rows }));
    f.on("fim", () => {
      fluxos.delete(f.id);
      donos.delete(f.id);
      avisar("terminal.fim", { fluxo: f.id });
    });
    return { fluxo: f.id, cols: f.cols, rows: f.rows };
  });
  registrar("terminal.digitar", async ({ fluxo, dados }) => {
    fluxoDe(fluxo).digitar(Buffer.from(String(dados ?? ""), "base64"));
    return {};
  });
  registrar("terminal.fechar", async ({ fluxo }) => {
    fluxos.get(String(fluxo))?.fechar();
    fluxos.delete(String(fluxo));
    donos.delete(String(fluxo));
    return {};
  });
}

