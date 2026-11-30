import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocket, WebSocketServer } from "ws";
import type { Autenticar, Aviso, Pedido, Resposta } from "../protocolo.ts";
import type { Pareamento } from "./pareamento.ts";

type Pendente = { navegador: WebSocket; idOriginal: string; computador: string; metodo: string };

// Cabe com folga um quadro de saída de terminal em base64.
export const MAX_PAYLOAD_WS = 16 * 1024 * 1024;

export function criarRele(opcoes: {
  servidor: Server;
  pareamento: Pareamento;
  permitido: (req: IncomingMessage) => boolean;
}) {
  const { servidor, pareamento, permitido } = opcoes;
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD_WS });
  const pontes = new Map<string, WebSocket>();
  const appAberto = new Map<string, boolean>();
  const navegadores = new Set<WebSocket>();
  const pendentes = new Map<string, Pendente>(); // id interno -> quem pediu
  // Fluxos abertos por cada navegador ("<computador> <fluxo>"): fechados na ponte quando ele sai (F5, aba fechada).
  const fluxos = new Map<string, { navegador: WebSocket; computador: string; fluxo: string }>();
  const semDono = new Map<string, string>(); // id interno de pedido do próprio servidor -> computador
  let contador = 0;
  const chaveFluxo = (computador: string, fluxo: string) => `${computador} ${fluxo}`;

  const enviar = (s: WebSocket, msg: unknown) => {
    if (s.readyState === WebSocket.OPEN) s.send(JSON.stringify(msg));
  };
  const paraNavegadores = (aviso: Aviso) => navegadores.forEach((n) => enviar(n, aviso));
  const lerJson = (dados: unknown): any => {
    try {
      return JSON.parse(String(dados));
    } catch {
      return null;
    }
  };

  function negar(socket: Duplex, status: string) {
    socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    socket.destroy();
  }

  /** Pede à ponte que feche um fluxo cujo navegador já saiu; a resposta é descartada. */
  function fecharNaPonte(computador: string, fluxo: string) {
    const ponte = pontes.get(computador);
    if (!ponte) return;
    const interno = String(++contador);
    semDono.set(interno, computador);
    enviar(ponte, { tipo: "pedido", id: interno, computador, metodo: "terminal.fechar", params: { fluxo } });
  }

  /** Esquece os fluxos e pedidos do servidor ligados a uma ponte que caiu ou foi trocada. */
  function esquecerPonte(id: string) {
    for (const [k, f] of fluxos) if (f.computador === id) fluxos.delete(k);
    for (const [interno, c] of semDono) if (c === id) semDono.delete(interno);
  }

  function conectarPonte(ws: WebSocket, id: string) {
    pontes.get(id)?.close(4000, "substituída"); // o close dela não deve derrubar a nova
    esquecerPonte(id); // os fluxos da ponte velha morreram com ela
    pontes.set(id, ws);
    appAberto.set(id, false);
    pareamento.marcarVisto(id);
    paraNavegadores({ tipo: "aviso", computador: id, evento: "ponte.online" });

    ws.on("message", (bruto) => {
      const msg = lerJson(bruto);
      if (!msg) return;
      if (msg.tipo === "resposta") {
        if (semDono.get(msg.id) === id) {
          semDono.delete(msg.id);
          return;
        }
        const p = pendentes.get(msg.id);
        if (!p || p.computador !== id) return;
        pendentes.delete(msg.id);
        const fluxo = msg.ok && p.metodo === "terminal.abrir" ? msg.resultado?.fluxo : undefined;
        if (typeof fluxo === "string") {
          if (!navegadores.has(p.navegador)) return fecharNaPonte(id, fluxo); // quem pediu já saiu
          fluxos.set(chaveFluxo(id, fluxo), { navegador: p.navegador, computador: id, fluxo });
        }
        const resposta: Resposta = { ...msg, id: p.idOriginal };
        enviar(p.navegador, resposta);
      } else if (msg.tipo === "aviso") {
        if (msg.evento === "estado.mudou") appAberto.set(id, msg.dados?.herdrApp === "aberto");
        const aviso = { tipo: "aviso" as const, computador: id, evento: msg.evento, dados: msg.dados };
        // Saída, tamanho e fim de terminal só para o navegador que abriu o fluxo: outro navegador do
        // mesmo usuário pode estar sem liberação.
        if (typeof msg.evento === "string" && msg.evento.startsWith("terminal.")) {
          const chave = chaveFluxo(id, String(msg.dados?.fluxo));
          const dono = fluxos.get(chave)?.navegador;
          if (msg.evento === "terminal.fim") fluxos.delete(chave);
          if (dono) enviar(dono, aviso);
          return;
        }
        paraNavegadores(aviso);
      }
    });

    ws.on("close", () => {
      if (pontes.get(id) !== ws) return; // já foi substituída
      pontes.delete(id);
      appAberto.delete(id);
      esquecerPonte(id);
      for (const [interno, p] of pendentes) {
        if (p.computador !== id) continue;
        pendentes.delete(interno);
        enviar(p.navegador, { tipo: "resposta", id: p.idOriginal, ok: false, erro: "A ponte do computador caiu." });
      }
      if (pareamento.existe(id)) pareamento.marcarVisto(id);
      paraNavegadores({ tipo: "aviso", computador: id, evento: "ponte.offline" });
    });
  }

  function conectarNavegador(ws: WebSocket) {
    navegadores.add(ws);
    ws.on("message", (bruto) => {
      const msg = lerJson(bruto) as Pedido | Autenticar | null;
      // Local só escuta em 127.0.0.1: o autenticar é aceito sem conferir (o Spring confere o JWT).
      if (msg?.tipo === "autenticar") return enviar(ws, { tipo: "autenticado" });
      if (!msg || msg.tipo !== "pedido" || typeof msg.id !== "string") return;
      const ponte = pontes.get(msg.computador);
      if (!ponte || ponte.readyState !== WebSocket.OPEN) {
        enviar(ws, { tipo: "resposta", id: msg.id, ok: false, erro: "Computador sem ponte conectada." });
        return;
      }
      const interno = String(++contador);
      pendentes.set(interno, { navegador: ws, idOriginal: msg.id, computador: msg.computador, metodo: msg.metodo });
      const params = msg.params as { fluxo?: unknown } | undefined;
      if (msg.metodo === "terminal.fechar" && typeof params?.fluxo === "string")
        fluxos.delete(chaveFluxo(msg.computador, params.fluxo));
      enviar(ponte, { ...msg, id: interno });
    });
    ws.on("close", () => {
      navegadores.delete(ws);
      // terminal.abrir pendente fica: a resposta dele chega depois e o fluxo é fechado na ponte.
      for (const [interno, p] of pendentes)
        if (p.navegador === ws && p.metodo !== "terminal.abrir") pendentes.delete(interno);
      for (const [k, f] of fluxos) {
        if (f.navegador !== ws) continue;
        fluxos.delete(k);
        fecharNaPonte(f.computador, f.fluxo);
      }
    });
  }

  servidor.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const caminho = new URL(req.url ?? "/", "http://localhost").pathname;
    if (!permitido(req)) return negar(socket, "403 Forbidden");
    if (caminho === "/api/herdr/navegador") {
      wss.handleUpgrade(req, socket, head, (ws) => conectarNavegador(ws));
    } else if (caminho === "/api/herdr/ponte") {
      const auth = req.headers.authorization ?? "";
      const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
      const id = token ? pareamento.computadorDoToken(token) : null;
      if (!id) return negar(socket, "401 Unauthorized");
      wss.handleUpgrade(req, socket, head, (ws) => conectarPonte(ws, id));
    } else {
      negar(socket, "404 Not Found");
    }
  });

  return {
    estaOnline: (id: string) => pontes.has(id),
    appAberto: (id: string) => appAberto.get(id) === true,
    derrubar(id: string) {
      pontes.get(id)?.close(4001, "revogado");
    },
    fechar() {
      wss.clients.forEach((c) => c.terminate());
      wss.close();
    },
  };
}
