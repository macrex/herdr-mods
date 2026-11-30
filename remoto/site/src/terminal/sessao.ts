// Um terminal do PC aberto na página: o fluxo da ponte (terminal.abrir/digitar/fechar e os avisos
// terminal.saida/tamanho/fim), reaberto com fluxo novo quando a conexão ou a ponte voltam.
import type { Aviso } from "../../../protocolo";
import { base64ParaBytes, bytesParaBase64, textoParaBytes } from "./bytes";

export type ConexaoTerminal = {
  pedir(computador: string, metodo: string, params?: unknown): Promise<unknown>;
  ouvir(evento: "terminal.saida" | "terminal.tamanho" | "terminal.fim" | "ponte.online", fn: (a: Aviso) => void): () => void;
  aoConectar(fn: () => void): () => void;
  aoDesconectar(fn: () => void): () => void;
};

export type EventosSessao = {
  /** Fluxo novo (também ao reabrir): o xterm deve limpar e usar este tamanho, que é o do PC. */
  aberto(cols: number, rows: number): void;
  saida(bytes: Uint8Array): void;
  tamanho(cols: number, rows: number): void;
  fim(): void;
  erro(mensagem: string): void;
};

type DadosFluxo = { fluxo?: unknown; dados?: unknown; cols?: unknown; rows?: unknown };

// Avisos guardados enquanto terminal.abrir não responde (a primeira pintura pode chegar antes).
const LIMITE_GUARDADOS = 4096;

const dimensao = (n: unknown): n is number => Number.isInteger(n) && (n as number) > 0;
const fluxoDo = (a: Aviso) => String((a.dados as DadosFluxo | undefined)?.fluxo ?? "");

export function abrirSessao(con: ConexaoTerminal, computador: string, terminal: string, ev: EventosSessao) {
  let fluxo: string | null = null; // aceita digitação
  let pendurado: string | null = null; // pode ainda existir na ponte: fechar ao reabrir ou sair
  let geracao = 0;
  let guardados: Aviso[] | null = null;
  let encerrado = false;
  let descartada = false;

  function aplicar(a: Aviso) {
    const d = (a.dados ?? {}) as DadosFluxo;
    if (a.evento === "terminal.saida") {
      let bytes: Uint8Array;
      try {
        bytes = base64ParaBytes(String(d.dados ?? ""));
      } catch {
        return;
      }
      ev.saida(bytes);
    } else if (a.evento === "terminal.tamanho") {
      if (dimensao(d.cols) && dimensao(d.rows)) ev.tamanho(d.cols, d.rows);
    } else if (a.evento === "terminal.fim") {
      fluxo = pendurado = null;
      encerrado = true;
      ev.fim();
    }
  }

  function receber(a: Aviso) {
    if (a.computador !== computador) return;
    const id = fluxoDo(a);
    if (fluxo !== null && id === fluxo) aplicar(a);
    else if (guardados && guardados.length < LIMITE_GUARDADOS) guardados.push(a);
  }

  const soltar = (id: string) => void con.pedir(computador, "terminal.fechar", { fluxo: id }).catch(() => {});

  async function abrir() {
    if (descartada) return;
    const minha = ++geracao;
    if (pendurado) soltar(pendurado);
    fluxo = pendurado = null;
    guardados = [];
    let r: { fluxo?: unknown; cols?: unknown; rows?: unknown } | null;
    try {
      r = (await con.pedir(computador, "terminal.abrir", { terminal })) as typeof r;
    } catch (e) {
      if (minha !== geracao) return;
      guardados = null;
      ev.erro((e as Error).message);
      return;
    }
    if (minha !== geracao) {
      if (typeof r?.fluxo === "string") soltar(r.fluxo);
      return;
    }
    const novos = guardados ?? [];
    guardados = null;
    if (typeof r?.fluxo !== "string" || !dimensao(r.cols) || !dimensao(r.rows)) {
      ev.erro("Resposta inválida da ponte para terminal.abrir.");
      return;
    }
    const id = r.fluxo;
    fluxo = pendurado = id;
    encerrado = false;
    ev.aberto(r.cols, r.rows);
    for (const a of novos) if (fluxoDo(a) === id && !descartada && minha === geracao) aplicar(a);
  }

  // O fluxo morre com a conexão do servidor (a ponte fecha todos) e volta com fluxo novo.
  const reabrir = () => {
    if (!encerrado) void abrir();
  };
  const desinscrever = [
    con.ouvir("terminal.saida", receber),
    con.ouvir("terminal.tamanho", receber),
    con.ouvir("terminal.fim", receber),
    con.ouvir("ponte.online", (a) => a.computador === computador && reabrir()),
    con.aoConectar(reabrir),
    con.aoDesconectar(() => (fluxo = null)),
  ];

  void abrir();

  return {
    /** Cada chamada é um pedido próprio: juntar Esc com a tecla seguinte vira Alt+tecla no PC. */
    digitar(dados: string | Uint8Array) {
      if (fluxo === null) return;
      const bytes = typeof dados === "string" ? textoParaBytes(dados) : dados;
      if (!bytes.length) return;
      void con.pedir(computador, "terminal.digitar", { fluxo, dados: bytesParaBase64(bytes) }).catch(() => {});
    },
    /** Sai: solta o fluxo na ponte e para de ouvir. */
    fechar() {
      if (descartada) return;
      descartada = true;
      geracao++;
      desinscrever.forEach((f) => f());
      if (pendurado) soltar(pendurado);
      fluxo = pendurado = null;
      guardados = null;
    },
  };
}

export type Sessao = ReturnType<typeof abrirSessao>;
