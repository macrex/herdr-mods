import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { request as httpRequest } from "node:http";
import { WebSocket } from "ws";
import { criarServidor } from "./principal.ts";

async function iniciar(extra: { agora?: () => number } = {}) {
  const pasta = mkdtempSync(join(tmpdir(), "herdr-remoto-"));
  const arquivoDados = join(pasta, "dados.json");
  const servidor = await criarServidor({
    porta: 0,
    arquivoDados,
    pastaSite: join(pasta, "site-inexistente"),
    ...extra,
  });
  const base = `127.0.0.1:${servidor.porta}`;
  return { servidor, arquivoDados, base, http: `http://${base}`, ws: `ws://${base}` };
}

async function post(url: string, corpo: unknown) {
  const r = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(corpo),
  });
  return { status: r.status, corpo: (await r.json().catch(() => null)) as any };
}

async function parear(http: string, nome = "PC") {
  const { corpo: c } = await post(`${http}/api/herdr/codigos`, {});
  const r = await post(`${http}/api/herdr/parear`, { codigo: c.codigo, nome });
  return r.corpo as { computadorId: string; token: string };
}

function abrir(url: string, headers?: Record<string, string>): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const s = new WebSocket(url, { headers });
    s.once("open", () => resolve(s));
    s.once("error", reject);
    s.once("unexpected-response", (_q, res) =>
      reject(Object.assign(new Error("resposta inesperada"), { status: res.statusCode })),
    );
  });
}

function proxima(s: WebSocket, filtro: (m: any) => boolean = () => true): Promise<any> {
  return new Promise((resolve) => {
    const f = (d: Buffer) => {
      const m = JSON.parse(d.toString());
      if (filtro(m)) {
        s.off("message", f);
        resolve(m);
      }
    };
    s.on("message", f);
  });
}

test("codigo_expira_em_10min", async () => {
  let agora = 1_000_000;
  const t = await iniciar({ agora: () => agora });
  try {
    const { corpo: c } = await post(`${t.http}/api/herdr/codigos`, {});
    assert.match(c.codigo, /^\d{6}$/);
    assert.equal(c.expiraEm, 1_000_000 + 10 * 60 * 1000);
    agora += 10 * 60 * 1000 + 1;
    const r = await post(`${t.http}/api/herdr/parear`, { codigo: c.codigo, nome: "PC" });
    assert.equal(r.status, 400);
    // dentro do prazo funciona
    agora = 2_000_000;
    const { corpo: c2 } = await post(`${t.http}/api/herdr/codigos`, {});
    agora += 9 * 60 * 1000;
    const ok = await post(`${t.http}/api/herdr/parear`, { codigo: c2.codigo, nome: "PC" });
    assert.equal(ok.status, 200);
  } finally {
    await t.servidor.fechar();
  }
});

test("codigo_vale_uma_vez", async () => {
  const t = await iniciar();
  try {
    const { corpo: c } = await post(`${t.http}/api/herdr/codigos`, {});
    const a = await post(`${t.http}/api/herdr/parear`, { codigo: c.codigo, nome: "PC" });
    assert.equal(a.status, 200);
    const b = await post(`${t.http}/api/herdr/parear`, { codigo: c.codigo, nome: "PC" });
    assert.equal(b.status, 400);
  } finally {
    await t.servidor.fechar();
  }
});

test("token_guardado_so_como_hash", async () => {
  const t = await iniciar();
  try {
    const { token, computadorId } = await parear(t.http);
    assert.match(token, /^[0-9a-f]{64}$/);
    const texto = readFileSync(t.arquivoDados, "utf8");
    assert.ok(!texto.includes(token));
    assert.ok(texto.includes(computadorId));
  } finally {
    await t.servidor.fechar();
  }
});

test("ponte_com_token_errado_recebe_401", async () => {
  const t = await iniciar();
  try {
    await assert.rejects(abrir(`${t.ws}/api/herdr/ponte`, { Authorization: "Bearer errado" }), (e: any) => e.status === 401);
    await assert.rejects(abrir(`${t.ws}/api/herdr/ponte`), (e: any) => e.status === 401);
  } finally {
    await t.servidor.fechar();
  }
});

test("pedido_do_navegador_chega_na_ponte_e_resposta_volta_pelo_id", async () => {
  const t = await iniciar();
  const abertos: WebSocket[] = [];
  try {
    const { token, computadorId } = await parear(t.http);
    const nav1 = await abrir(`${t.ws}/api/herdr/navegador`);
    const nav2 = await abrir(`${t.ws}/api/herdr/navegador`);
    abertos.push(nav1, nav2);
    const online = proxima(nav1, (m) => m.evento === "ponte.online");
    const ponte = await abrir(`${t.ws}/api/herdr/ponte`, { Authorization: `Bearer ${token}` });
    abertos.push(ponte);
    assert.equal((await online).computador, computadorId);

    // a ponte responde cada pedido ecoando o método
    ponte.on("message", (d) => {
      const m = JSON.parse(d.toString());
      if (m.tipo === "pedido")
        ponte.send(JSON.stringify({ tipo: "resposta", id: m.id, ok: true, resultado: { eco: m.metodo } }));
    });

    // ids iguais em navegadores diferentes não colidem
    const r1 = proxima(nav1, (m) => m.tipo === "resposta");
    const r2 = proxima(nav2, (m) => m.tipo === "resposta");
    nav1.send(JSON.stringify({ tipo: "pedido", id: "1", computador: computadorId, metodo: "estado", params: {} }));
    nav2.send(JSON.stringify({ tipo: "pedido", id: "1", computador: computadorId, metodo: "aba.nova", params: {} }));
    const [a, b] = await Promise.all([r1, r2]);
    assert.deepEqual(a, { tipo: "resposta", id: "1", ok: true, resultado: { eco: "estado" } });
    assert.deepEqual(b, { tipo: "resposta", id: "1", ok: true, resultado: { eco: "aba.nova" } });

    // aviso da ponte vai a todos os navegadores, carimbado
    // estado_mudou_atualiza_app_aberto
    const av1 = proxima(nav1, (m) => m.tipo === "aviso" && m.evento === "estado.mudou");
    const av2 = proxima(nav2, (m) => m.tipo === "aviso" && m.evento === "estado.mudou");
    ponte.send(JSON.stringify({ tipo: "aviso", evento: "estado.mudou", dados: { herdrApp: "aberto" } }));
    const [x, y] = await Promise.all([av1, av2]);
    assert.equal(x.computador, computadorId);
    assert.deepEqual(y.dados, { herdrApp: "aberto" });

    const lista = (await (await fetch(`${t.http}/api/herdr/computadores`)).json()) as any[];
    assert.equal(lista[0].online, true);
    assert.equal(lista[0].appAberto, true);
    assert.equal(typeof lista[0].vistoEm, "number");

    // computador sem ponte: resposta ok:false na hora
    const sem = proxima(nav1, (m) => m.tipo === "resposta" && m.id === "9");
    nav1.send(JSON.stringify({ tipo: "pedido", id: "9", computador: "nao-existe", metodo: "estado", params: {} }));
    const rs = await sem;
    assert.equal(rs.ok, false);
    assert.equal(typeof rs.erro, "string");
  } finally {
    abertos.forEach((s) => s.close());
    await t.servidor.fechar();
  }
});

test("computador_revogado_derruba_a_ponte", async () => {
  const t = await iniciar();
  try {
    const { token, computadorId } = await parear(t.http);
    const ponte = await abrir(`${t.ws}/api/herdr/ponte`, { Authorization: `Bearer ${token}` });
    const fechou = new Promise<void>((r) => ponte.once("close", () => r()));
    const r = await fetch(`${t.http}/api/herdr/computadores/${computadorId}`, { method: "DELETE" });
    assert.equal(r.status, 200);
    await fechou;
    const lista = (await (await fetch(`${t.http}/api/herdr/computadores`)).json()) as any[];
    assert.equal(lista.length, 0);
    await assert.rejects(abrir(`${t.ws}/api/herdr/ponte`, { Authorization: `Bearer ${token}` }), (e: any) => e.status === 401);
  } finally {
    await t.servidor.fechar();
  }
});

test("navegador_recebe_ponte_offline_quando_ela_cai", async () => {
  const t = await iniciar();
  try {
    const { token, computadorId } = await parear(t.http);
    const nav = await abrir(`${t.ws}/api/herdr/navegador`);
    const ponte = await abrir(`${t.ws}/api/herdr/ponte`, { Authorization: `Bearer ${token}` });
    const off = proxima(nav, (m) => m.evento === "ponte.offline");
    ponte.close();
    assert.equal((await off).computador, computadorId);
    nav.close();
  } finally {
    await t.servidor.fechar();
  }
});

test("raiz_sem_site_construido_responde_pagina_simples", async () => {
  const t = await iniciar();
  try {
    const r = await fetch(`${t.http}/`);
    assert.equal(r.status, 200);
    assert.match(await r.text(), /não foi construído/);
  } finally {
    await t.servidor.fechar();
  }
});

function requisicao(
  porta: number,
  opcoes: { metodo?: string; caminho: string; headers?: Record<string, string>; corpo?: string },
): Promise<{ status: number; texto: string }> {
  return new Promise((resolve, reject) => {
    const q = httpRequest(
      { host: "127.0.0.1", port: porta, path: opcoes.caminho, method: opcoes.metodo ?? "GET", headers: opcoes.headers },
      (res) => {
        const partes: Buffer[] = [];
        res.on("data", (p) => partes.push(p));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, texto: Buffer.concat(partes).toString() }));
      },
    );
    q.on("error", reject);
    q.end(opcoes.corpo);
  });
}

test("navegador_de_outra_origem_e_recusado", async () => {
  const t = await iniciar();
  try {
    await assert.rejects(
      abrir(`${t.ws}/api/herdr/navegador`, { Origin: "http://site-malicioso.example" }),
      (e: any) => e.status === 403,
    );
    const ok = await abrir(`${t.ws}/api/herdr/navegador`, { Origin: `http://localhost:${t.servidor.porta}` });
    ok.close();
  } finally {
    await t.servidor.fechar();
  }
});

test("api_de_outra_origem_e_recusada", async () => {
  const t = await iniciar();
  try {
    const r = await requisicao(t.servidor.porta, {
      metodo: "POST",
      caminho: "/api/herdr/codigos",
      headers: { Origin: "http://site-malicioso.example", "content-type": "text/plain" },
      corpo: "{}",
    });
    assert.equal(r.status, 403);
    const ok = await requisicao(t.servidor.porta, {
      metodo: "POST",
      caminho: "/api/herdr/codigos",
      headers: { Origin: `http://127.0.0.1:${t.servidor.porta}` },
      corpo: "{}",
    });
    assert.equal(ok.status, 200);
  } finally {
    await t.servidor.fechar();
  }
});

test("host_estranho_e_recusado", async () => {
  const t = await iniciar();
  try {
    const r = await requisicao(t.servidor.porta, { caminho: "/api/herdr/computadores", headers: { Host: "rebind.example" } });
    assert.equal(r.status, 403);
    await assert.rejects(abrir(`${t.ws}/api/herdr/navegador`, { Host: "rebind.example" }), (e: any) => e.status === 403);
  } finally {
    await t.servidor.fechar();
  }
});

test("corpo_acima_do_limite_recebe_413", async () => {
  const t = await iniciar();
  try {
    const r = await requisicao(t.servidor.porta, {
      metodo: "POST",
      caminho: "/api/herdr/parear",
      headers: { "content-type": "application/json" },
      corpo: JSON.stringify({ codigo: "000000", nome: "x".repeat(70 * 1024) }),
    });
    assert.equal(r.status, 413);
  } finally {
    await t.servidor.fechar();
  }
});

test("parear_bloqueia_apos_5_codigos_errados", async () => {
  let agora = 1_000_000;
  const t = await iniciar({ agora: () => agora });
  try {
    const { corpo: c } = await post(`${t.http}/api/herdr/codigos`, {});
    const errado = c.codigo === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) {
      assert.equal((await post(`${t.http}/api/herdr/parear`, { codigo: errado, nome: "PC" })).status, 400);
    }
    // bloqueado: nem o código certo passa
    assert.equal((await post(`${t.http}/api/herdr/parear`, { codigo: c.codigo, nome: "PC" })).status, 429);
    agora += 61_000;
    const { corpo: c2 } = await post(`${t.http}/api/herdr/codigos`, {});
    assert.equal((await post(`${t.http}/api/herdr/parear`, { codigo: c2.codigo, nome: "PC" })).status, 200);
  } finally {
    await t.servidor.fechar();
  }
});

// Ponte de teste: anota cada pedido e responde terminal.abrir com o fluxo pedido (ou segura a resposta).
async function ponteDeTeste(t: { ws: string; http: string }) {
  const { token, computadorId } = await parear(t.http);
  const ponte = await abrir(`${t.ws}/api/herdr/ponte`, { Authorization: `Bearer ${token}` });
  const pedidos: any[] = [];
  const esperando: Array<(m: any) => void> = [];
  ponte.on("message", (d) => {
    const m = JSON.parse(d.toString());
    if (m.tipo !== "pedido") return;
    pedidos.push(m);
    esperando.splice(0).forEach((f) => f(m));
  });
  const proximoPedido = (filtro: (m: any) => boolean) =>
    new Promise<any>((resolve) => {
      const achado = pedidos.find(filtro);
      if (achado) return resolve(achado);
      const f = (m: any) => (filtro(m) ? resolve(m) : esperando.push(f));
      esperando.push(f);
    });
  const responder = (m: any, resultado: unknown) =>
    ponte.send(JSON.stringify({ tipo: "resposta", id: m.id, ok: true, resultado }));
  return { ponte, computadorId, pedidos, proximoPedido, responder };
}

const fecharDoFluxo = (fluxo: string) => (m: any) => m.metodo === "terminal.fechar" && m.params?.fluxo === fluxo;

test("navegador_que_sai_fecha_os_fluxos_dele_na_ponte", async () => {
  const t = await iniciar();
  const abertos: WebSocket[] = [];
  try {
    const p = await ponteDeTeste(t);
    abertos.push(p.ponte);
    const nav = await abrir(`${t.ws}/api/herdr/navegador`);
    const resp = proxima(nav, (m) => m.tipo === "resposta" && m.id === "1");
    nav.send(JSON.stringify({ tipo: "pedido", id: "1", computador: p.computadorId, metodo: "terminal.abrir", params: { terminal: "x" } }));
    p.responder(await p.proximoPedido((m) => m.metodo === "terminal.abrir"), { fluxo: "f1", cols: 80, rows: 24 });
    assert.equal((await resp).resultado.fluxo, "f1");

    nav.close(); // F5 ou aba fechada: o Terminal.vue não chega a pedir terminal.fechar
    const fechar = await p.proximoPedido(fecharDoFluxo("f1"));
    assert.equal(fechar.computador, p.computadorId);
    p.responder(fechar, null); // resposta de um id interno sem dono: descartada sem erro
  } finally {
    abertos.forEach((s) => s.close());
    await t.servidor.fechar();
  }
});

test("resposta_de_terminal_abrir_depois_que_o_navegador_saiu_fecha_o_fluxo", async () => {
  const t = await iniciar();
  const abertos: WebSocket[] = [];
  try {
    const p = await ponteDeTeste(t);
    abertos.push(p.ponte);
    const nav = await abrir(`${t.ws}/api/herdr/navegador`);
    nav.send(JSON.stringify({ tipo: "pedido", id: "1", computador: p.computadorId, metodo: "terminal.abrir", params: { terminal: "x" } }));
    const pedido = await p.proximoPedido((m) => m.metodo === "terminal.abrir");
    const saiu = new Promise((r) => nav.once("close", r));
    nav.close();
    await saiu;
    await new Promise((r) => setTimeout(r, 50)); // o servidor processa o close
    p.responder(pedido, { fluxo: "f2", cols: 80, rows: 24 });
    await p.proximoPedido(fecharDoFluxo("f2"));
  } finally {
    abertos.forEach((s) => s.close());
    await t.servidor.fechar();
  }
});

test("fluxo_fechado_ou_encerrado_nao_e_fechado_de_novo", async () => {
  const t = await iniciar();
  const abertos: WebSocket[] = [];
  try {
    const p = await ponteDeTeste(t);
    abertos.push(p.ponte);
    const nav = await abrir(`${t.ws}/api/herdr/navegador`);
    for (const [id, fluxo] of [["1", "f1"], ["2", "f2"]]) {
      const resp = proxima(nav, (m) => m.tipo === "resposta" && m.id === id);
      nav.send(JSON.stringify({ tipo: "pedido", id, computador: p.computadorId, metodo: "terminal.abrir", params: { terminal: fluxo } }));
      p.responder(await p.proximoPedido((m) => m.metodo === "terminal.abrir" && m.params.terminal === fluxo), { fluxo, cols: 80, rows: 24 });
      await resp;
    }
    // f1: a página fecha; f2: o terminal acaba no PC
    nav.send(JSON.stringify({ tipo: "pedido", id: "3", computador: p.computadorId, metodo: "terminal.fechar", params: { fluxo: "f1" } }));
    p.responder(await p.proximoPedido(fecharDoFluxo("f1")), null);
    const fim = proxima(nav, (m) => m.evento === "terminal.fim");
    p.ponte.send(JSON.stringify({ tipo: "aviso", evento: "terminal.fim", dados: { fluxo: "f2" } }));
    await fim;

    const antes = p.pedidos.length;
    const saiu = new Promise((r) => nav.once("close", r));
    nav.close();
    await saiu;
    await new Promise((r) => setTimeout(r, 100));
    assert.deepEqual(p.pedidos.slice(antes), []);
  } finally {
    abertos.forEach((s) => s.close());
    await t.servidor.fechar();
  }
});

test("saida_de_terminal_so_para_o_dono", async () => {
  const t = await iniciar();
  const abertos: WebSocket[] = [];
  try {
    const { token, computadorId } = await parear(t.http);
    const dono = await abrir(`${t.ws}/api/herdr/navegador`);
    const outro = await abrir(`${t.ws}/api/herdr/navegador`);
    const ponte = await abrir(`${t.ws}/api/herdr/ponte`, { Authorization: `Bearer ${token}` });
    abertos.push(dono, outro, ponte);
    ponte.on("message", (d) => {
      const m = JSON.parse(d.toString());
      if (m.tipo === "pedido" && m.metodo === "terminal.abrir")
        ponte.send(JSON.stringify({ tipo: "resposta", id: m.id, ok: true, resultado: { fluxo: "f1", cols: 80, rows: 24 } }));
    });
    const r = proxima(dono, (m) => m.tipo === "resposta");
    dono.send(JSON.stringify({ tipo: "pedido", id: "1", computador: computadorId, metodo: "terminal.abrir", params: { terminal: "t1" } }));
    await r;
    const recebidosPeloOutro: any[] = [];
    outro.on("message", (d) => recebidosPeloOutro.push(JSON.parse(d.toString())));
    const chegou = proxima(dono, (m) => m.evento === "terminal.saida");
    for (const evento of ["terminal.saida", "terminal.tamanho", "terminal.fim"])
      ponte.send(JSON.stringify({ tipo: "aviso", evento, dados: { fluxo: "f1", dados: "eA==", cols: 80, rows: 24 } }));
    await chegou;
    await new Promise((ok) => setTimeout(ok, 150));
    assert.deepEqual(recebidosPeloOutro.filter((m) => String(m.evento).startsWith("terminal.")), []);
  } finally {
    abertos.forEach((s) => s.close());
    await t.servidor.fechar();
  }
});

test("navegador_responde_autenticado", async () => {
  const t = await iniciar();
  const nav = await abrir(`${t.ws}/api/herdr/navegador`);
  try {
    const r = proxima(nav, (m) => m.tipo === "autenticado");
    nav.send(JSON.stringify({ tipo: "autenticar", token: "qualquer" }));
    assert.deepEqual(await r, { tipo: "autenticado" });
  } finally {
    nav.close();
    await t.servidor.fechar();
  }
});
