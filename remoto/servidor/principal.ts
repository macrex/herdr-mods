import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { IncomingMessage, ServerResponse } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { Computador } from "../protocolo.ts";
import { criarPareamento } from "./pareamento.ts";
import { criarRele } from "./rele.ts";

const TIPOS: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".map": "application/json",
};

const PAGINA_SEM_SITE =
  '<!doctype html><meta charset="utf-8"><title>Herdr remoto</title>' +
  "<p>O site ainda não foi construído. Rode o build da página em <code>remoto/site</code>.</p>";

function json(res: ServerResponse, status: number, corpo: unknown) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(corpo));
}

const MAX_CORPO = 64 * 1024;

class CorpoGrande extends Error {}

async function lerCorpo(req: IncomingMessage): Promise<any> {
  const partes: Buffer[] = [];
  let total = 0;
  for await (const p of req) {
    total += (p as Buffer).length;
    if (total > MAX_CORPO) throw new CorpoGrande();
    partes.push(p as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(partes).toString() || "{}");
  } catch {
    return {};
  }
}

function servirSite(pastaSite: string, caminho: string, res: ServerResponse) {
  const raiz = resolve(pastaSite);
  const indice = join(raiz, "index.html");
  if (!existsSync(indice)) {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    return res.end(PAGINA_SEM_SITE);
  }
  let arquivo = resolve(raiz, "." + normalize("/" + decodeURIComponent(caminho)));
  const dentro = arquivo === raiz || arquivo.startsWith(raiz + sep);
  if (dentro && existsSync(arquivo) && statSync(arquivo).isDirectory()) arquivo = join(arquivo, "index.html");
  if (!dentro || !existsSync(arquivo) || !statSync(arquivo).isFile()) {
    if (extname(caminho)) {
      res.writeHead(404);
      return res.end();
    }
    arquivo = indice; // rota da página (SPA)
  }
  res.writeHead(200, { "content-type": TIPOS[extname(arquivo)] ?? "application/octet-stream" });
  res.end(readFileSync(arquivo));
}

export async function criarServidor(opcoes: {
  porta: number;
  arquivoDados: string;
  pastaSite: string;
  agora?: () => number;
}): Promise<{ porta: number; fechar(): Promise<void> }> {
  const agora = opcoes.agora ?? Date.now;
  const pareamento = criarPareamento({ arquivoDados: opcoes.arquivoDados, agora });
  const servidor = createServer();
  const portaAtual = () => (servidor.address() as AddressInfo).port;
  // Host e Origin só podem ser o próprio servidor local (bloqueia outras páginas e DNS rebinding).
  const permitido = (req: IncomingMessage) => {
    const porta = portaAtual();
    if (!["127.0.0.1", "localhost"].some((h) => req.headers.host === `${h}:${porta}`)) return false;
    const origem = req.headers.origin;
    return origem === undefined || ["127.0.0.1", "localhost"].some((h) => origem === `http://${h}:${porta}`);
  };
  const rele = criarRele({ servidor, pareamento, permitido });

  servidor.on("request", async (req, res) => {
    try {
      if (!permitido(req)) return json(res, 403, { erro: "Origem não permitida." });
      const { pathname } = new URL(req.url ?? "/", "http://localhost");
      const metodo = req.method ?? "GET";

      if (metodo === "POST" && pathname === "/api/herdr/codigos") return json(res, 200, pareamento.criarCodigo());

      if (metodo === "POST" && pathname === "/api/herdr/parear") {
        if (pareamento.bloqueado()) return json(res, 429, { erro: "Muitas tentativas. Aguarde um minuto." });
        const corpo = await lerCorpo(req);
        const resultado =
          typeof corpo.codigo === "string" ? pareamento.parear(corpo.codigo, String(corpo.nome ?? "")) : null;
        if (!resultado) return json(res, 400, { erro: "Código inválido, expirado ou já usado." });
        return json(res, 200, resultado);
      }

      if (metodo === "GET" && pathname === "/api/herdr/computadores") {
        const lista: Computador[] = pareamento.listar().map((c) => ({
          ...c,
          online: rele.estaOnline(c.id),
          appAberto: rele.appAberto(c.id),
        }));
        return json(res, 200, lista);
      }

      const apagar = pathname.match(/^\/api\/herdr\/computadores\/([^/]+)$/);
      if (metodo === "DELETE" && apagar) {
        const id = decodeURIComponent(apagar[1]);
        if (!pareamento.remover(id)) return json(res, 404, { erro: "Computador não encontrado." });
        rele.derrubar(id);
        return json(res, 200, { ok: true });
      }

      if (pathname.startsWith("/api/")) return json(res, 404, { erro: "Rota não encontrada." });
      if (metodo !== "GET") {
        res.writeHead(405);
        return res.end();
      }
      servirSite(opcoes.pastaSite, pathname, res);
    } catch (e) {
      if (e instanceof CorpoGrande) {
        res.setHeader("connection", "close");
        return json(res, 413, { erro: "Corpo grande demais." });
      }
      json(res, 500, { erro: String(e) });
    }
  });

  await new Promise<void>((ok, falha) => {
    servidor.once("error", falha);
    servidor.listen(opcoes.porta, "127.0.0.1", () => ok());
  });
  const endereco = servidor.address();
  const porta = typeof endereco === "object" && endereco ? endereco.port : opcoes.porta;

  return {
    porta,
    fechar: () =>
      new Promise<void>((ok) => {
        rele.fechar();
        servidor.close(() => ok());
        servidor.closeAllConnections();
      }),
  };
}

if (import.meta.main) {
  const aqui = dirname(fileURLToPath(import.meta.url));
  const { porta } = await criarServidor({
    porta: 7878,
    arquivoDados: join(aqui, "dados.json"),
    pastaSite: process.env.HERDR_REMOTO_SITE || join(tmpdir(), "herdr-remoto-site"),
  });
  console.log(`Herdr remoto em http://127.0.0.1:${porta}`);
}
