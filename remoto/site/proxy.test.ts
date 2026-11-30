// @vitest-environment node
// O proxy de desenvolvimento do vite.config.ts, de verdade: um Vite numa porta livre na frente de um servidor de teste.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer as criarHttp, request, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebSocket, WebSocketServer } from "ws";
import { createServer, type ProxyOptions, type ViteDevServer } from "vite";
import config from "./vite.config";

let alvo: Server;
let vite: ViteDevServer;
let porta = 0;
let raiz = "";
const vistos: IncomingHttpHeaders[] = []; // o que chegou ao servidor de teste

beforeAll(async () => {
  const wss = new WebSocketServer({ noServer: true });
  alvo = criarHttp((req, res) => {
    vistos.push(req.headers);
    res.writeHead(200, { "Content-Type": "application/json" }).end("[]");
  });
  alvo.on("upgrade", (req, socket, head) => {
    vistos.push(req.headers);
    wss.handleUpgrade(req, socket, head, (ws) => ws.close());
  });
  await new Promise<void>((r) => alvo.listen(0, "127.0.0.1", r));
  const destino = `http://127.0.0.1:${(alvo.address() as AddressInfo).port}`;

  // O proxy do vite.config.ts, só com o alvo trocado pelo servidor de teste.
  const proxy: Record<string, ProxyOptions> = {};
  for (const [k, v] of Object.entries((config as any).server.proxy as Record<string, ProxyOptions>)) proxy[k] = { ...v, target: destino };
  vite = await createServer({
    configFile: false,
    root: (raiz = mkdtempSync(join(tmpdir(), "herdr-proxy-"))),
    logLevel: "silent",
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { port: 0, host: "127.0.0.1", proxy },
  });
  await vite.listen();
  porta = (vite.httpServer!.address() as AddressInfo).port;
});

afterAll(async () => {
  await vite?.close();
  alvo?.closeAllConnections();
  await new Promise((r) => alvo?.close(r));
  if (raiz) rmSync(raiz, { recursive: true, force: true });
});

function http(headers: Record<string, string>): Promise<number> {
  return new Promise((resolve, reject) => {
    const q = request({ host: "127.0.0.1", port: porta, path: "/api/herdr/computadores", headers }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    q.on("error", reject);
    q.end();
  });
}

function ws(headers: Record<string, string>): Promise<"aberto" | number | "erro"> {
  return new Promise((resolve) => {
    const s = new WebSocket(`ws://127.0.0.1:${porta}/api/herdr/navegador`, { headers });
    s.once("open", () => {
      s.close();
      resolve("aberto");
    });
    s.once("unexpected-response", (_q, res) => resolve(res.statusCode ?? 0));
    s.once("error", () => resolve("erro"));
  });
}

const doVite = () => `http://localhost:${porta}`;

describe("proxy de desenvolvimento", () => {
  it("origem_do_vite_passa_sem_origin", async () => {
    vistos.length = 0;
    expect(await http({ Host: `localhost:${porta}`, Origin: doVite() })).toBe(200);
    expect(await ws({ Host: `localhost:${porta}`, Origin: doVite() })).toBe("aberto");
    expect(await http({ Origin: `http://127.0.0.1:${porta}` })).toBe(200);
    expect(vistos).toHaveLength(3);
    for (const h of vistos) expect(h.origin).toBeUndefined();
  });

  it("sem_origin_passa", async () => {
    vistos.length = 0;
    expect(await http({})).toBe(200);
    expect(await ws({})).toBe("aberto");
    expect(vistos).toHaveLength(2);
  });

  it("outra_origem_e_recusada_e_nao_chega_ao_servidor", async () => {
    vistos.length = 0;
    for (const origem of ["http://evil.example", "null", `http://localhost:${porta + 1}`, `https://localhost:${porta}`]) {
      expect(await http({ Host: `localhost:${porta}`, Origin: origem })).toBe(403);
      expect(await ws({ Host: `localhost:${porta}`, Origin: origem })).toBe(403);
    }
    expect(vistos).toHaveLength(0);
  });

  it("dns_rebinding_com_host_e_origin_de_fora_e_recusado", async () => {
    vistos.length = 0;
    const fora = `evil.example:${porta}`;
    expect(await http({ Host: fora, Origin: `http://${fora}` })).toBe(403);
    expect(await ws({ Host: fora, Origin: `http://${fora}` })).not.toBe("aberto");
    expect(vistos).toHaveLength(0);
  });
});
