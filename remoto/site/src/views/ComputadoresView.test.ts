import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";

vi.mock("../api/conexao", () => ({ conexao: { ouvir: () => () => {}, pedir: vi.fn() } }));
vi.mock("../api/rest", () => ({
  listarComputadores: vi.fn(),
  criarCodigo: vi.fn(),
  revogarComputador: vi.fn(),
}));

import * as rest from "../api/rest";
import ComputadoresView from "./ComputadoresView.vue";

describe("ComputadoresView", () => {
  beforeEach(() => setActivePinia(createPinia()));

  it("lista_mostra_online_app_fechado_e_fora_do_ar", async () => {
    const agora = Date.now();
    vi.mocked(rest.listarComputadores).mockResolvedValue([
      { id: "a", nome: "Notebook", online: true, appAberto: true, vistoEm: agora },
      { id: "b", nome: "Desktop", online: true, appAberto: false, vistoEm: agora },
      { id: "c", nome: "Servidor", online: false, appAberto: false, vistoEm: agora - 5 * 60_000 },
    ]);
    const w = mount(ComputadoresView, { global: { stubs: { RouterLink: { template: "<a><slot/></a>" } } } });
    await flushPromises();
    const linhas = w.findAll("[data-computador]");
    expect(linhas).toHaveLength(3);
    expect(linhas[0].text()).toContain("conectado");
    expect(linhas[1].text()).toContain("herdr-app fechado no PC");
    expect(linhas[2].text()).toContain("fora do ar há 5 min");
    expect(w.text()).toContain("Adicionar computador");
    expect(w.text()).toContain("Revogar");
  });
});
