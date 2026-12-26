// Inicialização, roteamento por hash, login, modais, sincronização e service worker
import * as db from './db.js';
import { esc, toast, primeiroNome } from './utils.js';
import { camposVeiculo, lerCampos, salvarVeiculo } from './veiculos.js';
import { api, getSessao } from './api.js';
import * as sync from './sync.js';

export const VERSAO = '2.0.0';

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
  const [sessao, perfil, veiculos] = await Promise.all([getSessao(), db.getPerfil(), db.getVeiculos()]);
  if (!sessao?.token || sessao.expirada) {
    document.body.classList.add('sem-nav');
    return renderLogin(sessao);
  }
  if (!perfil?.nome || !veiculos.length) {
    document.body.classList.add('sem-nav');
    return renderPrimeiroVeiculo(perfil);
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
      case 'agenda': (await import('./views/agenda.js')).render(view, arg, params); break;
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

// ---------- Login (nome + PIN) ----------
function renderLogin(sessao) {
  const expirada = !!sessao?.expirada;
  let aba = 'entrar';
  view.innerHTML = `
    <div class="boas-vindas">
      <img class="logo" src="img/logo-crede18.jpg" alt="CREDE 18 Crato">
      <h1>Boletim Diário de Tráfego</h1>
      <p class="sub">${expirada
        ? 'Sua sessão expirou. Entre de novo para continuar sincronizando.'
        : 'Registre suas viagens, veja a agenda e gere o boletim do mês em PDF.'}</p>
      <div class="abas abas-login" role="tablist">
        <button type="button" class="aba ativa" data-aba="entrar">Entrar</button>
        <button type="button" class="aba" data-aba="criar">Criar acesso</button>
      </div>
      <form class="card" id="fLogin" novalidate autocomplete="off">
        <div class="campo"><label for="lgNome">Seu nome completo</label>
          <input type="text" id="lgNome" required autocomplete="name" placeholder="Ex.: José da Silva"
            value="${esc(expirada ? sessao.usuario?.nome || '' : '')}"></div>
        <div class="campo"><label for="lgPin">PIN (4 a 6 números)</label>
          <input type="password" id="lgPin" required inputmode="numeric" pattern="[0-9]*" maxlength="6"
            autocomplete="current-password" placeholder="••••"></div>
        <div class="campo" id="cPin2" hidden><label for="lgPin2">Repita o PIN</label>
          <input type="password" id="lgPin2" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="new-password"></div>
        <div class="campo" id="cConvite" hidden><label for="lgConvite">Código de convite</label>
          <input type="text" id="lgConvite" autocapitalize="none" placeholder="Peça ao coordenador">
          <div class="ajuda">Use o nome que aparece na agenda: é por ele que suas viagens são identificadas.</div></div>
        <button type="submit" class="btn btn-grande" id="lgBotao">Entrar</button>
        <p class="sub" style="margin:12px 0 0;text-align:center">Esqueceu o PIN? Peça ao responsável pelo servidor para trocar.</p>
      </form>
    </div>`;

  const f = view.querySelector('#fLogin');
  const botao = f.querySelector('#lgBotao');
  view.querySelectorAll('.abas-login .aba').forEach((b) => b.addEventListener('click', () => {
    aba = b.dataset.aba;
    view.querySelectorAll('.abas-login .aba').forEach((x) => x.classList.toggle('ativa', x === b));
    f.querySelector('#cPin2').hidden = aba !== 'criar';
    f.querySelector('#cConvite').hidden = aba !== 'criar';
    f.querySelector('#lgPin').autocomplete = aba === 'criar' ? 'new-password' : 'current-password';
    botao.textContent = aba === 'criar' ? 'Criar acesso' : 'Entrar';
  }));

  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const nome = f.querySelector('#lgNome').value.replace(/\s+/g, ' ').trim();
    const pin = f.querySelector('#lgPin').value.trim();
    if (!nome) { toast('Informe seu nome', 'erro'); f.querySelector('#lgNome').focus(); return; }
    if (!/^\d{4,6}$/.test(pin)) { toast('O PIN deve ter de 4 a 6 números', 'erro'); f.querySelector('#lgPin').focus(); return; }
    if (aba === 'criar' && pin !== f.querySelector('#lgPin2').value.trim()) {
      toast('Os PINs não conferem', 'erro'); f.querySelector('#lgPin2').focus(); return;
    }
    if (!navigator.onLine) { toast('Conecte-se à internet para entrar', 'erro'); return; }
    botao.disabled = true;
    const texto = botao.textContent;
    botao.textContent = 'Aguarde…';
    try {
      const corpo = aba === 'criar'
        ? { nome, pin, convite: f.querySelector('#lgConvite').value.trim() }
        : { nome, pin };
      const r = await api(aba === 'criar' ? '/cadastro' : '/login', { method: 'POST', body: corpo, token: '' });
      if (!(await prepararConta(r))) return;
      botao.textContent = 'Carregando seus dados…';
      try { await sync.sincronizar(); } catch (err) { console.warn(err); }
      await sync.carregarMotoristas();
      try { await navigator.storage?.persist?.(); } catch { /* opcional */ }
      toast(`Bem-vindo(a), ${primeiroNome(r.usuario.nome)}!`);
      if (location.hash === '#/home') rotear();
      else navegar('#/home', true);
    } catch (err) {
      toast(err.message || 'Não foi possível entrar', 'erro');
    } finally {
      botao.disabled = false;
      botao.textContent = texto;
    }
  });
}

/** Guarda a sessão. Se o celular tinha dados de outra pessoa, eles são apagados. */
async function prepararConta({ token, usuario }) {
  const perfil = await db.getPerfil();
  if (perfil?.usuarioId && perfil.usuarioId !== usuario.id) {
    const n = await db.contarPendentes();
    if (n) {
      const ok = await confirmar('Trocar de usuário?',
        `Há ${n} alteração(ões) de ${esc(perfil.nome)} que ainda não foram enviadas e serão perdidas.`, 'Trocar');
      if (!ok) return false;
    }
    await db.limparTudo();
  } else if (perfil && !perfil.usuarioId) {
    // dados criados antes do servidor: passam a pertencer a este usuário
    await db.marcarTudoPendente();
  }
  await db.setConfig('sessao', { token, usuario });
  await db.salvarPerfil({ nome: usuario.nome, usuarioId: usuario.id });
  return true;
}

export async function sair() {
  try { await sync.sincronizar(); } catch { /* tenta mesmo assim */ }
  const n = await db.contarPendentes();
  if (n && !(await confirmar('Sair mesmo assim?',
    `${n} alteração(ões) ainda não foram enviadas ao servidor (sem internet?) e serão perdidas.`, 'Sair'))) return;
  try { await api('/logout', { method: 'POST' }); } catch { /* sessão some do celular de qualquer jeito */ }
  await db.limparTudo();
  if (location.hash === '#/home') rotear();
  else navegar('#/home', true);
}

// ---------- Primeiro veículo ----------
function renderPrimeiroVeiculo(perfil) {
  view.innerHTML = `
    <div class="boas-vindas">
      <img class="logo" src="img/logo-crede18.jpg" alt="CREDE 18 Crato">
      <h1>Boletim Diário de Tráfego</h1>
      <p class="sub">Olá, ${esc(primeiroNome(perfil?.nome))}! Cadastre o veículo que você dirige.</p>
      <form class="card" id="fBoasVindas" novalidate autocomplete="off">
        <h2>Seu veículo</h2>
        <p class="sub" style="margin-top:-6px">Se dirigir outros, cadastre depois em Perfil.</p>
        ${camposVeiculo({}, 'bv')}
        <button type="submit" class="btn btn-grande">Começar</button>
      </form>
      <p style="text-align:center">
        <button type="button" class="btn-link" id="bvImportar">Usava o app antigo? Importar backup</button>
        <input type="file" id="bvArquivo" accept=".json,application/json" hidden></p>
    </div>`;
  const f = view.querySelector('#fBoasVindas');
  const arq = view.querySelector('#bvArquivo');
  view.querySelector('#bvImportar').addEventListener('click', () => arq.click());
  arq.addEventListener('change', async () => {
    const file = arq.files[0];
    arq.value = '';
    if (!file) return;
    try {
      const { lerBackup, restaurarBackup } = await import('./backup.js');
      const { json, resumo } = await lerBackup(file);
      if (!(await confirmar('Importar backup?', `${resumo.viagens} viagens serão trazidas e enviadas ao servidor.`, 'Importar'))) return;
      await restaurarBackup(json);
      toast('Backup importado!');
      rotear();
    } catch (err) {
      toast(err.message || 'Erro ao importar', 'erro');
    }
  });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const { dados, erro, campo } = lerCampos(f, 'bv');
    if (erro) { toast(erro, 'erro'); f.querySelector(campo)?.focus(); return; }
    try {
      await salvarVeiculo(dados);
    } catch (err) {
      toast(err.message, 'erro'); return;
    }
    toast('Veículo cadastrado!');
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

// ---------- Online / offline e sincronização ----------
const statusOffline = document.getElementById('statusOffline');
const statusSync = document.getElementById('statusSync');
sync.aoMudarEstado((e) => {
  const offline = !navigator.onLine || e.status === 'offline';
  statusOffline.hidden = !offline;
  statusOffline.textContent = e.pendentes ? `offline · ${e.pendentes} pendente${e.pendentes > 1 ? 's' : ''}` : 'offline';
  statusSync.hidden = offline;
  statusSync.className = `topo-sync ${e.status}`;
  statusSync.textContent = e.status === 'sincronizando' ? '↻'
    : e.status === 'erro' ? '⚠'
    : e.pendentes ? `↻ ${e.pendentes}` : '✓';
  statusSync.title = e.status === 'erro' ? `Erro ao sincronizar: ${e.erro}`
    : e.pendentes ? `${e.pendentes} alteração(ões) aguardando envio` : 'Tudo sincronizado';
});
statusSync.addEventListener('click', () => {
  sync.sincronizar()
    .then(() => toast('Sincronizado!'))
    .catch((err) => toast(err.message || 'Não foi possível sincronizar', 'erro'));
});
window.addEventListener('online', () => { statusOffline.hidden = true; });
window.addEventListener('offline', () => { statusOffline.hidden = false; });

// Dados novos de outro aparelho/usuário: atualiza a tela se a pessoa não estiver editando
window.addEventListener('dados-sincronizados', () => {
  const { rota, arg } = parseHash();
  const lendo = ['home', 'mes'].includes(rota) || (rota === 'agenda' && !arg);
  const editando = modal.open || document.activeElement?.matches?.('input, textarea, select');
  if (lendo && !editando) rotear();
});
window.addEventListener('sessao-expirada', () => {
  toast('Sessão expirada. Entre novamente.', 'erro');
  rotear();
});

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
  .finally(() => {
    rotear();
    sync.iniciar();
    sync.sincronizar().catch(() => {});
  });
