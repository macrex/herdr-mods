import { afterEach, describe, expect, it, vi } from "vitest";
import { criarConexao } from "./conexao";

class SocketFalso {
  static ultimo: SocketFalso;
  readyState = 0;
  enviados: any[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  constructor(public url: string) {
    SocketFalso.ultimo = this;
  }
  send(texto: string) {
    this.enviados.push(JSON.parse(texto));
  }
  close(codigo = 1000) {
    this.readyState = 3;
    this.onclose?.({ code: codigo });
  }
  abrir() {
    this.readyState = 1;
    this.onopen?.();
  }
  receber(msg: unknown) {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
}

const nova = (extra: Record<string, unknown> = {}) => {
  const c = criarConexao({ url: "ws://x/navegador", criarSocket: (u) => new SocketFalso(u) as any, ...extra });
  SocketFalso.ultimo.abrir();
  return c;
};

describe("conexao", () => {
  it("pedir_resolve_pela_resposta_com_mesmo_id", async () => {
    const c = nova();
    const a = c.pedir("pc1", "estado");
    const b = c.pedir("pc1", "aba.nova", { espaco: "s1" });
    const [pa, pb] = SocketFalso.ultimo.enviados;
    expect(pa).toMatchObject({ tipo: "pedido", computador: "pc1", metodo: "estado" });
    expect(pb.params).toEqual({ espaco: "s1" });
    expect(pa.id).not.toBe(pb.id);
    // responde fora de ordem
    SocketFalso.ultimo.receber({ tipo: "resposta", id: pb.id, ok: true, resultado: "B" });
    SocketFalso.ultimo.receber({ tipo: "resposta", id: pa.id, ok: true, resultado: "A" });
    expect(await a).toBe("A");
    expect(await b).toBe("B");
  });

  it("pedir_rejeita_quando_a_ponte_fica_offline", async () => {
    const c = nova();
    const doPc1 = c.pedir("pc1", "estado");
    const doPc2 = c.pedir("pc2", "estado");
    const [, p2] = SocketFalso.ultimo.enviados;
    SocketFalso.ultimo.receber({ tipo: "aviso", computador: "pc1", evento: "ponte.offline" });
    await expect(doPc1).rejects.toThrow(/offline|fora do ar/i);
    SocketFalso.ultimo.receber({ tipo: "resposta", id: p2.id, ok: true, resultado: 1 });
    expect(await doPc2).toBe(1);
  });

  it("entrega_avisos_por_evento_e_rejeita_resposta_com_erro", async () => {
    const c = nova();
    const recebidos: unknown[] = [];
    const parar = c.ouvir("estado.mudou", (a) => recebidos.push(a.dados));
    SocketFalso.ultimo.receber({ tipo: "aviso", computador: "pc1", evento: "estado.mudou", dados: { x: 1 } });
    SocketFalso.ultimo.receber({ tipo: "aviso", computador: "pc1", evento: "terminal.fim", dados: {} });
    parar();
    SocketFalso.ultimo.receber({ tipo: "aviso", computador: "pc1", evento: "estado.mudou", dados: { x: 2 } });
    expect(recebidos).toEqual([{ x: 1 }]);
    const p = c.pedir("pc1", "estado");
    SocketFalso.ultimo.receber({ tipo: "resposta", id: SocketFalso.ultimo.enviados[0].id, ok: false, erro: "falhou" });
    await expect(p).rejects.toThrow("falhou");
  });

  afterEach(() => vi.useRealTimers());

  it("pedir_rejeita_por_tempo_esgotado", async () => {
    vi.useFakeTimers();
    const c = nova({ tempoLimite: 1000 });
    const p = c.pedir("pc1", "estado");
    const resultado = expect(p).rejects.toThrow(/tempo/i);
    await vi.advanceTimersByTimeAsync(1001);
    await resultado;
    // resposta tardia é ignorada sem erro
    SocketFalso.ultimo.receber({ tipo: "resposta", id: SocketFalso.ultimo.enviados[0].id, ok: true });
  });

  it("reconecta_e_chama_aoConectar", async () => {
    vi.useFakeTimers();
    const c = nova({ espera: (n: number) => 100 * (n + 1) });
    const eventos: string[] = [];
    c.aoConectar(() => eventos.push("conectou"));
    c.aoDesconectar(() => eventos.push("caiu"));
    const primeiro = SocketFalso.ultimo;
    primeiro.close();
    expect(eventos).toEqual(["caiu"]);
    await vi.advanceTimersByTimeAsync(99);
    expect(SocketFalso.ultimo).toBe(primeiro);
    await vi.advanceTimersByTimeAsync(2);
    expect(SocketFalso.ultimo).not.toBe(primeiro);
    const segundo = SocketFalso.ultimo;
    segundo.close(); // falhou sem abrir: espera cresce (200 ms)
    await vi.advanceTimersByTimeAsync(150);
    expect(SocketFalso.ultimo).toBe(segundo);
    await vi.advanceTimersByTimeAsync(60);
    const terceiro = SocketFalso.ultimo;
    expect(terceiro).not.toBe(segundo);
    terceiro.abrir();
    expect(eventos).toEqual(["caiu", "caiu", "conectou"]);
    expect(c.conectado()).toBe(true);
    c.fechar();
  });

  it("queda_rejeita_todos_os_pendentes", async () => {
    vi.useFakeTimers();
    const c = nova();
    const a = c.pedir("pc1", "estado");
    const b = c.pedir("pc2", "estado");
    const ra = expect(a).rejects.toThrow(/conexão/i);
    const rb = expect(b).rejects.toThrow(/conexão/i);
    SocketFalso.ultimo.close();
    await ra;
    await rb;
    c.fechar();
  });

  it("pedir_com_socket_fechado_rejeita", async () => {
    vi.useFakeTimers();
    const c = nova();
    SocketFalso.ultimo.close();
    await expect(c.pedir("pc1", "estado")).rejects.toThrow(/conexão/i);
    c.fechar();
  });

  it("ouvinte_com_erro_nao_derruba_os_outros_e_mensagem_nao_objeto_e_ignorada", () => {
    const c = nova();
    const recebidos: unknown[] = [];
    c.ouvir("estado.mudou", () => {
      throw new Error("boom");
    });
    c.ouvir("estado.mudou", (a) => recebidos.push(a.dados));
    SocketFalso.ultimo.onmessage?.({ data: "null" });
    SocketFalso.ultimo.onmessage?.({ data: "42" });
    SocketFalso.ultimo.receber({ tipo: "aviso", computador: "pc1", evento: "estado.mudou", dados: 7 });
    expect(recebidos).toEqual([7]);
  });

  it("pedir_anexa_a_liberacao_do_computador", async () => {
    const c = nova();
    c.liberar("pc1", "L1");
    void c.pedir("pc1", "estado").catch(() => {});
    void c.pedir("pc2", "estado").catch(() => {});
    const [a, b] = SocketFalso.ultimo.enviados;
    expect(a.liberacao).toBe("L1");
    expect(b.liberacao).toBeUndefined();
    expect(c.temLiberacao("pc1")).toBe(true);
    c.esquecer("pc1");
    expect(c.temLiberacao("pc1")).toBe(false);
    c.fechar();
  });

  it("resposta_bloqueado_esquece_a_liberacao_e_avisa", async () => {
    const c = nova();
    const bloqueados: string[] = [];
    c.aoBloqueado((computador) => bloqueados.push(computador));
    c.liberar("pc1", "L1");
    const p = c.pedir("pc1", "estado");
    const { id } = SocketFalso.ultimo.enviados[0];
    SocketFalso.ultimo.receber({ tipo: "resposta", id, ok: false, erro: "bloqueado" });
    await expect(p).rejects.toThrow("bloqueado");
    expect(bloqueados).toEqual(["pc1"]);
    expect(c.temLiberacao("pc1")).toBe(false);
    c.fechar();
  });

  it("com_token_autentica_antes_de_pedir", async () => {
    const conectou = vi.fn();
    const c = criarConexao({ url: "ws://x/navegador", criarSocket: (u) => new SocketFalso(u) as any, token: async () => "T1" });
    c.aoConectar(conectou);
    SocketFalso.ultimo.abrir();
    await Promise.resolve();
    await Promise.resolve();
    expect(SocketFalso.ultimo.enviados[0]).toEqual({ tipo: "autenticar", token: "T1" });
    expect(c.conectado()).toBe(false);
    await expect(c.pedir("pc1", "estado")).rejects.toThrow(/conexão/i);
    SocketFalso.ultimo.receber({ tipo: "autenticado" });
    expect(c.conectado()).toBe(true);
    expect(conectou).toHaveBeenCalledTimes(1);
    c.fechar();
  });

  it("fechamento_4401_avisa_recusado", async () => {
    vi.useFakeTimers();
    const recusado = vi.fn();
    const c = criarConexao({ url: "ws://x/navegador", criarSocket: (u) => new SocketFalso(u) as any, token: async () => "velho" });
    c.aoRecusado(recusado);
    SocketFalso.ultimo.abrir();
    SocketFalso.ultimo.close(4401);
    expect(recusado).toHaveBeenCalledTimes(1);
    c.fechar();
    vi.useRealTimers();
  });
});
