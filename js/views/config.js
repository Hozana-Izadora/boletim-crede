import * as db from '../db.js';
import { esc, toast, dataBR } from '../utils.js';
import { exportarBackup, lerBackup, restaurarBackup } from '../backup.js';
import { confirmar, VERSAO, navegar } from '../app.js';
import { icone, descricao, abrirFormVeiculo } from '../veiculos.js';

export async function render(el) {
  const [perfil, ultimoBackup, viagens, veiculos] = await Promise.all([
    db.getPerfil(), db.getConfig('ultimoBackup'), db.getAll('viagens'), db.getVeiculos(),
  ]);
  const nViagens = (id) => viagens.filter((v) => v.veiculoId === id).length;

  el.innerHTML = `
    <h1>Perfil e veículos</h1>
    <p class="sub">Seus dados ficam salvos neste celular.</p>

    <form class="card" id="fPerfil" novalidate>
      <h2>Motorista</h2>
      <div class="campo"><label for="nome">Nome completo</label>
        <input type="text" id="nome" required autocomplete="name" value="${esc(perfil?.nome || '')}"></div>
      <button type="submit" class="btn">Salvar nome</button>
    </form>

    <section class="card">
      <div class="card-titulo"><h2>Meus veículos</h2>
        <button type="button" class="btn-link" id="novoVeiculo">＋ Adicionar</button></div>
      <ul class="lista-cadastro">
        ${veiculos.map((v) => `
          <li><button type="button" class="item-veiculo-cad ${v.ativo === false ? 'arquivado' : ''}" data-id="${v.id}">
            <i>${icone(v)}</i>
            <span><b>${esc(v.apelido)}</b><small>${esc(descricao(v))}</small></span>
            <em>${v.ativo === false ? 'arquivado' : `${nViagens(v.id)} viagens`}</em>
          </button></li>`).join('')}
      </ul>
      <p class="sub" style="margin:10px 0 0">Toque em um veículo para editar ou arquivar.</p>
    </section>

    <section class="card">
      <h2>☁️ Backup no Google Drive</h2>
      <p class="sub" style="margin-bottom:12px">
        Toque em <b>Fazer backup</b> e escolha <b>Drive</b> no menu de compartilhar.
        Para recuperar (ex.: celular novo), use <b>Restaurar backup</b> e escolha o arquivo salvo.
      </p>
      <p style="margin:0 0 12px">Último backup: <b>${ultimoBackup ? dataBR(ultimoBackup.slice(0, 10)) : 'nunca'}</b>
        · ${viagens.length} viagens no celular</p>
      <div class="btns">
        <button type="button" class="btn" id="btnBackup">Fazer backup</button>
        <button type="button" class="btn btn-sec" id="btnRestaurar">Restaurar backup</button>
        <input type="file" id="arqBackup" accept=".json,application/json" hidden>
      </div>
    </section>

    <p class="versao">Boletim Diário de Tráfego · CREDE 18 Crato · v${VERSAO}</p>
  `;

  el.querySelector('#fPerfil').addEventListener('submit', async (e) => {
    e.preventDefault();
    const nome = el.querySelector('#nome').value.trim();
    if (!nome) { toast('Informe seu nome', 'erro'); return; }
    await db.salvarPerfil({ nome });
    toast('Nome salvo!');
    render(el);
  });

  el.querySelector('#novoVeiculo').addEventListener('click', () => abrirFormVeiculo(null, () => render(el)));
  el.querySelectorAll('.item-veiculo-cad').forEach((b) => b.addEventListener('click', () => {
    const v = veiculos.find((x) => x.id === b.dataset.id);
    abrirFormVeiculo(v, async () => {
      // se excluiu/arquivou o último veículo ativo, o app pede um novo cadastro
      if (!(await db.getVeiculos({ incluirArquivados: false })).length) navegar('#/home');
      else render(el);
    });
  }));

  el.querySelector('#btnBackup').addEventListener('click', async () => {
    try {
      const r = await exportarBackup();
      if (r === 'baixado') toast('Backup salvo em Downloads. Envie para o Drive.');
      else if (r === 'compartilhado') toast('Backup enviado!');
      render(el);
    } catch (err) {
      console.error(err);
      toast('Não foi possível gerar o backup', 'erro');
    }
  });

  const inp = el.querySelector('#arqBackup');
  el.querySelector('#btnRestaurar').addEventListener('click', () => inp.click());
  inp.addEventListener('change', async () => {
    const file = inp.files[0];
    inp.value = '';
    if (!file) return;
    try {
      const { json, resumo } = await lerBackup(file);
      const ok = await confirmar(
        'Substituir todos os dados?',
        `Backup de ${resumo.geradoEm ? dataBR(resumo.geradoEm.slice(0, 10)) : 'data desconhecida'}
         com ${resumo.viagens} viagens${resumo.motorista ? ` (${esc(resumo.motorista)})` : ''}.
         Os dados atuais deste celular serão apagados.`,
        'Restaurar');
      if (!ok) return;
      await restaurarBackup(json);
      toast('Backup restaurado!');
      navegar('#/home');
    } catch (err) {
      toast(err.message || 'Erro ao restaurar', 'erro');
    }
  });
}
