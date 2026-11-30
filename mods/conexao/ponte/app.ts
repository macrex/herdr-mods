// Estado da janela do herdr-app (espaços, abas, terminais, foco) e ações de aba.
// Tudo passa pela CLI `herdr-app`: `ls` lê o estado, `do tab.new|tab.close` age.
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { maquinasReais, type Maquinas } from "./maquina.ts";
import { aoConectar as aoConectarServidor, avisar as avisarServidor, registrar } from "./despacho.ts";

// Executa `herdr-app <args>` e devolve o stdout; rejeita se o comando falhar.
export type Executor = (args: string[]) => Promise<string>;

export const executorReal: Executor = (args) =>
  new Promise((ok, falha) => {
    execFile("herdr-app", args, { maxBuffer: 16 * 1024 * 1024, windowsHide: true, timeout: 10_000 }, (erro, saida, saidaErro) => {
      if (erro) falha(new Error(saidaErro.trim() || saida.trim() || erro.message));
      else ok(saida);
    });
  });

export const CAMINHO_TEMA = join(homedir(), ".config", "herdr-app", "data", "conexao", "tema.json");

export const CAMINHO_CORES = join(homedir(), ".config", "herdr-app", "shared.json");
const VALIDADE_BRANCH_MS = 15_000;
const PRAZO_BRANCH_MS = 5_000;
const VALIDADE_CORES_MS = 2_000;

export type Estado = {
  herdrApp: "aberto" | "fechado";
  espacos: any[];
  recentes: any[];
  foco: { espaco: string; aba: string | null } | null;
  maquinas: (string | null)[];
  tema: unknown;
};

type Opcoes = {
  exec?: Executor;
  caminhoTema?: string;
  caminhoCores?: string; // shared.json do herdr-app (chave "space.colors")
  maquinas?: Maquinas; // roda o git local ou, com `on`, pelo core
  agora?: () => number;
  avisar?: (evento: string, dados: unknown) => void;
  aoConectar?: (fn: () => void) => void;
};

export function criarApp({ exec = executorReal, caminhoTema = CAMINHO_TEMA, caminhoCores = CAMINHO_CORES, maquinas = maquinasReais, agora = Date.now, avisar = avisarServidor, aoConectar = aoConectarServidor }: Opcoes = {}) {
  let ultimo: string | null = null;
  // Uma falha isolada do `ls` (timeout, JSON ruim) não fecha: só a segunda seguida.
  let anterior: Estado | null = null;
  let falhas = 0;

  async function lerTema(): Promise<unknown> {
    try {
      return JSON.parse(await readFile(caminhoTema, "utf8"));
    } catch {
      return null; // ainda não escrito pelo mod (ou ilegível)
    }
  }

  // Cores dos espaços: relê no máximo a cada 2 s; JSON inválido (arquivo sendo escrito) mantém a última boa.
  let cores: Record<string, string> = {};
  let lidoEm = -Infinity;
  async function lerCores(): Promise<Record<string, string>> {
    if (agora() - lidoEm < VALIDADE_CORES_MS) return cores;
    lidoEm = agora();
    try {
      const c = JSON.parse(await readFile(caminhoCores, "utf8"))?.["space.colors"];
      cores = {};
      if (c && typeof c === "object") for (const [id, v] of Object.entries(c)) if (typeof v === "string") cores[id] = v;
    } catch {} // ausente ou ilegível: fica a última leitura
    return cores;
  }

  // Branch atual da pasta do espaço, sem nunca atrasar o estado: devolve o valor em cache (ou null se
  // ainda não houve) e atualiza em segundo plano quando passou de 15 s; o próximo ciclo vê o novo valor.
  // Erro e prazo estourado (5 s) viram null. Uma busca por chave de cada vez.
  const branches = new Map<string, { em: number; valor: string | null; busca: Promise<void> | null }>();
  function branchDe(maquina: string | null, pasta: string | null | undefined): string | null {
    if (!pasta) return null;
    const chave = `${maquina ?? ""}|${pasta}`;
    let c = branches.get(chave);
    if (!c) branches.set(chave, (c = { em: -Infinity, valor: null, busca: null }));
    if (!c.busca && agora() - c.em >= VALIDADE_BRANCH_MS) {
      const entrada = c;
      let prazo: NodeJS.Timeout;
      const limite = new Promise<null>((ok) => { prazo = setTimeout(() => ok(null), PRAZO_BRANCH_MS); });
      const busca = maquinas
        .exec(maquina, ["git", "-C", pasta, "branch", "--show-current"], { timeout: 5 })
        .then((r) => (r.code === 0 ? r.stdout.trim() || null : null), () => null);
      entrada.busca = Promise.race([busca, limite]).then((v) => {
        clearTimeout(prazo);
        entrada.valor = v;
        entrada.em = agora();
        entrada.busca = null;
      });
    }
    return c.valor;
  }
  // Quando o status de cada terminal mudou, visto por este processo (o mesmo que o mod agents faz no app):
  // a página mostra o tempo a partir daqui, e não do momento em que ela abriu.
  let mudancas = new Map<string, { status: string; desde: number }>();
  let novas = new Map<string, { status: string; desde: number }>(); // as deste ciclo; as que sumiram caem
  function comDesde(e: any): any {
    const visto = new Map<string, { status: string; desde: number }>();
    const tabs = (e.tabs ?? []).map((aba: any) => ({
      ...aba,
      terminals: (aba.terminals ?? []).map((t: any) => {
        const chave = `${e.machine ?? ""}/${t.terminal}`;
        const status = [t.status, ...(t.sub_agents ?? []).map((k: any) => k?.status)].join(",");
        const antes = mudancas.get(chave);
        const m = antes?.status === status ? antes : { status, desde: agora() };
        visto.set(chave, m);
        return { ...t, desde: m.desde };
      }),
    }));
    for (const [k, v] of visto) novas.set(k, v);
    return { ...e, tabs };
  }

  const esperarBranches = async () => { await Promise.all([...branches.values()].map((c) => c.busca)); };

  async function estado(): Promise<Estado> {
    const tema = await lerTema();
    let ls: any;
    try {
      ls = JSON.parse(await exec(["ls"]));
    } catch {
      falhas++;
      if (anterior && falhas < 2) return { ...anterior, tema };
      return { herdrApp: "fechado", espacos: [], recentes: [], foco: null, maquinas: [], tema };
    }
    const coresAgora = await lerCores();
    novas = new Map();
    const espacos: any[] = (ls.spaces ?? []).map((e: any) => ({ ...comDesde(e), branch: branchDe(e.machine ?? null, e.folder), cor: coresAgora[e.id] ?? null }));
    mudancas = novas;
    const ativo = espacos.find((e) => e.active);
    const aba = ativo?.tabs?.find((t: any) => t.active);
    const maquinas: (string | null)[] = [];
    for (const e of espacos) {
      const m = e.machine ?? null;
      if (!maquinas.includes(m)) maquinas.push(m);
    }
    falhas = 0;
    anterior = {
      herdrApp: "aberto",
      espacos,
      recentes: ls.recent ?? [],
      foco: ativo ? { espaco: ativo.id, aba: aba?.id ?? null } : null,
      maquinas,
      tema,
    };
    return anterior;
  }

  // Relê o estado e avisa só se mudou.
  async function atualizar(): Promise<Estado> {
    const e = await estado();
    const texto = JSON.stringify(e);
    if (texto !== ultimo) {
      ultimo = texto;
      // Só o "mudou", sem o estado: o aviso chega a todo navegador do dono, inclusive a um sem liberação.
      // A página liberada pede o estado em seguida; herdrApp serve à lista de computadores.
      avisar("estado.mudou", { herdrApp: e.herdrApp });
    }
    return e;
  }

  // focus=false: a aba nasce no fim do espaço sem mudar o que o PC está mostrando.
  async function abaNova({ espaco }: { espaco: string }) {
    if (!espaco) throw new Error("Falta o espaço");
    await exec(["do", "tab.new", "--space", espaco, "--focus", "false"]);
    await atualizar();
    return {};
  }

  async function abaFechar({ aba }: { aba: string }) {
    if (!aba) throw new Error("Falta a aba");
    await exec(["do", "tab.close", "--id", aba, "--confirmed", "true"]);
    await atualizar();
    return {};
  }

  // Reconectou ao servidor: o que foi avisado sem conexão se perdeu, então reenvia o estado atual.
  aoConectar(() => {
    ultimo = null;
    atualizar().catch(() => {});
  });

  function iniciarLaco(intervaloMs = 2000): () => void {
    let parado = false;
    let timer: NodeJS.Timeout;
    const volta = async () => {
      try { await atualizar(); } catch {}
      if (!parado) timer = setTimeout(volta, intervaloMs);
    };
    timer = setTimeout(volta, 0);
    return () => { parado = true; clearTimeout(timer); };
  }

  return { estado, esperarBranches, atualizar, abaNova, abaFechar, iniciarLaco };
}

export function registrarMetodosApp() {
  const app = criarApp();
  registrar("estado", () => app.atualizar());
  registrar("aba.nova", (p) => app.abaNova(p));
  registrar("aba.fechar", (p) => app.abaFechar(p));
  return app.iniciarLaco();
}
