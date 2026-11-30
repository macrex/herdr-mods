import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import type { Aviso } from "../../../protocolo";

const ouvintes = new Map<string, (a: Aviso) => void>();
let aoConectar: () => void = () => {};
vi.mock("../api/conexao", () => ({
  conexao: {
    ouvir: (ev: string, fn: (a: Aviso) => void) => {
      ouvintes.set(ev, fn);
      return () => {};
    },
    aoConectar: (fn: () => void) => {
      aoConectar = fn;
      return () => {};
    },
    pedir: vi.fn(),
  },
}));
vi.mock("../api/rest", () => ({ listarComputadores: vi.fn(), criarCodigo: vi.fn(), revogarComputador: vi.fn() }));

import * as rest from "../api/rest";
import { useComputadoresStore } from "./computadores";

const pc = (extra = {}) => ({ id: "a", nome: "A", online: true, appAberto: false, vistoEm: 1, ...extra });

describe("store computadores", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    ouvintes.clear();
    vi.mocked(rest.listarComputadores).mockReset();
  });

  it("recarrega_a_lista_em_ponte_online_ponte_offline_e_reconexao", async () => {
    const store = useComputadoresStore();
    store.iniciar();
    vi.mocked(rest.listarComputadores).mockResolvedValue([pc({ online: true })]);
    ouvintes.get("ponte.online")!({ tipo: "aviso", computador: "a", evento: "ponte.online" });
    await vi.waitFor(() => expect(store.lista[0]?.online).toBe(true));
    vi.mocked(rest.listarComputadores).mockResolvedValue([pc({ online: false })]);
    ouvintes.get("ponte.offline")!({ tipo: "aviso", computador: "a", evento: "ponte.offline" });
    await vi.waitFor(() => expect(store.lista[0].online).toBe(false));
    vi.mocked(rest.listarComputadores).mockResolvedValue([pc({ nome: "B" })]);
    aoConectar();
    await vi.waitFor(() => expect(store.lista[0].nome).toBe("B"));
    expect(rest.listarComputadores).toHaveBeenCalledTimes(3);
  });

  it("estado_atualiza_appAberto_do_computador_certo", async () => {
    vi.mocked(rest.listarComputadores).mockResolvedValue([pc(), pc({ id: "b" })]);
    const store = useComputadoresStore();
    store.iniciar();
    await store.carregar();
    ouvintes.get("estado.mudou")!({ tipo: "aviso", computador: "a", evento: "estado.mudou", dados: { herdrApp: "aberto" } });
    expect(store.lista.map((c) => c.appAberto)).toEqual([true, false]);
    ouvintes.get("estado.mudou")!({ tipo: "aviso", computador: "a", evento: "estado.mudou", dados: { herdrApp: "fechado" } });
    expect(store.lista[0].appAberto).toBe(false);
  });
});
