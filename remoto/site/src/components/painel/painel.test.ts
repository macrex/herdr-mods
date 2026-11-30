import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";

const pedir = vi.fn();
vi.mock("../../api/conexao", () => ({ conexao: { pedir: (...a: unknown[]) => pedir(...a) } }));

import Files from "./Files.vue";
import Changes from "./Changes.vue";
import Conversas from "./Conversas.vue";

beforeEach(() => {
  pedir.mockReset();
});

const ALFA = "C:\\alfa";

describe("Files", () => {
  it("files_entra_na_pasta", async () => {
    pedir.mockImplementation(async (_c: string, metodo: string, p: any) => {
      if (metodo === "arquivos.listar" && p.pasta === ALFA) return [{ nome: "src", pasta: true }, { nome: "leia.txt", pasta: false }];
      if (metodo === "arquivos.listar" && p.pasta === ALFA + "\\src") return [{ nome: "a.ts", pasta: false }];
      if (metodo === "arquivos.ler") return { texto: "<b>oi</b>" };
      throw new Error("inesperado " + metodo);
    });
    const w = mount(Files, { props: { computador: "pc1", maquina: null, pasta: ALFA } });
    await flushPromises();
    expect(pedir).toHaveBeenCalledWith("pc1", "arquivos.listar", { maquina: null, pasta: ALFA });
    expect(w.text()).toContain("src");
    expect(w.text()).toContain("leia.txt");
    // abrir a pasta lista o conteúdo dela, com o separador da máquina
    await w.find('[data-pasta="src"]').trigger("click");
    await flushPromises();
    expect(pedir).toHaveBeenCalledWith("pc1", "arquivos.listar", { maquina: null, pasta: ALFA + "\\src" });
    expect(w.text()).toContain("a.ts");
    // fechar a pasta esconde os filhos
    await w.find('[data-pasta="src"]').trigger("click");
    expect(w.text()).not.toContain("a.ts");
    // abrir o arquivo mostra o texto, sem interpretar HTML
    await w.find('[data-arquivo="leia.txt"]').trigger("click");
    await flushPromises();
    expect(pedir).toHaveBeenCalledWith("pc1", "arquivos.ler", { maquina: null, caminho: ALFA + "\\leia.txt" });
    expect(w.find("[data-visualizacao]").text()).toBe("<b>oi</b>");
    expect(w.find("[data-visualizacao] b").exists()).toBe(false);
  });

  it("usa a barra / numa máquina Linux", async () => {
    pedir.mockResolvedValue([{ nome: "x", pasta: true }]);
    const w = mount(Files, { props: { computador: "pc1", maquina: "fedora", pasta: "/home/u/proj" } });
    await flushPromises();
    await w.find('[data-pasta="x"]').trigger("click");
    await flushPromises();
    expect(pedir).toHaveBeenCalledWith("pc1", "arquivos.listar", { maquina: "fedora", pasta: "/home/u/proj/x" });
  });
});

describe("Changes", () => {
  it("changes_mostra_diff", async () => {
    pedir.mockImplementation(async (_c: string, metodo: string) => {
      if (metodo === "mudancas.listar") return [{ arquivo: "a.ts", codigo: "M" }, { arquivo: "n.ts", codigo: "A" }];
      if (metodo === "mudancas.diff") return { diff: "@@ -1 +1 @@\n-velho\n+novo\n contexto\n--- a/a.ts\n+++ b/a.ts" };
      throw new Error("inesperado");
    });
    const w = mount(Changes, { props: { computador: "pc1", maquina: null, pasta: ALFA } });
    await flushPromises();
    expect(pedir).toHaveBeenCalledWith("pc1", "mudancas.listar", { maquina: null, pasta: ALFA });
    expect(w.text()).toContain("a.ts");
    await w.find('[data-mudanca="a.ts"]').trigger("click");
    await flushPromises();
    expect(pedir).toHaveBeenCalledWith("pc1", "mudancas.diff", { maquina: null, pasta: ALFA, arquivo: "a.ts" });
    expect(w.find(".mais").text()).toBe("+novo");
    expect(w.find(".menos").text()).toBe("-velho");
    // cabeçalhos --- e +++ não contam como linha adicionada/removida
    expect(w.findAll(".mais")).toHaveLength(1);
    expect(w.findAll(".menos")).toHaveLength(1);
  });

  it("codigo_U_e_conflito", async () => {
    // Na ponte U é conflito de merge; arquivo sem rastreio vem como A (novo).
    pedir.mockImplementation(async (_c: string, metodo: string) =>
      metodo === "mudancas.listar" ? [{ arquivo: "c.ts", codigo: "U" }, { arquivo: "n.ts", codigo: "A" }] : { diff: "" },
    );
    const w = mount(Changes, { props: { computador: "pc1", maquina: null, pasta: ALFA } });
    await flushPromises();
    expect(w.find('[data-codigo="U"]').attributes("title")).toBe("Conflito");
    expect(w.find('[data-codigo="A"]').attributes("title")).toBe("Novo");
  });
});

const PROJ = "C:\\proj\\Ação";
const OUTRA = "C:\\outra";
const grupos = [
  {
    cwd: PROJ,
    tamanho: 2_500_000,
    conversas: [
      { id: "aaa111", cwd: PROJ, titulo: "Corrigir a Tela", quando: 1, arquivo: "x" },
      { id: "bbb222", cwd: PROJ, titulo: "Outra coisa", quando: 2, arquivo: "x" },
      { id: "ccc333", cwd: PROJ, titulo: "Terceira", quando: 3, arquivo: "x" },
    ],
  },
  { cwd: OUTRA, tamanho: 0, conversas: [{ id: "ddd444", cwd: OUTRA, titulo: "Banco de dados", quando: 4, arquivo: "x" }] },
];
// O valor do atributo tem barras invertidas: acha pelo atributo em vez de montar um seletor CSS.
const grupo = (w: VueWrapper, cwd: string) => w.findAll("[data-grupo]").find((e) => e.attributes("data-grupo") === cwd)!;
const ids = (w: VueWrapper) => w.findAll("[data-conversa]").map((c) => c.attributes("data-conversa"));

describe("Conversas", () => {
  beforeEach(() => {
    pedir.mockImplementation(async (_c: string, metodo: string) => {
      if (metodo === "conversas.listar") return grupos;
      if (metodo === "conversas.ultimas") return [{ papel: "user", texto: "<i>oi</i>", quando: "2026-01-01T10:00:00Z" }];
      return {};
    });
  });

  it("conversas_pesquisa_sem_acento", async () => {
    const w = mount(Conversas, { props: { computador: "pc1", maquina: null } });
    await flushPromises();
    expect(pedir).toHaveBeenCalledWith("pc1", "conversas.listar", { maquina: null });
    // sem pesquisa: duas por página, por pasta (a pasta precisa estar aberta)
    await grupo(w, PROJ).trigger("click");
    expect(ids(w)).toEqual(["aaa111", "bbb222"]);
    // pesquisa sem acento nem caixa: pasta, título e id; com pesquisa não há páginas
    await w.find("input[type=search]").setValue("acao");
    expect(ids(w)).toEqual(["aaa111", "bbb222", "ccc333"]);
    await w.find("input[type=search]").setValue("TELA");
    expect(ids(w)).toEqual(["aaa111"]);
    await w.find("input[type=search]").setValue("ddd4");
    expect(ids(w)).toEqual(["ddd444"]);
  });

  it("retomar_chama_conversas_retomar", async () => {
    const w = mount(Conversas, { props: { computador: "pc1", maquina: "fedora" } });
    await flushPromises();
    await grupo(w, OUTRA).trigger("click");
    await w.find('[data-retomar="ddd444"]').trigger("click");
    await flushPromises();
    expect(pedir).toHaveBeenCalledWith("pc1", "conversas.retomar", { maquina: "fedora", id: "ddd444", cwd: OUTRA, titulo: "Banco de dados" });
  });

  it("mostra as últimas falas como texto", async () => {
    const w = mount(Conversas, { props: { computador: "pc1", maquina: null } });
    await flushPromises();
    await grupo(w, OUTRA).trigger("click");
    await w.find('[data-falas="ddd444"]').trigger("click");
    await flushPromises();
    expect(pedir).toHaveBeenCalledWith("pc1", "conversas.ultimas", { maquina: null, id: "ddd444" });
    expect(w.find("[data-dialogo-falas]").text()).toContain("<i>oi</i>");
    expect(w.find("[data-dialogo-falas] i").exists()).toBe(false);
  });

  it("pagina de duas em duas e renomeia pelo lápis", async () => {
    const w = mount(Conversas, { props: { computador: "pc1", maquina: null } });
    await flushPromises();
    await grupo(w, PROJ).trigger("click");
    await w.find("[data-pagina-seguinte]").trigger("click");
    expect(ids(w)).toEqual(["ccc333"]);
    await w.find('[data-editar="ccc333"]').trigger("click");
    await w.find("[data-renomear-campo]").setValue("Nome novo");
    await w.find("[data-renomear-campo]").trigger("keydown", { key: "Enter" });
    await flushPromises();
    expect(pedir).toHaveBeenCalledWith("pc1", "conversas.renomear", { maquina: null, id: "ccc333", nome: "Nome novo" });
    expect(w.text()).toContain("Nome novo");
  });
});

describe("correções da rodada 1", () => {
  beforeEach(() => {
    pedir.mockImplementation(async (_c: string, metodo: string, p: any) => {
      if (metodo === "conversas.listar") {
        return p.maquina === "fedora"
          ? [{ cwd: "/home/u/x", tamanho: 0, conversas: [{ id: "fff666", cwd: "/home/u/x", titulo: "No Fedora", quando: 5, arquivo: "x" }] }]
          : grupos;
      }
      return {};
    });
  });

  it("trocar_de_maquina_lista_as_conversas_dela", async () => {
    const w = mount(Conversas, { props: { computador: "pc1", maquina: null, maquinas: ["fedora"], pasta: PROJ } });
    await flushPromises();
    expect(w.find('[data-maquina=""]').classes()).toContain("ativo");
    expect(w.find('[data-maquina=""]').text()).toBe("Este computador");
    expect(w.find('[data-maquina="fedora"]').text()).toBe("Fedora");
    await w.find('[data-maquina="fedora"]').trigger("click");
    await flushPromises();
    expect(pedir).toHaveBeenCalledWith("pc1", "conversas.listar", { maquina: "fedora" });
    await w.find('[data-grupo="/home/u/x"]').trigger("click");
    expect(ids(w)).toEqual(["fff666"]);
    await w.find('[data-retomar="fff666"]').trigger("click");
    expect(pedir).toHaveBeenCalledWith("pc1", "conversas.retomar", { maquina: "fedora", id: "fff666", cwd: "/home/u/x", titulo: "No Fedora" });
  });

  it("leitura_antiga_e_ignorada_ao_trocar_de_espaco", async () => {
    let soltar: (v: unknown) => void = () => {};
    pedir.mockImplementation((_c: string, metodo: string, p: any) => {
      if (metodo === "arquivos.listar") return Promise.resolve([{ nome: p.pasta === "C:\a" ? "velho.txt" : "novo.txt", pasta: false }]);
      return new Promise((r) => (soltar = r));
    });
    const w = mount(Files, { props: { computador: "pc1", maquina: null, pasta: "C:\a" } });
    await flushPromises();
    await w.find('[data-arquivo="velho.txt"]').trigger("click");
    await w.setProps({ pasta: "C:\b" });
    await flushPromises();
    soltar({ texto: "conteúdo do espaço antigo" });
    await flushPromises();
    expect(w.find("[data-visualizacao]").exists()).toBe(false);
    expect(w.text()).not.toContain("espaço antigo");
  });

  it("trocar_de_espaco_abre_a_pasta_dele", async () => {
    const w = mount(Conversas, { props: { computador: "pc1", maquina: null, maquinas: [], pasta: PROJ } });
    await flushPromises();
    expect(ids(w)).toEqual(["aaa111", "bbb222"]);
    await w.setProps({ pasta: OUTRA });
    await flushPromises();
    expect(ids(w)).toEqual(["aaa111", "bbb222", "ddd444"]);
    // ↻ não reabre uma pasta que a pessoa fechou
    await grupo(w, OUTRA).trigger("click");
    await w.find("[data-atualizar]").trigger("click");
    await flushPromises();
    expect(ids(w)).toEqual(["aaa111", "bbb222"]);
  });

  it("retomar fica desabilitado enquanto a chamada está em andamento", async () => {
    let soltar: (v: unknown) => void = () => {};
    pedir.mockImplementation((_c: string, metodo: string) =>
      metodo === "conversas.listar" ? Promise.resolve(grupos) : new Promise((r) => (soltar = r)),
    );
    const w = mount(Conversas, { props: { computador: "pc1", maquina: null, maquinas: [], pasta: OUTRA } });
    await flushPromises();
    await w.find('[data-retomar="ddd444"]').trigger("click");
    await w.find('[data-retomar="ddd444"]').trigger("click");
    expect(pedir.mock.calls.filter((c) => c[1] === "conversas.retomar")).toHaveLength(1);
    soltar({});
    await flushPromises();
    await w.find('[data-retomar="ddd444"]').trigger("click");
    expect(pedir.mock.calls.filter((c) => c[1] === "conversas.retomar")).toHaveLength(2);
  });

  it("Files tem ↻ que relê a pasta", async () => {
    pedir.mockResolvedValue([{ nome: "a", pasta: false }]);
    const w = mount(Files, { props: { computador: "pc1", maquina: null, pasta: "C:\a" } });
    await flushPromises();
    await w.find("[data-atualizar]").trigger("click");
    expect(pedir.mock.calls.filter((c) => c[1] === "arquivos.listar")).toHaveLength(2);
  });
});
