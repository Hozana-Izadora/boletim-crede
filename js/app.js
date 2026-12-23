// Inicialização, roteamento por hash, primeiro acesso, modais e service worker
import * as db from './db.js';
import { esc, toast } from './utils.js';
import { camposVeiculo, lerCampos, salvarVeiculo } from './veiculos.js';

export const VERSAO = '1.1.0';

const view = document.getElementById('view');
const modal = document.getElementById('modal');

// ---------- Navegação ----------
let passos = 0;          // quantas navegações internas aconteceram (para "voltar")
let ignorarContagem = false;

export function navegar(hash, substituir = false) {
  if (substituir) {
    ignorarContagem = true;
    location.replace(hash);
  } else {
    location.hash = hash;
  }
}

export function voltar() {
  if (passos > 0) history.back();
  else navegar('#/home', true);
}

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '') || 'home';
  const [caminho, query = ''] = raw.split('?');
  const partes = caminho.split('/').filter(Boolean);
  return { rota: partes[0] || 'home', arg: partes[1], arg2: partes[2], params: new URLSearchParams(query) };
}

async function rotear() {
  fecharModal();
  const [perfil, veiculos] = await Promise.all([db.getPerfil(), db.getVeiculos()]);
  if (!perfil || !perfil.nome || !veiculos.length) {
    document.body.classList.add('sem-nav');
    return renderBoasVindas(perfil);
  }
  document.body.classList.remove('sem-nav');

  const { rota, arg, arg2, params } = parseHash();
  document.querySelectorAll('.nav a').forEach((a) => {
    const ativo = a.dataset.rota === rota && !(rota === 'viagem' && arg !== 'nova');
    a.classList.toggle('ativo', ativo);
  });

  try {
    switch (rota) {
      case 'viagem': (await import('./views/viagem.js')).render(view, arg || 'nova', params); break;
      case 'mes': (await import('./views/mes.js')).render(view, arg, arg2); break;
      case 'config': (await import('./views/config.js')).render(view); break;
      default: (await import('./views/home.js')).render(view);
    }
  } catch (err) {
    console.error(err);
    view.innerHTML = '<p class="vazio">Ocorreu um erro. Tente novamente.</p>';
  }
  window.scrollTo(0, 0);
}

window.addEventListener('hashchange', () => {
  if (ignorarContagem) ignorarContagem = false;
  else passos++;
  rotear();
});

// ---------- Primeiro acesso ----------
function renderBoasVindas(perfil) {
  const temNome = !!perfil?.nome;
  view.innerHTML = `
    <div class="boas-vindas">
      <img class="logo" src="img/logo-crede18.jpg" alt="CREDE 18 Crato">
      <h1>Boletim Diário de Tráfego</h1>
      <p class="sub">${temNome
        ? `Olá, ${esc(perfil.nome.split(' ')[0])}! Cadastre o veículo que você dirige.`
        : 'Registre suas viagens, acompanhe a quilometragem e gere o boletim do mês em PDF.'}</p>
      <form class="card" id="fBoasVindas" novalidate autocomplete="off">
        ${temNome ? '' : `
          <h2>Identifique-se</h2>
          <p class="sub" style="margin-top:-6px">Só é pedido uma vez. Fica salvo neste celular.</p>
          <div class="campo"><label for="bvNome">Seu nome completo</label>
            <input type="text" id="bvNome" required autocomplete="name" placeholder="Ex.: José da Silva"></div>`}
        <h2 style="margin-top:8px">Seu veículo</h2>
        <p class="sub" style="margin-top:-6px">Se dirigir outros, cadastre depois em Perfil.</p>
        ${camposVeiculo({}, 'bv')}
        <button type="submit" class="btn btn-grande">Começar</button>
      </form>
    </div>`;
  const f = view.querySelector('#fBoasVindas');
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const nome = temNome ? perfil.nome : f.querySelector('#bvNome').value.trim();
    if (!nome) { toast('Informe seu nome', 'erro'); f.querySelector('#bvNome').focus(); return; }
    const { dados, erro, campo } = lerCampos(f, 'bv');
    if (erro) { toast(erro, 'erro'); f.querySelector(campo)?.focus(); return; }
    try {
      await salvarVeiculo(dados);
    } catch (err) {
      toast(err.message, 'erro'); return;
    }
    if (!temNome) await db.salvarPerfil({ nome });
    try { await navigator.storage?.persist?.(); } catch { /* opcional */ }
    toast(`Bem-vindo(a), ${nome.split(' ')[0]}!`);
    if (location.hash === '#/home') rotear();
    else navegar('#/home', true);
  });
}

// ---------- Modal ----------
export function abrirModal(html) {
  modal.innerHTML = html;
  if (!modal.open) modal.showModal();
  return modal;
}

export function fecharModal() {
  if (modal.open) modal.close();
}

modal.addEventListener('click', (e) => { if (e.target === modal) fecharModal(); });

export function confirmar(titulo, texto, rotuloOk = 'Confirmar') {
  return new Promise((resolve) => {
    const dlg = abrirModal(`
      <h2>${esc(titulo)}</h2>
      <p style="margin:0 0 16px">${texto}</p>
      <div class="btns btns-2">
        <button type="button" class="btn btn-sec" data-r="0">Cancelar</button>
        <button type="button" class="btn ${rotuloOk === 'Excluir' ? 'btn-perigo' : ''}" data-r="1">${esc(rotuloOk)}</button>
      </div>`);
    let resp = false;
    dlg.querySelectorAll('[data-r]').forEach((b) => b.addEventListener('click', () => {
      resp = b.dataset.r === '1';
      fecharModal();
    }));
    dlg.addEventListener('close', () => resolve(resp), { once: true });
  });
}

// ---------- Online / offline ----------
const statusOffline = document.getElementById('statusOffline');
function atualizarStatus() { statusOffline.hidden = navigator.onLine; }
window.addEventListener('online', atualizarStatus);
window.addEventListener('offline', atualizarStatus);
atualizarStatus();

// ---------- Service worker (funcionar sem internet) ----------
if ('serviceWorker' in navigator) {
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('sw.js');
      const mostrarAviso = (w) => {
        const box = document.getElementById('atualizar');
        box.hidden = false;
        document.getElementById('btnAtualizar').onclick = () => w.postMessage('SKIP_WAITING');
      };
      if (reg.waiting && navigator.serviceWorker.controller) mostrarAviso(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        w.addEventListener('statechange', () => {
          if (w.state === 'installed' && navigator.serviceWorker.controller) mostrarAviso(w);
        });
      });
      let recarregando = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (recarregando) return;
        recarregando = true;
        location.reload();
      });
    } catch (err) {
      console.warn('Service worker não registrado', err);
    }
  });
}

// Dados da versão anterior (sem veículo) são associados a um veículo antes da 1ª tela
db.migrarParaVeiculos()
  .then((migrou) => { if (migrou) toast('Dados atualizados para o cadastro de veículos'); })
  .catch((err) => console.error('Migração', err))
  .finally(rotear);
