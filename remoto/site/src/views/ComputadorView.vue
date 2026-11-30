<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import BarraAbas from "../components/BarraAbas.vue";
import BarraLateral from "../components/BarraLateral.vue";
import BarraStatus from "../components/BarraStatus.vue";
import PainelDireito from "../components/painel/PainelDireito.vue";
import { BOTOES_PAINEL, type Painel } from "../components/painel/util";
import Terminal from "../components/Terminal.vue";
import Contrasenha from "../components/Contrasenha.vue";
import { useComputadorStore, type Agente } from "../stores/computador";
import { useComputadoresStore } from "../stores/computadores";

const props = defineProps<{ id: string }>();
const pc = useComputadorStore();
const computadores = useComputadoresStore();

const LIMITE_GAVETA = 900;
const largura = ref(window.innerWidth);
const estreito = computed(() => largura.value < LIMITE_GAVETA);
const gaveta = ref<"" | "lateral" | "direita">("");
const agora = ref(Date.now());
let relogio: ReturnType<typeof setInterval>;
const aoRedimensionar = () => {
  largura.value = window.innerWidth;
  if (!estreito.value) gaveta.value = "";
};

onMounted(() => {
  window.addEventListener("resize", aoRedimensionar);
  relogio = setInterval(() => (agora.value = Date.now()), 30_000);
});
onUnmounted(() => {
  window.removeEventListener("resize", aoRedimensionar);
  clearInterval(relogio);
  pc.fechar();
});

// A tela pede o estado ao abrir e de novo a cada ponte.online (o store ouve); não depende só dos avisos.
watch(() => props.id, (id) => void pc.abrir(id), { immediate: true });

const conteudo = computed(() => !pc.semServidor && !pc.foraDoAr && !pc.bloqueado && !pc.appFechado && !!pc.estado);
const nome = computed(() => computadores.lista.find((c) => c.id === props.id)?.nome ?? "Computador");
// Pasta de partida de Files e Changes: a do espaço escolhido (o estado dos terminais não traz cwd).
const pastaDoPainel = computed(() => pc.espaco?.folder ?? "");
const maquinaDoPainel = computed(() => pc.espaco?.machine ?? null);
// As máquinas do estado (nomes distintos dos espaços; null = este computador) para o seletor de Conversas.
const maquinasDoPainel = computed<Array<string | null>>(() => {
  const m = pc.estado?.maquinas;
  return Array.isArray(m) ? m.filter((x): x is string => typeof x === "string") : [];
});
const precisam = computed(() => pc.espacos.filter((e) => pc.precisaDeVoce(e.id)).map((e) => e.id));
const maquina = computed(() => {
  const m = pc.espaco?.machine;
  return m ? m[0].toUpperCase() + m.slice(1) : nome.value;
});

// Os terminais da aba escolhida: lado a lado no desktop; no celular, um por vez, com seletor.
// Cada um abre o seu fluxo ao montar e fecha ao sair (trocar de aba, de espaço ou de tela).
const terminais = computed(() => pc.aba?.terminals ?? []);
const terminalEscolhido = ref("");
const visiveis = computed(() => {
  if (!estreito.value) return terminais.value;
  const t = terminais.value.find((x) => x.terminal === terminalEscolhido.value) ?? terminais.value[0];
  return t ? [t] : [];
});
const tituloDo = (t: { terminal: string; name?: string | null; app?: string | null }) => t.name || t.app || t.terminal;

// Painel direito: clicar no botão ativo fecha, clicar noutro abre nele, como na barra de abas do herdr-app.
// Na gaveta do celular, clicar no ativo fecha a gaveta.
const painel = ref<Painel | "">("files");
function alternarPainel(id: Painel) {
  painel.value = painel.value === id ? "" : id;
}
function escolherNaGaveta(id: Painel) {
  if (painel.value === id) gaveta.value = "";
  else painel.value = id;
}

// Tamanho da fonte da interface (lateral, abas, painel direito, barra de status); o terminal tem o zoom dele.
// Fica lembrado neste navegador; sem localStorage (modo privado) vale só nesta visita.
const CHAVE_FONTE = "herdr-remoto.fonte";
const ESCALA_MIN = 0.8;
const ESCALA_MAX = 1.6;
const lerEscala = () => {
  try {
    const v = Number(localStorage.getItem(CHAVE_FONTE));
    return v >= ESCALA_MIN && v <= ESCALA_MAX ? v : 1;
  } catch {
    return 1;
  }
};
const escala = ref(lerEscala());
function mudarFonte(delta: number) {
  escala.value = delta === 0 ? 1 : Math.round(Math.min(ESCALA_MAX, Math.max(ESCALA_MIN, escala.value + delta)) * 10) / 10;
  try {
    if (escala.value === 1) localStorage.removeItem(CHAVE_FONTE);
    else localStorage.setItem(CHAVE_FONTE, String(escala.value));
  } catch {}
}
const zoomUi = computed(() => ({ style: escala.value === 1 ? {} : { zoom: String(escala.value) }, "data-escala": String(escala.value) }));

// Barra lateral minimizada (só ícones, como o mod do herdr-app); lembrada neste navegador.
const CHAVE_LATERAL = "herdr-remoto.lateral";
const lateralMinima = ref((() => {
  try {
    return localStorage.getItem(CHAVE_LATERAL) === "minima";
  } catch {
    return false;
  }
})());
function alternarLateral() {
  lateralMinima.value = !lateralMinima.value;
  try {
    if (lateralMinima.value) localStorage.setItem(CHAVE_LATERAL, "minima");
    else localStorage.removeItem(CHAVE_LATERAL);
  } catch {}
}

function escolherEspaco(id: string) {
  pc.escolherEspaco(id);
  gaveta.value = "";
}
function escolherAgente(a: Agente) {
  pc.irParaAgente(a);
  gaveta.value = "";
}
</script>

<template>
  <div class="tela">
    <header class="topo">
      <button v-if="estreito && conteudo" class="gaveta-botao" data-abrir-gaveta="lateral" title="Spaces e Agents" aria-label="Abrir Spaces e Agents" @click="gaveta = 'lateral'">☰</button>
      <RouterLink to="/">Computadores</RouterLink>
      <strong>{{ nome }}</strong>
      <span class="fonte" :class="{ direita: !(estreito && conteudo) }" aria-label="Tamanho da fonte">
        <button v-if="!pc.bloqueado && pc.estado" data-bloquear title="Bloquear este computador" aria-label="Bloquear este computador" @click="pc.bloquear()">🔒</button>
        <button data-fonte-menos title="Diminuir a fonte" aria-label="Diminuir a fonte" @click="mudarFonte(-0.1)">A−</button>
        <button data-fonte-valor title="Voltar a 100%" @click="mudarFonte(0)">{{ Math.round(escala * 100) }}%</button>
        <button data-fonte-mais title="Aumentar a fonte" aria-label="Aumentar a fonte" @click="mudarFonte(0.1)">A+</button>
      </span>
      <button v-if="estreito && conteudo" class="gaveta-botao direita" data-abrir-gaveta="direita" title="Painel" aria-label="Abrir painel" @click="gaveta = 'direita'">▤</button>
    </header>

    <main v-if="pc.semServidor" class="aviso">Sem conexão com o servidor.</main>
    <main v-else-if="pc.foraDoAr" class="aviso">Computador fora do ar.</main>
    <Contrasenha v-else-if="pc.bloqueado" :erro="pc.erroContrasenha" :ocupado="pc.liberando" @enviar="pc.desbloquear" />
    <main v-else-if="pc.appFechado" class="aviso">herdr-app fechado no PC</main>
    <main v-else-if="!pc.estado" class="aviso">{{ pc.erro || "Carregando..." }}</main>
    <template v-else>
      <div class="corpo">
        <BarraLateral
          v-if="!estreito"
          v-bind="zoomUi"
          class="lateral"
          :class="{ minima: lateralMinima }"
          :minima="lateralMinima"
          @minimizar="alternarLateral"
          :espacos="pc.espacos"
          :ativo="pc.espacoId"
          :precisam="precisam"
          :agentes="pc.agentes"
          :agora="agora"
          @espaco="escolherEspaco"
          @agente="escolherAgente"
        />
        <section class="centro">
          <div class="linha-abas" v-bind="zoomUi">
            <BarraAbas
              class="abas"
              :abas="pc.abas"
              :ativa="pc.abaId"
              @escolher="pc.escolherAbaDoEspaco"
              @nova="pc.novaAba"
              @fechar="pc.fecharAba"
            />
            <nav v-if="!estreito" class="seletor-painel" aria-label="Painel direito">
              <button
                v-for="b in BOTOES_PAINEL"
                :key="b.id"
                :data-painel="b.id"
                :data-ativo="String(painel === b.id)"
                :class="{ ativo: painel === b.id }"
                @click="alternarPainel(b.id)"
              >
                {{ b.rotulo }}
              </button>
            </nav>
          </div>
          <nav v-if="estreito && terminais.length > 1" class="seletor" aria-label="Terminais da aba">
            <button
              v-for="t in terminais"
              :key="t.terminal"
              :data-escolher-terminal="t.terminal"
              :data-ativo="String(t.terminal === visiveis[0]?.terminal)"
              :class="{ ativo: t.terminal === visiveis[0]?.terminal }"
              @click="terminalEscolhido = t.terminal"
            >
              {{ tituloDo(t) }}
            </button>
          </nav>
          <div class="terminais" data-area-terminais>
            <Terminal
              v-for="t in visiveis"
              :key="`${props.id}|${t.terminal}`"
              :computador="props.id"
              :terminal="t.terminal"
              :titulo="tituloDo(t)"
              :tema="pc.estado?.tema"
            />
            <p v-if="!terminais.length" class="vazio">Nenhum terminal nesta aba.</p>
          </div>
          <p v-if="pc.erro" class="erro">{{ pc.erro }}</p>
        </section>
        <aside v-if="!estreito && painel" class="painel-direito" data-painel-direito v-bind="zoomUi">
          <PainelDireito :computador="props.id" :maquina="maquinaDoPainel" :pasta="pastaDoPainel" :maquinas="maquinasDoPainel" :painel="painel" />
        </aside>
      </div>
      <BarraStatus v-bind="zoomUi" :maquina="maquina" :branch="pc.espaco?.branch" :agentes="pc.agentes.length" />

      <template v-if="estreito && gaveta">
        <div class="cortina" @click="gaveta = ''"></div>
        <div class="gaveta" :class="gaveta" v-bind="zoomUi">
          <button class="fechar" data-fechar-gaveta title="Fechar" aria-label="Fechar gaveta" @click="gaveta = ''">×</button>
          <BarraLateral
            v-if="gaveta === 'lateral'"
            :espacos="pc.espacos"
            :ativo="pc.espacoId"
            :precisam="precisam"
            :agentes="pc.agentes"
            :agora="agora"
            @espaco="escolherEspaco"
            @agente="escolherAgente"
          />
          <div v-else class="painel-direito" data-painel-direito>
            <PainelDireito
              :computador="props.id"
              :maquina="maquinaDoPainel"
              :pasta="pastaDoPainel"
              :maquinas="maquinasDoPainel"
              :painel="painel || 'files'"
              seletor
              @escolher="escolherNaGaveta"
            />
          </div>
        </div>
      </template>
    </template>
  </div>
</template>

<style scoped>
.tela { display: flex; flex-direction: column; height: 100%; }
.topo { display: flex; align-items: center; gap: 12px; padding: 6px 12px; background: var(--chrome); border-bottom: 1px solid var(--border); }
.topo a { color: var(--muted); text-decoration: none; }
.gaveta-botao { border: 0; background: none; cursor: pointer; font-size: 16px; }
.direita { margin-left: auto; }
.fonte { display: flex; align-items: center; gap: 2px; }
.fonte + .gaveta-botao.direita { margin-left: 4px; }
.fonte button { border: 0; background: none; cursor: pointer; padding: 2px 6px; border-radius: 6px; color: var(--muted); font-size: 12px; }
.fonte button:hover { background: var(--hover); color: var(--foreground); }
.aviso { flex: 1; display: grid; place-items: center; color: var(--muted); font-size: 16px; }
.corpo { flex: 1; min-height: 0; display: flex; }
.lateral { width: 260px; flex: none; border-right: 1px solid var(--border); }
.lateral.minima { width: 48px; }
.centro { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.linha-abas { display: flex; align-items: stretch; background: var(--chrome); border-bottom: 1px solid var(--border); }
.linha-abas .abas { flex: 1; min-width: 0; border-bottom: 0; }
.seletor-painel { display: flex; align-items: center; gap: 2px; padding: 4px 8px; flex: none; }
.seletor-painel button { border: 0; background: none; cursor: pointer; padding: 4px 8px; border-radius: 6px; white-space: nowrap; color: var(--muted); }
.seletor-painel button:hover { background: var(--hover); }
.seletor-painel button.ativo { background: var(--selected); color: var(--foreground); }
.terminais { flex: 1; min-height: 0; display: flex; background: var(--background); }
.terminais > * + * { border-left: 1px solid var(--border); }
.vazio { margin: auto; color: var(--muted); }
.seletor { display: flex; gap: 2px; padding: 4px 8px; overflow-x: auto; background: var(--chrome); border-bottom: 1px solid var(--border); }
.seletor button { border: 0; background: none; cursor: pointer; padding: 4px 8px; border-radius: 6px; white-space: nowrap; color: var(--muted); }
.seletor button.ativo { background: var(--selected); color: var(--foreground); }
.painel-direito { width: 320px; flex: none; border-left: 1px solid var(--border); background: var(--chrome); }
.erro { margin: 0; padding: 4px 12px; color: var(--blocked); }
.cortina { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.5); }
.gaveta { position: fixed; top: 0; bottom: 0; width: min(85vw, 320px); background: var(--chrome); z-index: 1; overflow-y: auto; }
.gaveta.lateral { left: 0; }
.gaveta.direita { right: 0; }
.gaveta .painel-direito { width: 100%; border: 0; height: 100%; }
.fechar { position: absolute; top: 4px; right: 8px; border: 0; background: none; cursor: pointer; font-size: 18px; z-index: 2; }
</style>
