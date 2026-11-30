// Proxy do Vite em desenvolvimento para o servidor (127.0.0.1:7878).
// O servidor só aceita a Origin dele mesmo; o navegador manda a do Vite. O proxy tira a Origin só
// quando ela é a do próprio Vite: qualquer outra (um site qualquer aberto no navegador fazendo
// fetch ou new WebSocket("ws://localhost:5173/api/herdr/navegador")) é recusada aqui com 403.
import type { IncomingMessage } from "node:http";
import type { ProxyOptions } from "vite";

const LOCAIS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** A Origin é a do próprio Vite: http, host local e igual ao Host do pedido (a porta em que o Vite atende). */
export function origemDoVite(req: IncomingMessage): boolean {
  const origem = req.headers.origin;
  const host = req.headers.host;
  if (!origem || !host) return false;
  try {
    const u = new URL(origem);
    return u.protocol === "http:" && LOCAIS.has(u.hostname) && u.host === host.toLowerCase();
  } catch {
    return false;
  }
}

/** Sem Origin (curl, ferramentas locais) passa; Origin de outro lugar não. */
export const origemRecusada = (req: IncomingMessage) => req.headers.origin !== undefined && !origemDoVite(req);

const recusar: ProxyOptions["bypass"] = (req, res) => {
  if (!origemRecusada(req)) return undefined;
  if (res) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" }).end("Origem não permitida.");
  } else {
    // Upgrade de WebSocket: o Vite não passa o socket, mas ele é o req.socket.
    req.socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
  }
  return req.url ?? "/"; // string: o Vite não repassa nem mexe mais na resposta
};

const tirarOrigemDoVite: ProxyOptions["configure"] = (proxy) => {
  proxy.on("proxyReq", (proxyReq, req) => {
    if (origemDoVite(req)) proxyReq.removeHeader("origin");
  });
  proxy.on("proxyReqWs", (proxyReq, req) => {
    if (origemDoVite(req)) proxyReq.removeHeader("origin");
  });
};

export function proxyPara(alvo: string): Record<string, ProxyOptions> {
  const base = { target: alvo, changeOrigin: true, bypass: recusar, configure: tirarOrigemDoVite };
  return {
    // o WebSocket antes de "/api": o proxy do Vite usa a primeira regra que casa
    "/api/herdr/navegador": { ...base, ws: true },
    "/api": base,
  };
}
