import { randomBytes } from "node:crypto";
import http from "node:http";
import https from "node:https";
import { gravarConfig, lerConfig } from "./config.ts";
import { definirEnviador, responder } from "./despacho.ts";

const ESPERA_INICIAL = 1000;
const ESPERA_MAXIMA = 30000;

export type OpcoesPonte = {
  arquivoConfig?: string;
  sinal?: AbortSignal;
  esperar?: (ms: number) => Promise<void>;
  log?: (linha: string) => void;
};

// O WebSocket nativo não expõe o status de um upgrade recusado; para distinguir
// 401 (token revogado) de rede fora do ar, repete o upgrade à mão e lê o status.
function sondarStatus(url: string, token: string): Promise<number | null> {
  return new Promise((ok) => {
    const alvo = new URL(url);
    const cliente = alvo.protocol === "wss:" ? https : http;
    const req = cliente.request(
      {
        hostname: alvo.hostname,
        port: alvo.port,
        path: alvo.pathname,
        timeout: 5000,
        headers: {
          Connection: "Upgrade",
          Upgrade: "websocket",
          "Sec-WebSocket-Version": "13",
          "Sec-WebSocket-Key": randomBytes(16).toString("base64"),
          Authorization: `Bearer ${token}`,
        },
      },
      (res) => {
        res.resume();
        ok(res.statusCode ?? null);
      },
    );
    req.on("upgrade", (_res, socket) => {
      socket.destroy();
      ok(101);
    });
    req.on("timeout", () => req.destroy());
    req.on("error", () => ok(null));
    req.end();
  });
}

const dormir = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));

// Mantém a ponte conectada. Devolve o código de saída do processo.
export async function executarPonte(opcoes: OpcoesPonte = {}): Promise<number> {
  const log = opcoes.log ?? ((l: string) => console.log(`${new Date().toISOString()} ${l}`));
  const esperar = opcoes.esperar ?? dormir;
  const sinal = opcoes.sinal;
  const config = lerConfig(opcoes.arquivoConfig);
  const url = config.servidor.replace(/^http/, "ws").replace(/\/+$/, "") + "/api/herdr/ponte";
  let espera = ESPERA_INICIAL;

  while (!sinal?.aborted) {
    let abriu = false;
    log(`Conectando em ${url}`);
    await new Promise<void>((fim) => {
      const ws = new WebSocket(url, { headers: { Authorization: `Bearer ${config.token}` } } as any);
      const encerrar = () => {
        sinal?.removeEventListener("abort", abortar);
        fim();
      };
      const abortar = () => ws.close();
      sinal?.addEventListener("abort", abortar);
      ws.onopen = () => {
        abriu = true;
        espera = ESPERA_INICIAL;
        definirEnviador((msg) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify(msg)));
        log("Ponte conectada ao servidor.");
      };
      ws.onmessage = async (e) => {
        let msg: any;
        try {
          msg = JSON.parse(String(e.data));
        } catch {
          return;
        }
        if (msg?.tipo !== "pedido") return;
        const resposta = await responder(msg);
        let texto: string;
        try {
          texto = JSON.stringify(resposta);
        } catch {
          texto = JSON.stringify({ tipo: "resposta", id: msg.id, ok: false, erro: "resposta não serializável" });
        }
        try {
          if (ws.readyState === WebSocket.OPEN) ws.send(texto);
        } catch (err) {
          log(`Falha ao enviar resposta: ${err instanceof Error ? err.message : String(err)}`);
        }
      };
      ws.onerror = () => {}; // o fim da conexão vem no close
      ws.onclose = () => {
        definirEnviador(null);
        encerrar();
      };
    });
    if (sinal?.aborted) break;
    if (abriu) {
      log("Conexão com o servidor caiu.");
    } else if ((await sondarStatus(url, config.token)) === 401) {
      gravarConfig({ ...lerConfig(opcoes.arquivoConfig), erro: "pareamento revogado" }, opcoes.arquivoConfig);
      log("Pareamento revogado: a ponte parou de tentar.");
      return 1;
    }
    log(`Nova tentativa em ${espera / 1000}s.`);
    await esperar(espera);
    espera = Math.min(espera * 2, ESPERA_MAXIMA);
  }
  return 0;
}
