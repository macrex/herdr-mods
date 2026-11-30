import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";

const ouvintes = new Map<string, Set<(a: any) => void>>();
const aoConectarFns = new Set<() => void>();
const aoDesconectarFns = new Set<() => void>();
const emitir = (ev: string, aviso: any) => [...(ouvintes.get(ev) ?? [])].forEach((f) => f({ tipo: "aviso", evento: ev, ...aviso }));
const total = () => [...ouvintes.values()].reduce((n, s) => n + s.size, 0) + aoConectarFns.size + aoDesconectarFns.size + bloqueadoFns.size;
const pedir = vi.fn();
const bloqueadoFns = new Set<(c: string) => void>();
const liberadas = new Set<string>();
const liberar = vi.fn((c: string, _l?: string) => void liberadas.add(c));
const esquecer = vi.fn((c: string) => void liberadas.delete(c));
vi.mock("../api/conexao", () => ({
  conexao: {
    pedir: (...a: unknown[]) => pedir(...a),
    liberar: (c: string, l: string) => liberar(c, l),
    esquecer: (c: string) => esquecer(c),
    temLiberacao: (c: string) => liberadas.has(c),
    aoBloqueado: (fn: (c: string) => void) => {
      bloqueadoFns.add(fn);
      return () => bloqueadoFns.delete(fn);
    },
    ouvir: (ev: string, fn: (a: any) => void) => {
      ouvintes.set(ev, (ouvintes.get(ev) ?? new Set()).add(fn));
      return () => ouvintes.get(ev)?.delete(fn);
    },
    aoConectar: (fn: () => void) => {
      aoConectarFns.add(fn);
      return () => aoConectarFns.delete(fn);
    },
    aoDesconectar: (fn: () => void) => {
      aoDesconectarFns.add(fn);
      return () => aoDesconectarFns.delete(fn);
    },
  },
}));

vi.mock("@xterm/xterm", async () => ({ Terminal: (await import("../terminal/xterm-falso")).TerminalFalso }));

import ComputadorView from "./ComputadorView.vue";
import { corDoEspaco } from "../components/avatar";

const estado = (extra: Record<string, unknown> = {}) => ({
  herdrApp: "aberto",
  espacos: [
    {
      id: "s1",
      name: "Alfa",
      folder: "C:/alfa",
      machine: null,
      active: false,
      tabs: [
        { id: "t1", name: "um", active: true, settled: true, terminals: [] },
        { id: "t2", name: "dois", active: false, settled: true, terminals: [] },
      ],
    },
    {
      id: "s2",
      name: "Beta",
      folder: "C:/beta",
      machine: null,
      active: true,
      tabs: [
        { id: "t3", name: "tres", active: false, settled: true, terminals: [] },
        {
          id: "t4",
          name: "quatro",
          active: true,
          settled: true,
          terminals: [
            { terminal: "a1", pane: "p1", status: "working", app: "claude", name: "Refatorando", sub_agents: [] },
            { terminal: "a2", pane: "p2", status: "idle", app: "codex", name: "Parado", sub_agents: [] },
            { terminal: "a3", pane: "p3", status: "blocked", app: "claude", name: "Pergunta", sub_agents: [] },
            { terminal: "a4", pane: "p4", status: "done", app: "claude", name: "Pronto", sub_agents: [] },
          ],
        },
      ],
    },
  ],
  recentes: [],
  foco: { espaco: "s2", aba: "t4" },
  maquinas: [],
  tema: {},
  ...extra,
});

async function abrir(est: unknown = estado()) {
  pedir.mockImplementation(async (_c: string, metodo: string) => (metodo === "estado" ? est : {}));
  const w = mount(ComputadorView, {
    props: { id: "pc1" },
    global: { stubs: { RouterLink: { template: "<a><slot/></a>" } } },
  });
  await flushPromises();
  return w;
}

// Abrir e fechar o fluxo dos terminais visíveis e as leituras do painel direito (Files abre sozinho) não mexem
// no PC (nem foco, nem espaço, nem aba).
const LEITURAS = ["estado", "terminal.abrir", "terminal.fechar", "arquivos.listar", "arquivos.ler", "mudancas.listar", "mudancas.diff", "conversas.listar", "conversas.ultimas"];
const chamadasAoPc = () => pedir.mock.calls.filter((c) => !LEITURAS.includes(c[1]));

// O PC mudou: a ponte avisa só "estado.mudou" e a página pede o estado de novo.
function mudar(novo: unknown) {
  pedir.mockImplementation(async (_c: string, metodo: string) => (metodo === "estado" ? novo : {}));
  emitir("estado.mudou", { computador: "pc1", dados: { herdrApp: (novo as any).herdrApp } });
}

describe("ComputadorView", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    ouvintes.clear();
    aoConectarFns.clear();
    aoDesconectarFns.clear();
    document.documentElement.removeAttribute("style");
    pedir.mockReset();
    bloqueadoFns.clear();
    liberar.mockClear();
    esquecer.mockClear();
    // por padrão o computador já está liberado; os testes da contrasenha tiram a liberação
    liberadas.clear();
    liberadas.add("pc1");
    liberadas.add("pc2");
    (window as any).innerWidth = 1200;
  });

  it("espaco_usa_a_cor_do_pc", async () => {
    const base = estado() as any;
    base.espacos[0].cor = "ansi4";
    base.espacos[1].cor = "#123456";
    base.espacos.push({ id: "s3", name: "Gama", folder: "C:/g", machine: null, tabs: [], cor: "ansi9" });
    const w = await abrir(base);
    const fundo = (id: string) => (w.find(`[data-espaco="${id}"] .avatar`).element as HTMLElement).style.background;
    expect(fundo("s1")).toBe("rgb(91, 141, 239)");
    expect(fundo("s2")).toBe("rgb(18, 52, 86)");
    expect(fundo("s3")).toBe("var(--ansi9)");
  });

  it("cor_invalida_usa_a_cor_do_id", async () => {
    const base = estado() as any;
    base.espacos[0].cor = "red; background:url(x)";
    base.espacos[1].cor = "#zzz";
    base.espacos.push({ id: "s3", name: "Gama", folder: "C:/g", machine: null, tabs: [], cor: "ansi_9" });
    const w = await abrir(base);
    const fundo = (id: string) => (w.find(`[data-espaco="${id}"] .avatar`).element as HTMLElement).style.background;
    const el = document.createElement("div");
    el.style.background = corDoEspaco("s1");
    expect(fundo("s1")).toBe(el.style.background);
    expect(fundo("s1")).not.toContain("url");
    expect(fundo("s2")).not.toBe("");
    expect(fundo("s2")).not.toContain("zzz");
    expect(fundo("s3")).toBe("var(--ansi-9)");
  });

  it("branch_aparece_no_espaco_e_na_barra_de_status", async () => {
    const base = estado() as any;
    base.espacos[1].branch = "feature/x";
    const w = await abrir(base);
    expect(w.find('[data-espaco="s2"] .branch').text()).toBe("feature/x");
    expect(w.find('[data-espaco="s1"] .branch').exists()).toBe(false);
    expect(w.find(".barra-status").text()).toContain("feature/x");
  });

  it("abre_no_espaco_e_aba_do_pc", async () => {
    const w = await abrir();
    expect(pedir.mock.calls[0].slice(0, 2)).toEqual(["pc1", "estado"]);
    expect(w.find('[data-espaco="s2"]').attributes("data-ativo")).toBe("true");
    expect(w.find('[data-espaco="s1"]').attributes("data-ativo")).toBe("false");
    expect(w.find('[data-aba="t4"]').attributes("data-ativo")).toBe("true");
    expect(w.findAll("[data-aba]").map((a) => a.attributes("data-aba"))).toEqual(["t3", "t4"]);
  });

  it("trocar_de_aba_nao_envia_comando_ao_pc", async () => {
    const w = await abrir();
    await w.find('[data-aba="t3"] [data-aba-nome]').trigger("click");
    expect(w.find('[data-aba="t3"]').attributes("data-ativo")).toBe("true");
    await w.find('[data-espaco="s1"]').trigger("click");
    expect(w.find('[data-espaco="s1"]').attributes("data-ativo")).toBe("true");
    expect(w.findAll("[data-aba]").map((a) => a.attributes("data-aba"))).toEqual(["t1", "t2"]);
    expect(chamadasAoPc()).toEqual([]);
  });

  it("nova_aba_chama_aba_nova", async () => {
    const w = await abrir();
    await w.find("[data-aba-nova]").trigger("click");
    expect(pedir).toHaveBeenCalledWith("pc1", "aba.nova", { espaco: "s2" });
    await w.find('[data-aba="t3"] [data-aba-fechar]').trigger("click");
    expect(pedir).toHaveBeenCalledWith("pc1", "aba.fechar", { aba: "t3" });
  });

  it("agentes_precisa_de_voce_primeiro", async () => {
    const w = await abrir();
    const ordem = w.findAll("[data-agente]").map((a) => a.attributes("data-agente"));
    expect(ordem).toEqual(["a3", "a4", "a1", "a2"]);
    expect(w.find('[data-agente="a3"]').text()).toContain("Pergunta");
    expect(w.find('[data-agente="a3"]').text()).toContain("Beta");
    expect(w.find('[data-espaco="s2"] [data-precisa-de-voce]').exists()).toBe(true);
    expect(w.find('[data-espaco="s1"] [data-precisa-de-voce]').exists()).toBe(false);
  });

  it("agentes_como_no_app_secoes_icone_detalhe_tempo_e_status", async () => {
    const est = estado();
    const termos = (est.espacos[1].tabs[1] as any).terminals;
    termos[0].desde = Date.now() - 11 * 60_000; // a1, working
    termos[1].app = "claude-code"; // a2, idle: o id do app vira o ícone claude
    const w = await abrir(est);
    // seções por prioridade, com a contagem, como o mod agents-icones
    const secoes = w.findAll("[data-secao]").map((s) => s.findAll("span").map((x) => x.text()).join(" "));
    expect(secoes).toEqual(["Needs you 1", "Done 1", "Working 1", "Idle 1"]);
    const a1 = w.find('[data-agente="a1"]');
    expect(a1.find('[data-icone="claude"]').exists()).toBe(true);
    expect(w.find('[data-agente="a2"] [data-icone="claude"]').exists()).toBe(true);
    expect(w.find('[data-agente="a2"] [data-icone="codex"]').exists()).toBe(false);
    // "espaço · detalhe": com vários agentes na aba, o detalhe é o título do agente
    expect(a1.find(".nome").text()).toBe("Beta");
    expect(a1.find(".detalhe").text()).toBe("· Refatorando");
    // o tempo vem do `desde` da ponte
    expect(a1.find(".tempo").text()).toBe("11m");
    expect(a1.find('[data-indicador="working"]').exists()).toBe(true);
    expect(w.find('[data-agente="a3"] [data-indicador="blocked"]').text()).toBe("Needs you");
  });

  it("fonte_da_interface_aumenta_diminui_e_fica_lembrada", async () => {
    localStorage.removeItem("herdr-remoto.fonte");
    const w = await abrir();
    const zoom = () => w.find("[data-barra-lateral]").attributes("data-escala");
    expect(zoom()).toBe("1");
    await w.find("[data-fonte-mais]").trigger("click");
    await w.find("[data-fonte-mais]").trigger("click");
    expect(zoom()).toBe("1.2");
    expect(w.find("[data-painel-direito]").attributes("data-escala")).toBe("1.2");
    expect(w.find("[data-fonte-valor]").text()).toBe("120%");
    expect(localStorage.getItem("herdr-remoto.fonte")).toBe("1.2");
    w.unmount();
    // abrir de novo mantém o tamanho escolhido; clicar no valor volta a 100%
    const w2 = await abrir();
    expect(w2.find("[data-barra-lateral]").attributes("data-escala")).toBe("1.2");
    await w2.find("[data-fonte-valor]").trigger("click");
    expect(w2.find("[data-barra-lateral]").attributes("data-escala")).toBe("1");
    await w2.find("[data-fonte-menos]").trigger("click");
    expect(w2.find("[data-barra-lateral]").attributes("data-escala")).toBe("0.9");
    localStorage.removeItem("herdr-remoto.fonte");
  });

  it("abre_pedindo_contrasenha_e_so_depois_pede_estado", async () => {
    liberadas.clear();
    const w = await abrir();
    expect(w.find("[data-contrasenha]").exists()).toBe(true);
    expect(pedir).not.toHaveBeenCalled();
    pedir.mockImplementation(async (_c: string, metodo: string, p: any) => {
      if (metodo === "desbloquear") return p.senha === "segredo-forte" ? { liberacao: "L1", validadeMs: 1800000 } : Promise.reject(new Error("Contrasenha incorreta."));
      return metodo === "estado" ? estado() : {};
    });
    await w.find("[data-contrasenha] input").setValue("segredo-forte");
    await w.find("[data-contrasenha] form").trigger("submit");
    await flushPromises();
    expect(pedir).toHaveBeenCalledWith("pc1", "desbloquear", { senha: "segredo-forte" });
    expect(liberar).toHaveBeenCalledWith("pc1", "L1");
    expect(w.find("[data-contrasenha]").exists()).toBe(false);
    expect(w.find('[data-aba="t4"]').exists()).toBe(true);
  });

  it("senha_errada_mostra_a_mensagem_da_ponte", async () => {
    liberadas.clear();
    const w = await abrir();
    pedir.mockRejectedValue(new Error("Contrasenha incorreta."));
    await w.find("[data-contrasenha] input").setValue("errada123");
    await w.find("[data-contrasenha] form").trigger("submit");
    await flushPromises();
    expect(w.find("[data-contrasenha]").text()).toContain("Contrasenha incorreta.");
    expect((w.find("[data-contrasenha] input").element as HTMLInputElement).value).toBe("");
  });

  it("resposta_bloqueado_volta_para_a_contrasenha_e_fecha_terminais", async () => {
    const w = await abrir();
    expect(w.findAll("[data-terminal]").length).toBeGreaterThan(0);
    liberadas.delete("pc1");
    [...bloqueadoFns].forEach((f) => f("pc1"));
    await flushPromises();
    expect(w.find("[data-contrasenha]").exists()).toBe(true);
    expect(w.findAll("[data-terminal]").length).toBe(0);
  });

  it("estado_mudou_pede_estado_com_a_liberacao", async () => {
    await abrir();
    pedir.mockClear();
    emitir("estado.mudou", { computador: "pc1", dados: { herdrApp: "aberto" } });
    await flushPromises();
    expect(pedir).toHaveBeenCalledWith("pc1", "estado");
    // de outro computador não pede
    pedir.mockClear();
    emitir("estado.mudou", { computador: "pc9", dados: { herdrApp: "aberto" } });
    expect(pedir).not.toHaveBeenCalled();
  });

  it("botao_bloquear_esquece_a_liberacao", async () => {
    const w = await abrir();
    await w.find("[data-bloquear]").trigger("click");
    await flushPromises();
    expect(pedir).toHaveBeenCalledWith("pc1", "bloquear");
    expect(esquecer).toHaveBeenCalledWith("pc1");
    expect(w.find("[data-contrasenha]").exists()).toBe(true);
  });

  it("aba_numerada_mostra_o_titulo_do_agente_e_o_icone", async () => {
    const est = estado();
    (est.espacos[1].tabs as any).push({ id: "t5", name: "1", active: false, settled: true, terminals: [
      { terminal: "b1", pane: "p9", status: "working", app: "claude-code", name: "herdr melhorias", sub_agents: [] },
    ] });
    const w = await abrir(est);
    const aba = w.find('[data-aba="t5"]');
    expect(aba.find("[data-aba-nome]").text()).toBe("herdr melhorias");
    expect(aba.find('[data-icone="claude"]').exists()).toBe(true);
    // aba com nome dado pelo usuário fica com o nome
    expect(w.find('[data-aba="t4"] [data-aba-nome]').text()).toBe("quatro");
  });

  it("lateral_minimizada_mostra_so_icones_e_fica_lembrada", async () => {
    localStorage.removeItem("herdr-remoto.lateral");
    const w = await abrir();
    const lateral = () => w.find("[data-barra-lateral]");
    expect(lateral().classes()).not.toContain("minima");
    await w.find("[data-minimizar-lateral]").trigger("click");
    expect(lateral().classes()).toContain("minima");
    // espaços: só o avatar, o nome vai na dica
    const espaco = w.find('[data-espaco="s2"]');
    expect(espaco.find(".avatar").exists()).toBe(true);
    expect(espaco.find(".nome").exists()).toBe(false);
    expect(espaco.attributes("title")).toBe("Beta");
    // agentes: ícone e status, sem nome nem tempo
    const agente = w.find('[data-agente="a1"]');
    expect(agente.find('[data-icone="claude"]').exists()).toBe(true);
    expect(agente.find('[data-indicador="working"]').exists()).toBe(true);
    expect(agente.find(".nome").exists()).toBe(false);
    expect(localStorage.getItem("herdr-remoto.lateral")).toBe("minima");
    w.unmount();
    const w2 = await abrir();
    expect(w2.find("[data-barra-lateral]").classes()).toContain("minima");
    await w2.find("[data-minimizar-lateral]").trigger("click");
    expect(w2.find("[data-barra-lateral]").classes()).not.toContain("minima");
    localStorage.removeItem("herdr-remoto.lateral");
  });

  it("clicar_no_painel_ativo_fecha_e_reabre", async () => {
    const w = await abrir();
    expect(w.find("[data-painel-direito]").exists()).toBe(true);
    expect(w.find('[data-painel="files"]').attributes("data-ativo")).toBe("true");
    // clicar no ativo fecha o painel, como no herdr-app; os botões continuam na barra de abas
    await w.find('[data-painel="files"]').trigger("click");
    expect(w.find("[data-painel-direito]").exists()).toBe(false);
    expect(w.find('[data-painel="files"]').attributes("data-ativo")).toBe("false");
    // clicar em outro abre direto nele
    await w.find('[data-painel="changes"]').trigger("click");
    await flushPromises();
    expect(w.find("[data-painel-direito]").exists()).toBe(true);
    expect(w.find('[data-painel="changes"]').attributes("data-ativo")).toBe("true");
    await w.find('[data-painel="changes"]').trigger("click");
    expect(w.find("[data-painel-direito]").exists()).toBe(false);
  });

  it("abaixo_de_900px_vira_gaveta", async () => {
    (window as any).innerWidth = 800;
    const w = await abrir();
    expect(w.find("[data-barra-lateral]").exists()).toBe(false);
    await w.find('[data-abrir-gaveta="lateral"]').trigger("click");
    expect(w.find("[data-barra-lateral]").exists()).toBe(true);
    await w.find("[data-fechar-gaveta]").trigger("click");
    expect(w.find("[data-barra-lateral]").exists()).toBe(false);

    (window as any).innerWidth = 1200;
    window.dispatchEvent(new Event("resize"));
    await flushPromises();
    expect(w.find("[data-barra-lateral]").exists()).toBe(true);
    expect(w.find("[data-abrir-gaveta]").exists()).toBe(false);
  });

  it("app_fechado_mostra_aviso", async () => {
    const w = await abrir(estado({ herdrApp: "fechado", espacos: [], foco: null }));
    expect(w.text()).toContain("herdr-app fechado no PC");
    expect(w.find("[data-barra-lateral]").exists()).toBe(false);
    expect(w.find("[data-aba]").exists()).toBe(false);
  });

  const fundo = () => document.documentElement.style.getPropertyValue("--background");

  it("trocar_de_computador_limpa_o_tema", async () => {
    const w = await abrir(estado({ tema: { background: "#111111" } }));
    expect(fundo()).toBe("#111111");
    pedir.mockImplementation(() => new Promise(() => {}));
    await w.setProps({ id: "pc2" });
    expect(fundo()).toBe("");
  });

  it("tema_nulo_limpa_o_tema", async () => {
    await abrir(estado({ tema: { background: "#111111" } }));
    mudar(estado({ tema: null }));
    await flushPromises();
    expect(fundo()).toBe("");
  });

  it("sair_da_tela_para_de_ouvir", async () => {
    const w = await abrir(estado({ tema: { background: "#111111" } }));
    expect(total()).toBeGreaterThan(0);
    w.unmount();
    expect(total()).toBe(0);
    expect(fundo()).toBe("");
    pedir.mockClear();
    emitir("ponte.online", { computador: "pc1" });
    emitir("estado.mudou", { computador: "pc1", dados: { herdrApp: "aberto" } });
    expect(pedir).not.toHaveBeenCalled();
    expect(fundo()).toBe("");
  });

  it("app_reaberto_volta_a_tela", async () => {
    const w = await abrir(estado({ herdrApp: "fechado", espacos: [], foco: null }));
    expect(w.text()).toContain("herdr-app fechado no PC");
    mudar(estado());
    await flushPromises();
    expect(w.text()).not.toContain("herdr-app fechado no PC");
    expect(w.find('[data-aba="t4"]').attributes("data-ativo")).toBe("true");
  });

  it("ponte_online_pede_estado_e_offline_mostra_fora_do_ar", async () => {
    const w = await abrir();
    emitir("ponte.offline", { computador: "pc1" });
    await flushPromises();
    expect(w.text()).toContain("Computador fora do ar");
    expect(w.find("[data-abrir-gaveta]").exists()).toBe(false);
    pedir.mockClear();
    emitir("ponte.online", { computador: "pc1" });
    emitir("ponte.online", { computador: "outro" });
    await flushPromises();
    expect(pedir.mock.calls.filter((c) => c[1] === "estado")).toHaveLength(1);
    expect(w.text()).not.toContain("Computador fora do ar");
  });

  it("servidor_fora_do_ar_mostra_sem_conexao_e_volta_ao_reconectar", async () => {
    const w = await abrir();
    expect(w.find('[data-aba="t4"]').exists()).toBe(true);
    [...aoDesconectarFns].forEach((f) => f()); // o WebSocket com o servidor caiu: não chega ponte.offline
    await flushPromises();
    expect(w.text()).toContain("Sem conexão com o servidor");
    expect(w.find("[data-aba]").exists()).toBe(false);
    pedir.mockClear();
    [...aoConectarFns].forEach((f) => f()); // reconectou: o store pede o estado de novo
    await flushPromises();
    expect(pedir.mock.calls.filter((c) => c[1] === "estado")).toHaveLength(1);
    expect(w.text()).not.toContain("Sem conexão com o servidor");
    expect(w.find('[data-aba="t4"]').exists()).toBe(true);
  });

  it("servidor_volta_sem_a_ponte_mostra_fora_do_ar", async () => {
    const w = await abrir();
    [...aoDesconectarFns].forEach((f) => f());
    pedir.mockImplementation(async () => {
      throw new Error("Computador sem ponte conectada.");
    });
    [...aoConectarFns].forEach((f) => f());
    await flushPromises();
    expect(w.text()).not.toContain("Sem conexão com o servidor");
    expect(w.text()).toContain("Computador fora do ar");
    pedir.mockImplementation(async (_c: string, metodo: string) => (metodo === "estado" ? estado() : {}));
    emitir("ponte.online", { computador: "pc1" });
    await flushPromises();
    expect(w.find('[data-aba="t4"]').exists()).toBe(true);
  });

  it("resposta_antiga_de_outro_computador_e_ignorada", async () => {
    let soltarA!: (v: unknown) => void;
    pedir.mockImplementation((c: string, metodo: string) =>
      metodo !== "estado" ? Promise.resolve({}) : c === "pc1" ? new Promise((r) => (soltarA = r)) : Promise.resolve(estado({ tema: { background: "#bbbbbb" } })),
    );
    const w = mount(ComputadorView, { props: { id: "pc1" }, global: { stubs: { RouterLink: { template: "<a><slot/></a>" } } } });
    await w.setProps({ id: "pc2" });
    await flushPromises();
    soltarA(estado({ tema: { background: "#aaaaaa" }, espacos: [] , foco: null }));
    await flushPromises();
    expect(fundo()).toBe("#bbbbbb");
    expect(w.find("[data-aba]").exists()).toBe(true);
  });

  it("fechar_aba_com_terminal_pede_confirmacao", async () => {
    const w = await abrir();
    await w.find('[data-aba="t4"] [data-aba-fechar]').trigger("click");
    expect(w.text()).toContain("Fechar a aba e encerrar os terminais?");
    expect(pedir.mock.calls.some((c) => c[1] === "aba.fechar")).toBe(false);
    await w.find("[data-confirmar-nao]").trigger("click");
    expect(w.text()).not.toContain("encerrar os terminais?");
    await w.find('[data-aba="t4"] [data-aba-fechar]').trigger("click");
    await w.find("[data-confirmar-sim]").trigger("click");
    expect(pedir).toHaveBeenCalledWith("pc1", "aba.fechar", { aba: "t4" });
  });

  it("terminais_da_aba_lado_a_lado_e_seletor_no_celular", async () => {
    let n = 0;
    const montar = async () => {
      pedir.mockReset();
      pedir.mockImplementation(async (_c: string, metodo: string) =>
        metodo === "estado" ? estado() : metodo === "terminal.abrir" ? { fluxo: `f${++n}`, cols: 80, rows: 24 } : {},
      );
      const w = mount(ComputadorView, { props: { id: "pc1" }, global: { stubs: { RouterLink: { template: "<a><slot/></a>" } } } });
      await flushPromises();
      return w;
    };
    const d = await montar();
    expect(d.findAll("[data-terminal]").map((t) => t.attributes("data-terminal"))).toEqual(["a1", "a2", "a3", "a4"]);
    expect(pedir.mock.calls.filter((c) => c[1] === "terminal.abrir").map((c) => c[2].terminal)).toEqual(["a1", "a2", "a3", "a4"]);
    expect(d.find("[data-escolher-terminal]").exists()).toBe(false);
    // Trocar de aba fecha os fluxos da aba que saiu.
    await d.find('[data-aba="t3"] [data-aba-nome]').trigger("click");
    expect(pedir.mock.calls.filter((c) => c[1] === "terminal.fechar").map((c) => c[2].fluxo).sort()).toEqual(["f1", "f2", "f3", "f4"]);
    expect(d.find("[data-terminal]").exists()).toBe(false);
    expect(d.text()).toContain("Nenhum terminal nesta aba.");
    d.unmount();

    (window as any).innerWidth = 800;
    const c = await montar();
    expect(c.findAll("[data-terminal]").map((t) => t.attributes("data-terminal"))).toEqual(["a1"]);
    await c.find('[data-escolher-terminal="a3"]').trigger("click");
    await flushPromises();
    expect(c.findAll("[data-terminal]").map((t) => t.attributes("data-terminal"))).toEqual(["a3"]);
    expect(c.find('[data-escolher-terminal="a3"]').attributes("data-ativo")).toBe("true");
    expect(pedir.mock.calls.filter((x) => x[1] === "terminal.abrir").map((x) => x[2].terminal)).toEqual(["a1", "a3"]);
    expect(pedir.mock.calls.filter((x) => x[1] === "terminal.fechar")).toHaveLength(1);
  });
});
