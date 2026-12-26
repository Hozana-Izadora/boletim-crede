import * as db from '../db.js';
import { esc, toast, dataBR } from '../utils.js';
import { exportarBackup, lerBackup, restaurarBackup } from '../backup.js';
import { confirmar, VERSAO, navegar, sair } from '../app.js';
import { estado } from '../sync.js';
import { icone, descricao, abrirFormVeiculo } from '../veiculos.js';

export async function render(el) {
  const [perfil, ultimoBackup, viagens, veiculos] = await Promise.all([
    db.getPerfil(), db.getConfig('ultimoBackup'), db.getAll('viagens'), db.getVeiculos(),
  ]);
  const nViagens = (id) => viagens.filter((v) => v.veiculoId === id).length;

  el.innerHTML = `
    <h1>Perfil e veículos</h1>
    <p class="sub">Seus dados ficam no celular e são guardados no servidor quando há internet.</p>

    <section class="card">
      <h2>Motorista</h2>
      <p style="margin:0 0 4px;font-size:19px"><b>${esc(perfil?.nome || '')}</b></p>
      <p class="sub" style="margin:0 0 12px">É por este nome que suas viagens são identificadas na agenda.</p>
      <p class="sub" style="margin:0 0 12px">${estado.pendentes
        ? `↻ ${estado.pendentes} alteração(ões) aguardando internet para enviar.`
        : `✓ Tudo sincronizado${estado.ultima ? ` às ${new Date(estado.ultima).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : ''}.`}</p>
      <button type="button" class="btn btn-sec" id="btnSair">Sair deste celular</button>
    </section>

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
      <h2>💾 Cópia em arquivo (opcional)</h2>
      <p class="sub" style="margin-bottom:12px">
        Seus dados já ficam no servidor. Se quiser uma cópia extra, toque em <b>Fazer backup</b> e escolha <b>Drive</b>.
        <b>Importar backup</b> traz os dados de um arquivo (por exemplo, do app antigo) e envia ao servidor.
      </p>
      <p style="margin:0 0 12px">Último backup: <b>${ultimoBackup ? dataBR(ultimoBackup.slice(0, 10)) : 'nunca'}</b>
        · ${viagens.length} viagens</p>
      <div class="btns">
        <button type="button" class="btn" id="btnBackup">Fazer backup</button>
        <button type="button" class="btn btn-sec" id="btnRestaurar">Importar backup</button>
        <input type="file" id="arqBackup" accept=".json,application/json" hidden>
      </div>
    </section>

    <p class="versao">Boletim Diário de Tráfego · CREDE 18 Crato · v${VERSAO}</p>
  `;

  el.querySelector('#btnSair').addEventListener('click', async () => {
    if (await confirmar('Sair deste celular?',
      'Os dados ficam guardados no servidor. Para voltar, entre com seu nome e PIN.', 'Sair')) sair();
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
        'Importar backup?',
        `Backup de ${resumo.geradoEm ? dataBR(resumo.geradoEm.slice(0, 10)) : 'data desconhecida'}
         com ${resumo.viagens} viagens${resumo.motorista ? ` (${esc(resumo.motorista)})` : ''}.
         Os registros do arquivo serão juntados aos seus e enviados ao servidor.`,
        'Importar');
      if (!ok) return;
      await restaurarBackup(json);
      toast('Backup importado!');
      navegar('#/home');
    } catch (err) {
      toast(err.message || 'Erro ao restaurar', 'erro');
    }
  });
}
