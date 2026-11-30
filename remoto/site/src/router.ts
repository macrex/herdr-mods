import { createRouter, createWebHistory } from "vue-router";
import ComputadoresView from "./views/ComputadoresView.vue";
import ComputadorView from "./views/ComputadorView.vue";

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: "/", component: ComputadoresView },
    { path: "/c/:id", component: ComputadorView, props: true },
  ],
});
