// Cliente WebSocket de /api/herdr/navegador: pedidos casados pelo id, avisos por evento e reconexão automática.
// Com `token` (o painel do www), a primeira mensagem é o "autenticar" e nada sai antes do "autenticado".
// Cada computador liberado pela contrasenha tem a sua liberação, guardada só aqui, em memória.
import type { Aviso, EventoAviso, Pedido, Resposta } from "../../../protocolo";

export type SocketLike = {
  readyState: number;
  send(texto: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  onclose: ((e?: { code?: number }) => void) | null;
};

type Pendente = { computador: string; ok(v: unknown): void; falha(e: Error): void; timer?: ReturnType<typeof setTimeout> };
type Ouvinte = (aviso: Aviso) => void;

const ABERTO = 1;
const ESPERA_MAX = 30_000;

export function criarConexao(opcoes: {
  url: string;
  criarSocket?: (url: string) => SocketLike;
  /** Espera antes de reconectar, em ms, dado o número da tentativa (0, 1, ...). */
  espera?: (tentativa: number) => number;
  /** Tempo máximo à espera da resposta de um pedido, em ms (padrão 15 s). */
  tempoLimite?: number;
  /** Access token do login único; sem ele a conexão não se autentica (servidor local). */
  token?: () => Promise<string | null> | string | null;
}) {
  const tempoLimite = opcoes.tempoLimite ?? 15_000;
  const criar = opcoes.criarSocket ?? ((u) => new WebSocket(u) as unknown as SocketLike);
  const espera = opcoes.espera ?? ((n) => Math.min(500 * 2 ** n, ESPERA_MAX));
  const pendentes = new Map<string, Pendente>();
  const ouvintes = new Map<string, Set<Ouvinte>>();
  const aoConectar = new Set<() => void>();
  const aoDesconectar = new Set<() => void>();
  const aoBloqueado = new Set<(computador: string) => void>();
  const aoRecusado = new Set<() => void>();
  const liberacoes = new Map<string, string>();
  let autenticado = false;
  let socket: SocketLike | null = null;
  let tentativa = 0;
  let proximoId = 0;
  let encerrada = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const rejeitar = (filtro: (p: Pendente) => boolean, motivo: string) => {
    for (const [id, p] of pendentes) {
      if (!filtro(p)) continue;
      pendentes.delete(id);
      clearTimeout(p.timer);
      p.falha(new Error(motivo));
    }
  };

  function emitir(aviso: Aviso) {
    for (const f of [...(ouvintes.get(aviso.evento) ?? []), ...(ouvintes.get("*") ?? [])]) {
      try {
        f(aviso);
      } catch (e) {
        console.error("Ouvinte de aviso falhou:", e);
      }
    }
  }

  function abrir() {
    const s = criar(opcoes.url);
    socket = s;
    const pronta = () => {
      autenticado = true;
      tentativa = 0;
      aoConectar.forEach((f) => f());
    };
    autenticado = false;
    s.onopen = () => {
      if (!opcoes.token) return pronta();
      void Promise.resolve(opcoes.token()).then((token) => {
        if (socket === s && s.readyState === ABERTO) s.send(JSON.stringify({ tipo: "autenticar", token: token ?? "" }));
      });
    };
    s.onmessage = (e) => {
      let msg: Resposta | Aviso | { tipo: "autenticado" };
      try {
        msg = JSON.parse(String(e.data));
      } catch {
        return;
      }
      if (!msg || typeof msg !== "object") return;
      if (msg.tipo === "autenticado") {
        if (!autenticado) pronta();
      } else if (msg.tipo === "resposta") {
        const p = pendentes.get(msg.id);
        if (!p) return;
        pendentes.delete(msg.id);
        clearTimeout(p.timer);
        if (msg.ok) p.ok(msg.resultado);
        else {
          // A liberação venceu (30 min sem uso), foi encerrada ou a contrasenha mudou no PC.
          if (msg.erro === "bloqueado" && liberacoes.delete(p.computador)) aoBloqueado.forEach((f) => f(p.computador));
          p.falha(new Error(msg.erro ?? "Erro desconhecido."));
        }
      } else if (msg.tipo === "aviso") {
        if (msg.evento === "ponte.offline") {
          rejeitar((p) => p.computador === msg.computador, "Computador fora do ar (ponte offline).");
        }
        emitir(msg);
      }
    };
    s.onclose = (e) => {
      if (socket !== s) return;
      socket = null;
      autenticado = false;
      if (e?.code === 4401) aoRecusado.forEach((f) => f());
      rejeitar(() => true, "Sem conexão com o servidor.");
      aoDesconectar.forEach((f) => f());
      if (!encerrada) timer = setTimeout(abrir, espera(tentativa++));
    };
  }

  abrir();

  return {
    pedir(computador: string, metodo: string, params?: unknown): Promise<unknown> {
      return new Promise((ok, falha) => {
        if (!socket || socket.readyState !== ABERTO || !autenticado) return falha(new Error("Sem conexão com o servidor."));
        const id = String(++proximoId);
        const pendente: Pendente = { computador, ok, falha };
        pendente.timer = setTimeout(() => {
          pendentes.delete(id);
          falha(new Error(`Tempo esgotado esperando ${metodo} do computador.`));
        }, tempoLimite);
        pendentes.set(id, pendente);
        const pedido: Pedido = { tipo: "pedido", id, computador, metodo, params };
        const liberacao = liberacoes.get(computador);
        if (liberacao) pedido.liberacao = liberacao;
        socket.send(JSON.stringify(pedido));
      });
    },
    /** Assina avisos de um evento (ou "*" para todos); devolve a função que cancela. */
    ouvir(evento: EventoAviso | "*", fn: Ouvinte): () => void {
      if (!ouvintes.has(evento)) ouvintes.set(evento, new Set());
      ouvintes.get(evento)!.add(fn);
      return () => ouvintes.get(evento)?.delete(fn);
    },
    /** Avisa cada vez que o WebSocket (re)abre. */
    aoConectar(fn: () => void): () => void {
      aoConectar.add(fn);
      return () => aoConectar.delete(fn);
    },
    /** Avisa cada vez que o WebSocket cai. */
    aoDesconectar(fn: () => void): () => void {
      aoDesconectar.add(fn);
      return () => aoDesconectar.delete(fn);
    },
    conectado: () => socket?.readyState === ABERTO && autenticado,
    liberar(computador: string, liberacao: string) {
      liberacoes.set(computador, liberacao);
    },
    esquecer(computador: string) {
      liberacoes.delete(computador);
    },
    temLiberacao: (computador: string) => liberacoes.has(computador),
    /** Avisa quando a ponte recusou um pedido com "bloqueado" (a liberação já foi esquecida). */
    aoBloqueado(fn: (computador: string) => void): () => void {
      aoBloqueado.add(fn);
      return () => aoBloqueado.delete(fn);
    },
    /** Avisa quando o servidor recusou o token (fechamento 4401): é preciso entrar de novo. */
    aoRecusado(fn: () => void): () => void {
      aoRecusado.add(fn);
      return () => aoRecusado.delete(fn);
    },
    fechar() {
      encerrada = true;
      clearTimeout(timer);
      socket?.close();
    },
  };
}

export type Conexao = ReturnType<typeof criarConexao>;

let unica: Conexao | null = null;

/** A conexão da página, criada na primeira vez que alguém a usa. */
export const conexao: Conexao = new Proxy({} as Conexao, {
  get(_, chave) {
    if (!unica) {
      const protocolo = location.protocol === "https:" ? "wss:" : "ws:";
      unica = criarConexao({ url: `${protocolo}//${location.host}/api/herdr/navegador` });
    }
    return (unica as any)[chave];
  },
});
