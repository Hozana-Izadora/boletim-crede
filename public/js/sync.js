// Sincronização com o servidor: envia a fila "pendentes" e recebe o que mudou.
// Funciona em segundo plano; sem internet, as alterações esperam na fila.
import * as db from './db.js';
import { api, getSessao } from './api.js';

const LOTE = 500;
export const estado = { status: 'ok', pendentes: 0, ultima: null, erro: '' };
const ouvintes = new Set();

/** fn(estado) é chamada sempre que o estado muda */
export function aoMudarEstado(fn) {
  ouvintes.add(fn);
  fn(estado);
}

function mudar(parcial) {
  Object.assign(estado, parcial);
  ouvintes.forEach((fn) => fn(estado));
}

async function atualizarContagem() {
  mudar({ pendentes: await db.contarPendentes() });
}

let rodando = null;
let deNovo = false;

/** Sincroniza agora. Retorna { recebidos } ou lança erro (status 401 = sessão expirada). */
export function sincronizar() {
  if (rodando) { deNovo = true; return rodando; }
  rodando = executar().finally(() => {
    rodando = null;
    if (deNovo) { deNovo = false; agendar(300); }
  });
  return rodando;
}

async function executar() {
  const sessao = await getSessao();
  if (!sessao?.token || sessao.expirada) return { recebidos: 0 };
  if (!navigator.onLine) { await atualizarContagem(); mudar({ status: 'offline' }); return { recebidos: 0 }; }
  mudar({ status: 'sincronizando' });
  let recebidos = 0;
  try {
    let mais = true;
    while (mais) {
      const fila = (await db.listarPendentes()).sort((a, b) => a.seq - b.seq).slice(0, LOTE);
      const alteracoes = [];
      for (const p of fila) {
        const dados = await db.getBruto(p.store, p.id);
        if (dados) alteracoes.push({ store: p.store, id: p.id, dados, excluido: !!dados.excluido });
      }
      const desde = await db.getConfig('desde');
      const r = await api('/sync', { method: 'POST', body: { desde, alteracoes } });
      await db.removerPendentes(fila);
      recebidos += await db.aplicarDoServidor(r.mudancas);
      await db.setConfig('desde', r.agora);
      mais = fila.length === LOTE;
    }
    await atualizarContagem();
    mudar({ status: 'ok', ultima: new Date().toISOString(), erro: '' });
    if (recebidos) window.dispatchEvent(new CustomEvent('dados-sincronizados', { detail: { recebidos } }));
    return { recebidos };
  } catch (err) {
    await atualizarContagem();
    if (err.status === 401) {
      await db.setConfig('sessao', { ...(await getSessao()), expirada: true });
      mudar({ status: 'erro', erro: 'Sessão expirada' });
      window.dispatchEvent(new CustomEvent('sessao-expirada'));
    } else {
      mudar({ status: err.offline ? 'offline' : 'erro', erro: err.message });
    }
    throw err;
  }
}

let timer;
/** Agenda uma sincronização (agrupa várias gravações seguidas) */
export function agendar(ms = 2000) {
  clearTimeout(timer);
  timer = setTimeout(() => sincronizar().catch(() => {}), ms);
}

/** Liga a sincronização automática */
export function iniciar() {
  db.aoAlterar(() => { atualizarContagem(); agendar(2000); });
  window.addEventListener('online', () => agendar(500));
  window.addEventListener('offline', () => mudar({ status: 'offline' }));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') agendar(500);
  });
  setInterval(() => {
    if (document.visibilityState === 'visible') sincronizar().catch(() => {});
  }, 60_000);
  atualizarContagem();
}

/** Lista de motoristas cadastrados (guardada para uso offline) */
export async function carregarMotoristas() {
  try {
    const { motoristas } = await api('/motoristas');
    await db.setConfig('motoristas', motoristas);
    return motoristas;
  } catch {
    return (await db.getConfig('motoristas')) || [];
  }
}
