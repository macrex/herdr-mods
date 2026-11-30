// Estado do computador aberto em /c/:id: o que o herdr-app do PC mostra, mais a escolha local de espaço e aba.
// Navegar aqui nunca chama a ponte; só "+" e "×" nas abas pedem algo ao PC.
import { defineStore } from "pinia";
import { computed, ref } from "vue";
import { conexao } from "../api/conexao";
import { useTemaStore, type Tema } from "./tema";

export type Status = "blocked" | "done" | "working" | "idle";
export type Terminal = {
  terminal: string;
  pane?: string;
  status?: string;
  app?: string | null;
  name?: string | null;
  sub_agents?: Array<{ status?: string }> | null;
  desde?: number; // quando o status mudou, visto pela ponte
};
export type Aba = { id: string; name: string; active?: boolean; settled?: boolean; terminals?: Terminal[] };
export type Espaco = {
  id: string;
  name: string;
  folder?: string | null;
  machine?: string | null;
  branch?: string | null;
  cor?: string | null;
  active?: boolean;
  tabs: Aba[];
};
export type Estado = {
  herdrApp: "aberto" | "fechado";
  espacos: Espaco[];
  recentes?: unknown[];
  foco: { espaco: string; aba: string } | null;
  maquinas?: unknown;
  tema?: Tema;
};
export type Agente = {
  terminal: string;
  espacoId: string;
  espacoNome: string;
  abaId: string;
  titulo: string;
  /** O que vem depois de "espaço ·" no mod agents: a aba nomeada ou, com vários agentes na aba, o título do agente. */
  detalhe: string | null;
  maquina: string | null;
  app: string;
  status: Status;
  desde: number;
};

export const PRIORIDADE: Record<Status, number> = { blocked: 4, done: 3, working: 2, idle: 1 };

/** O status de um terminal; "error" conta como "precisa de você". */
export function normalizarStatus(s: string | undefined): Status {
  if (s === "blocked" || s === "error") return "blocked";
  if (s === "done" || s === "working") return s;
  return "idle";
}

/** O pai assume o status mais urgente entre ele e seus sub-agentes. */
function statusDoTerminal(t: Terminal): Status {
  let melhor = normalizarStatus(t.status);
  for (const k of t.sub_agents ?? []) {
    const s = normalizarStatus(k.status);
    if (PRIORIDADE[s] > PRIORIDADE[melhor]) melhor = s;
  }
  return melhor;
}

export const useComputadorStore = defineStore("computador", () => {
  const id = ref("");
  const estado = ref<Estado | null>(null);
  const espacoId = ref("");
  const abaId = ref("");
  const erro = ref("");
  const carregando = ref(false);
  const foraDoAr = ref(false);
  // O WebSocket com o servidor caiu: sem servidor não chega ponte.offline; o próximo estado limpa.
  const semServidor = ref(false);
  // Quando o status de cada terminal mudou (a página só enxerga os instantes em que o estado chegou).
  const mudancas = ref<Record<string, { status: Status; desde: number }>>({});
  let desinscrever: Array<() => void> = [];
  // Sem liberação da contrasenha a ponte recusa tudo: a tela pede a contrasenha antes do estado.
  const bloqueado = ref(false);
  const erroContrasenha = ref("");
  const liberando = ref(false);

  const espacos = computed(() => estado.value?.espacos ?? []);
  const espaco = computed(() => espacos.value.find((e) => e.id === espacoId.value) ?? null);
  const abas = computed(() => espaco.value?.tabs ?? []);
  const aba = computed(() => abas.value.find((a) => a.id === abaId.value) ?? null);
  const appFechado = computed(() => estado.value?.herdrApp === "fechado");

  const agentes = computed<Agente[]>(() => {
    const lista: Agente[] = [];
    for (const e of espacos.value) {
      for (const a of e.tabs) {
        const varios = (a.terminals ?? []).filter((t) => t.app).length > 1;
        const nomeada = !/^\d+$/.test(a.name);
        for (const t of a.terminals ?? []) {
          if (!t.app) continue;
          lista.push({
            terminal: t.terminal,
            espacoId: e.id,
            espacoNome: e.name,
            abaId: a.id,
            titulo: t.name || t.app,
            detalhe: (varios ? t.name || (nomeada ? a.name : null) : nomeada ? a.name : t.name) || null,
            maquina: e.machine ?? null,
            app: t.app,
            status: statusDoTerminal(t),
            desde: typeof t.desde === "number" ? t.desde : (mudancas.value[t.terminal]?.desde ?? Date.now()),
          });
        }
      }
    }
    // Como o mod agents em "Priority": o mais urgente primeiro e, no mesmo status, o que mudou por último.
    return lista.sort((x, y) => PRIORIDADE[y.status] - PRIORIDADE[x.status] || y.desde - x.desde);
  });

  const precisaDeVoce = (espaco: string) => agentes.value.some((a) => a.espacoId === espaco && a.status === "blocked");

  function escolherAba(e: Espaco, preferida?: string) {
    const alvo = e.tabs.find((a) => a.id === preferida) ?? e.tabs.find((a) => a.active) ?? e.tabs[0];
    abaId.value = alvo?.id ?? "";
  }

  function escolherEspaco(novo: string) {
    const e = espacos.value.find((x) => x.id === novo);
    if (!e) return;
    espacoId.value = e.id;
    escolherAba(e);
  }

  function escolherAbaDoEspaco(novo: string) {
    if (abas.value.some((a) => a.id === novo)) abaId.value = novo;
  }

  function irParaAgente(a: Agente) {
    espacoId.value = a.espacoId;
    abaId.value = a.abaId;
  }

  /** Guarda o estado novo, mantém a escolha local enquanto ela existir e, senão, cai no foco do PC. */
  function receber(novo: Estado) {
    const antes = mudancas.value;
    const agora = Date.now();
    const depois: typeof antes = {};
    for (const e of novo.espacos ?? []) {
      for (const a of e.tabs) {
        for (const t of a.terminals ?? []) {
          const status = statusDoTerminal(t);
          depois[t.terminal] = antes[t.terminal]?.status === status ? antes[t.terminal] : { status, desde: agora };
        }
      }
    }
    mudancas.value = depois;
    estado.value = { ...novo, espacos: novo.espacos ?? [] };
    foraDoAr.value = false;
    semServidor.value = false;
    // Ruling H: só o computador aberto manda no tema.
    if (novo.tema && typeof novo.tema === "object") useTemaStore().aplicar(novo.tema);
    else useTemaStore().limpar();

    const atual = espacos.value.find((e) => e.id === espacoId.value);
    if (atual && atual.tabs.some((a) => a.id === abaId.value)) return;
    const foco = novo.foco;
    const doFoco = foco ? espacos.value.find((e) => e.id === foco.espaco) : undefined;
    const alvo = atual ?? doFoco ?? espacos.value.find((e) => e.active) ?? espacos.value[0];
    if (!alvo) {
      espacoId.value = "";
      abaId.value = "";
      return;
    }
    espacoId.value = alvo.id;
    escolherAba(alvo, alvo === doFoco ? foco?.aba : undefined);
  }

  async function pedirEstado() {
    const alvo = id.value;
    if (!alvo) return;
    try {
      const e = (await conexao.pedir(alvo, "estado")) as Estado;
      if (id.value !== alvo) return;
      erro.value = "";
      receber(e);
    } catch (e) {
      if (id.value === alvo) erro.value = (e as Error).message;
    } finally {
      if (id.value === alvo) carregando.value = false;
    }
  }

  function ouvir() {
    if (desinscrever.length) return;
    desinscrever = [
      // O aviso não traz o estado (pode chegar a um navegador sem liberação): pede com a liberação.
      conexao.ouvir("estado.mudou", (a) => {
        if (a.computador === id.value && !bloqueado.value) void pedirEstado();
      }),
      conexao.aoBloqueado((computador) => {
        if (computador === id.value) travar();
      }),
      conexao.ouvir("ponte.online", (a) => {
        if (a.computador !== id.value) return;
        foraDoAr.value = false;
        if (!bloqueado.value) void pedirEstado();
      }),
      conexao.ouvir("ponte.offline", (a) => {
        if (a.computador === id.value) foraDoAr.value = true;
      }),
      conexao.aoConectar(() => {
        const alvo = id.value;
        const caiu = semServidor.value;
        if (bloqueado.value) {
          semServidor.value = false;
          return;
        }
        void pedirEstado().then(() => {
          // O servidor voltou mas o estado não veio (ponte ainda fora): o próximo ponte.online pede de novo.
          if (caiu && semServidor.value && id.value === alvo) {
            semServidor.value = false;
            foraDoAr.value = true;
          }
        });
      }),
      conexao.aoDesconectar(() => {
        if (id.value) semServidor.value = true;
      }),
    ];
  }

  /** Zera o computador aberto, sem tema, sem ouvintes; chamado ao sair da tela. */
  function fechar() {
    desinscrever.forEach((f) => f());
    desinscrever = [];
    id.value = "";
    estado.value = null;
    espacoId.value = "";
    abaId.value = "";
    erro.value = "";
    carregando.value = false;
    foraDoAr.value = false;
    semServidor.value = false;
    bloqueado.value = false;
    erroContrasenha.value = "";
    mudancas.value = {};
    useTemaStore().limpar();
  }

  /** A liberação acabou (vencida, encerrada ou contrasenha trocada): some o estado e os terminais. */
  function travar() {
    bloqueado.value = true;
    estado.value = null;
    carregando.value = false;
    mudancas.value = {};
  }

  async function desbloquear(senha: string) {
    const alvo = id.value;
    if (!alvo || liberando.value) return;
    liberando.value = true;
    erroContrasenha.value = "";
    try {
      const r = (await conexao.pedir(alvo, "desbloquear", { senha })) as { liberacao: string };
      if (id.value !== alvo) return;
      conexao.liberar(alvo, r.liberacao);
      bloqueado.value = false;
      carregando.value = true;
      await pedirEstado();
    } catch (e) {
      if (id.value === alvo) erroContrasenha.value = (e as Error).message;
    } finally {
      liberando.value = false;
    }
  }

  async function bloquear() {
    const alvo = id.value;
    if (!alvo) return;
    await conexao.pedir(alvo, "bloquear").catch(() => {});
    conexao.esquecer(alvo);
    if (id.value === alvo) travar();
  }

  /** Abre o computador: pede o estado e escolhe o foco do PC. */
  function abrir(novoId: string) {
    ouvir();
    if (id.value !== novoId) {
      id.value = novoId;
      estado.value = null;
      espacoId.value = "";
      abaId.value = "";
      mudancas.value = {};
      foraDoAr.value = false;
      semServidor.value = false;
      useTemaStore().limpar();
    }
    erro.value = "";
    if (!conexao.temLiberacao(novoId)) {
      travar();
      return Promise.resolve();
    }
    bloqueado.value = false;
    carregando.value = true;
    return pedirEstado();
  }

  async function novaAba() {
    if (!espacoId.value) return;
    const alvo = id.value;
    try {
      await conexao.pedir(alvo, "aba.nova", { espaco: espacoId.value });
      if (id.value === alvo) erro.value = "";
    } catch (e) {
      if (id.value === alvo) erro.value = (e as Error).message;
    }
  }

  async function fecharAba(alvoAba: string) {
    const alvo = id.value;
    try {
      await conexao.pedir(alvo, "aba.fechar", { aba: alvoAba });
      if (id.value === alvo) erro.value = "";
    } catch (e) {
      if (id.value === alvo) erro.value = (e as Error).message;
    }
  }

  return {
    id, estado, espacoId, abaId, erro, carregando, foraDoAr, semServidor, bloqueado, erroContrasenha, liberando,
    desbloquear, bloquear,
    espacos, espaco, abas, aba, agentes, appFechado,
    precisaDeVoce, abrir, fechar, pedirEstado, escolherEspaco, escolherAbaDoEspaco, irParaAgente, novaAba, fecharAba,
  };
});
