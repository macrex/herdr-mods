<script setup lang="ts">
// Conversas: as conversas do Claude por pasta, como o mod `conversas` do herdr-app (pesquisa, páginas de duas
// por pasta, últimas falas, renomear e retomar). Quem age no PC é a ponte; aqui só se pede.
import { computed, ref, watch } from "vue";
import { conexao } from "../../api/conexao";
import { nomeDaMaquina, nomeDe, plano, quando, quandoIso, tamanho } from "./util";

type Conversa = { id: string; cwd: string; titulo: string; quando: number; arquivo: string; agente?: string };
type Grupo = { cwd: string; tamanho: number; conversas: Conversa[] };
type Fala = { papel: string; texto: string; quando: string };

const POR_PAGINA = 2;

const props = defineProps<{ computador: string; maquina: string | null; pasta?: string; maquinas?: Array<string | null> }>();

// A máquina das conversas começa na do espaço escolhido; trocar é escolha local do painel.
const maquinaAtual = ref<string | null>(props.maquina);
const opcoes = computed(() => {
  const extra = (props.maquinas ?? []).filter((m): m is string => typeof m === "string" && m !== "");
  return [null, ...new Set([...extra, ...(props.maquina ? [props.maquina] : [])])];
});
function trocarMaquina(m: string | null) {
  if (m !== maquinaAtual.value) maquinaAtual.value = m;
}

const grupos = ref<Grupo[]>([]);
const filtro = ref("");
const abertos = ref(new Set<string>());
const paginas = ref<Record<string, number>>({});
const carregando = ref(false);
const erro = ref("");
const aviso = ref("");
let vez = 0;
let abrirPendente = true; // abrir a pasta do espaço só na primeira leitura de cada máquina, não a cada ↻

const norm = (p: string) => p.replace(/[\\/]+$/, "").replace(/\//g, "\\").toLowerCase();

/** Abre a pasta do espaço em uso, a mais funda que contém a pasta dele. */
function abrirDaPasta() {
  const alvo = props.pasta ? norm(props.pasta) : "";
  const meu = grupos.value
    .filter((g) => alvo && (alvo === norm(g.cwd) || alvo.startsWith(norm(g.cwd) + "\\")))
    .reduce<Grupo | null>((a, g) => (!a || g.cwd.length > a.cwd.length ? g : a), null);
  if (meu) abertos.value = new Set([...abertos.value, meu.cwd]);
}

async function carregar() {
  const minha = ++vez;
  erro.value = "";
  carregando.value = true;
  try {
    const r = (await conexao.pedir(props.computador, "conversas.listar", { maquina: maquinaAtual.value })) as Grupo[];
    if (minha !== vez) return;
    grupos.value = Array.isArray(r) ? r : [];
    if (abrirPendente) {
      abrirPendente = false;
      abrirDaPasta();
    }
  } catch (e) {
    if (minha === vez) erro.value = (e as Error).message;
  } finally {
    if (minha === vez) carregando.value = false;
  }
}
const termos = computed(() => plano(filtro.value).split(/\s+/).filter(Boolean));
const filtrando = computed(() => termos.value.length > 0);
// Com pesquisa, cada pasta mostra todas as conversas que batem (título, nome da pasta e ID), aberta e sem páginas.
const visiveis = computed(() => {
  if (!filtrando.value) return grupos.value;
  return grupos.value
    .map((g) => ({
      ...g,
      conversas: g.conversas.filter((c) => {
        const alvo = plano(`${c.titulo} ${nomeDe(g.cwd)} ${c.id}`);
        return termos.value.every((x) => alvo.includes(x));
      }),
    }))
    .filter((g) => g.conversas.length);
});
const total = computed(() => visiveis.value.reduce((n, g) => n + g.conversas.length, 0));

const estaAberto = (g: Grupo) => filtrando.value || abertos.value.has(g.cwd);
const totalPaginas = (g: Grupo) => (filtrando.value ? 1 : Math.max(1, Math.ceil(g.conversas.length / POR_PAGINA)));
const paginaDe = (g: Grupo) => (filtrando.value ? 0 : Math.min(paginas.value[g.cwd] ?? 0, totalPaginas(g) - 1));
const daPagina = (g: Grupo) => (filtrando.value ? g.conversas : g.conversas.slice(paginaDe(g) * POR_PAGINA, (paginaDe(g) + 1) * POR_PAGINA));

function alternar(g: Grupo) {
  const novo = new Set(abertos.value);
  if (!novo.delete(g.cwd)) novo.add(g.cwd);
  abertos.value = novo;
}
function mudarPagina(g: Grupo, d: number) {
  paginas.value = { ...paginas.value, [g.cwd]: Math.max(0, Math.min(totalPaginas(g) - 1, paginaDe(g) + d)) };
}
function todas(abrir: boolean) {
  abertos.value = abrir ? new Set(grupos.value.map((g) => g.cwd)) : new Set();
}

// Retomar abre uma aba em segundo plano no PC (a ponte usa tab.new com focus:false).
const retomando = ref(new Set<string>());
async function retomar(c: Conversa) {
  if (retomando.value.has(c.id)) return;
  retomando.value = new Set([...retomando.value, c.id]);
  aviso.value = "";
  erro.value = "";
  try {
    await conexao.pedir(props.computador, "conversas.retomar", { maquina: maquinaAtual.value, id: c.id, cwd: c.cwd, titulo: c.titulo, agente: c.agente });
    aviso.value = `Conversa aberta em segundo plano no PC: ${c.titulo}`;
  } catch (e) {
    erro.value = (e as Error).message;
  } finally {
    const novo = new Set(retomando.value);
    novo.delete(c.id);
    retomando.value = novo;
  }
}

// Renomear: um campo só, para a conversa cujo lápis foi clicado.
const editando = ref("");
const novoNome = ref("");
function editar(c: Conversa) {
  editando.value = c.id;
  novoNome.value = c.titulo;
}
async function renomear(c: Conversa) {
  const nome = novoNome.value.trim();
  editando.value = "";
  if (!nome || nome === c.titulo) return;
  try {
    await conexao.pedir(props.computador, "conversas.renomear", { maquina: maquinaAtual.value, id: c.id, nome });
    c.titulo = nome;
  } catch (e) {
    erro.value = (e as Error).message;
  }
}

// Últimas falas, em diálogo próprio.
const dialogo = ref<{ conversa: Conversa; falas: Fala[] | null; erro: string } | null>(null);
let vezFalas = 0;
async function verFalas(c: Conversa) {
  const minha = ++vezFalas;
  dialogo.value = { conversa: c, falas: null, erro: "" };
  try {
    const r = (await conexao.pedir(props.computador, "conversas.ultimas", { maquina: maquinaAtual.value, id: c.id })) as Fala[];
    if (minha === vezFalas) dialogo.value = { conversa: c, falas: Array.isArray(r) ? r : [], erro: "" };
  } catch (e) {
    if (minha === vezFalas) dialogo.value = { conversa: c, falas: null, erro: (e as Error).message };
  }
}

watch(() => props.maquina, (m) => (maquinaAtual.value = m));
watch(() => [props.computador, maquinaAtual.value], () => {
  grupos.value = [];
  abertos.value = new Set();
  paginas.value = {};
  filtro.value = "";
  editando.value = "";
  dialogo.value = null;
  aviso.value = "";
  erro.value = "";
  abrirPendente = true;
  void carregar();
}, { immediate: true });
// Trocar de espaço abre a pasta do novo (sem fechar o que a pessoa abriu).
watch(() => props.pasta, () => abrirDaPasta());
</script>

<template>
  <div class="conversas">
    <div class="topo">
      <strong>Conversas</strong>
      <span class="contagem">{{ total }}</span>
      <span class="espaco"></span>
      <button data-abrir-todas title="Expandir todas" aria-label="Expandir todas" @click="todas(true)">▾</button>
      <button data-fechar-todas title="Recolher todas" aria-label="Recolher todas" @click="todas(false)">▸</button>
      <button data-atualizar title="Atualizar" aria-label="Atualizar" @click="carregar">{{ carregando ? "…" : "↻" }}</button>
    </div>
    <nav v-if="opcoes.length > 1" class="maquinas" aria-label="Máquina das conversas">
      <button
        v-for="m in opcoes"
        :key="m ?? ''"
        :data-maquina="m ?? ''"
        :class="{ ativo: m === maquinaAtual }"
        @click="trocarMaquina(m)"
      >
        {{ nomeDaMaquina(m) }}
      </button>
    </nav>
    <input v-model="filtro" class="busca" type="search" placeholder="Pesquisar por título, pasta ou ID" aria-label="Pesquisar conversas" />
    <p v-if="erro" class="erro">{{ erro }}</p>
    <p v-if="aviso" class="aviso">{{ aviso }}</p>
    <p v-if="!carregando && !visiveis.length && !erro" class="vazio">{{ filtrando ? "Nenhuma conversa bate com a pesquisa." : "Nenhuma conversa." }}</p>

    <div class="lista">
      <section v-for="g in visiveis" :key="g.cwd" class="grupo">
        <div class="cabecalho">
          <button class="nome-grupo" :data-grupo="g.cwd" :title="g.cwd" @click="alternar(g)">
            <span class="seta">{{ estaAberto(g) ? "▾" : "▸" }}</span>
            <span class="pasta">{{ nomeDe(g.cwd) }}</span>
          </button>
          <span v-if="estaAberto(g) && totalPaginas(g) > 1" class="paginas">
            <button data-pagina-anterior :disabled="paginaDe(g) === 0" aria-label="Página anterior" @click="mudarPagina(g, -1)">‹</button>
            {{ paginaDe(g) + 1 }}/{{ totalPaginas(g) }}
            <button data-pagina-seguinte :disabled="paginaDe(g) >= totalPaginas(g) - 1" aria-label="Próxima página" @click="mudarPagina(g, 1)">›</button>
          </span>
          <span v-if="g.tamanho > 0" class="tamanho">{{ tamanho(g.tamanho) }}</span>
          <span class="contagem">{{ g.conversas.length }}</span>
        </div>
        <template v-if="estaAberto(g)">
          <article v-for="c in daPagina(g)" :key="c.id" class="conversa" :data-conversa="c.id">
            <div class="linha-titulo">
              <input
                v-if="editando === c.id"
                v-model="novoNome"
                class="renomear"
                data-renomear-campo
                aria-label="Nome da conversa"
                @keydown.enter="renomear(c)"
                @keydown.esc="editando = ''"
                @blur="editando = ''"
              />
              <button v-else class="titulo" :data-retomar="c.id" :disabled="retomando.has(c.id)" :title="`Retomar no PC: ${c.titulo}`" @click="retomar(c)">{{ c.titulo }}</button>
              <button class="acao" :data-falas="c.id" title="Últimas falas" aria-label="Últimas falas" @click="verFalas(c)">👁</button>
              <button class="acao" :data-editar="c.id" title="Renomear" aria-label="Renomear" @click="editar(c)">✎</button>
            </div>
            <div class="meta">{{ quando(c.quando) }} · {{ c.id }}</div>
          </article>
        </template>
      </section>
    </div>

    <div v-if="dialogo" class="dialogo" role="dialog" aria-label="Últimas falas" data-dialogo-falas>
      <header>
        <strong>{{ dialogo.conversa.titulo }}</strong>
        <button data-fechar-dialogo title="Fechar" aria-label="Fechar" @click="dialogo = null">×</button>
      </header>
      <p v-if="dialogo.erro" class="erro">{{ dialogo.erro }}</p>
      <p v-else-if="!dialogo.falas" class="vazio">Carregando...</p>
      <p v-else-if="!dialogo.falas.length" class="vazio">Sem falas.</p>
      <div v-else class="falas">
        <div v-for="(f, i) in dialogo.falas" :key="i" class="fala" :class="f.papel">
          <div class="quem">{{ f.papel === "user" ? "Você" : "Claude" }} <span>{{ quandoIso(f.quando) }}</span></div>
          <div class="texto">{{ f.texto }}</div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.conversas { position: relative; display: flex; flex-direction: column; height: 100%; min-height: 0; }
.topo { display: flex; align-items: center; gap: 6px; padding: 8px 10px; }
.espaco { flex: 1; }
.contagem { border: 1px solid var(--border); border-radius: 4px; padding: 0 5px; font-size: 10px; color: var(--muted); }
button { border: 0; background: none; cursor: pointer; color: var(--muted); font: inherit; }
button:hover:not(:disabled) { color: var(--foreground); }
button:disabled { color: var(--border); cursor: default; }
.maquinas { display: flex; gap: 2px; padding: 0 10px 6px; flex-wrap: wrap; }
.maquinas button { padding: 2px 8px; border-radius: 6px; }
.maquinas button.ativo { background: var(--selected); color: var(--foreground); }
.busca { margin: 0 10px 6px; padding: 5px 8px; border: 1px solid var(--border); border-radius: 6px; background: var(--background); color: var(--foreground); font: inherit; }
.erro { margin: 0; padding: 4px 10px; color: var(--blocked); }
.aviso { margin: 0; padding: 4px 10px; color: var(--done); }
.vazio { margin: 0; padding: 8px 10px; color: var(--muted); }
.lista { flex: 1; min-height: 0; overflow: auto; padding: 0 8px 8px; }
.cabecalho { display: flex; align-items: center; gap: 6px; margin-top: 8px; padding: 0 8px; height: 30px; border: 1px solid var(--border); border-radius: 7px; background: var(--raised); font-weight: 600; font-size: 12.5px; }
.nome-grupo { display: flex; flex: 1; min-width: 0; align-items: center; gap: 6px; text-align: left; color: var(--foreground); font-weight: 600; }
.pasta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.seta { width: 12px; color: var(--muted); }
.paginas { display: flex; align-items: center; gap: 2px; font-size: 11px; color: var(--muted); font-weight: 500; }
.tamanho { font-size: 10.5px; color: var(--dim); font-weight: 400; }
.conversa { padding: 5px 8px; border-radius: 6px; }
.conversa:hover { background: var(--hover); }
.linha-titulo { display: flex; align-items: center; gap: 4px; }
.titulo { flex: 1; min-width: 0; text-align: left; color: var(--foreground); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.renomear { flex: 1; min-width: 0; padding: 2px 6px; border: 1px solid var(--accent); border-radius: 5px; background: var(--background); color: var(--foreground); font: inherit; }
.meta { font-size: 10.5px; color: var(--dim); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dialogo { position: absolute; inset: 0; display: flex; flex-direction: column; background: var(--popover); z-index: 3; }
.dialogo header { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 10px; border-bottom: 1px solid var(--border); }
.dialogo header strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.falas { flex: 1; min-height: 0; overflow: auto; padding: 8px; display: flex; flex-direction: column; gap: 6px; }
.fala { padding: 8px; border: 1px solid var(--border); border-radius: 8px; background: var(--background); }
.fala.user { background: var(--raised); }
.quem { font-size: 11px; font-weight: 600; margin-bottom: 4px; }
.quem span { color: var(--dim); font-weight: 400; }
.texto { white-space: pre-wrap; overflow-wrap: anywhere; font-size: 12.5px; user-select: text; }
</style>
