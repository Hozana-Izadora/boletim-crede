import * as db from '../db.js';
import {
  mesAtual, nomeMes, somarMes, hojeISO, mesDe, dataBR, somaKm, fmtKm, fmtLitros,
  ordenarViagens, numOuNull, uid, esc, toast, ITENS_VEICULO,
} from '../utils.js';
import { itemViagem } from './home.js';
import { abrirModal, fecharModal, confirmar, navegar } from '../app.js';
import { rotulo, descricao, icone, abrirFormVeiculo } from '../veiculos.js';

const TIPOS = {
  abastecimentos: { titulo: 'Combustível recebido', comLitros: true },
  oleo: { titulo: 'Troca de óleo', comLitros: false },
};

export async function render(el, mesParam, veiculoParam) {
  const mes = /^\d{4}-\d{2}$/.test(mesParam || '') ? mesParam : mesAtual();
  const [viagensMes, abastMes, oleoMes, perfil, veiculos, boletins] = await Promise.all([
    db.doMes('viagens', mes),
    db.doMes('abastecimentos', mes),
    db.doMes('oleo', mes),
    db.getPerfil(),
    db.getVeiculos(),
    db.getAll('boletins'),
  ]);

  // Veículos usados no mês (tiveram viagem, abastecimento, troca de óleo ou verso preenchido)
  const idsUsados = new Set([
    ...[...viagensMes, ...abastMes, ...oleoMes].map((r) => r.veiculoId),
    ...boletins.filter((b) => b.mes === mes && db.boletimTemDados(b)).map((b) => b.veiculoId),
  ]);
  const usados = veiculos.filter((v) => idsUsados.has(v.id));
  const abas = [...usados, ...veiculos.filter((v) => !idsUsados.has(v.id) && v.ativo !== false)];
  const sel = abas.find((v) => v.id === veiculoParam) || abas[0];
  if (!sel) { el.innerHTML = '<p class="vazio">Cadastre um veículo em Perfil.</p>'; return; }
  const alvosPdf = usados.length ? usados : [sel];

  const doVeiculo = (lista) => lista.filter((r) => r.veiculoId === sel.id);
  const viagens = doVeiculo(viagensMes);
  const abast = doVeiculo(abastMes);
  const oleo = doVeiculo(oleoMes);
  const boletim = await db.getBoletim(mes, sel.id);
  const itens = boletim.itens || {};

  const porDia = new Map();
  for (const v of ordenarViagens(viagens)) {
    if (!porDia.has(v.data)) porDia.set(v.data, []);
    porDia.get(v.data).push(v);
  }
  const litros = abast.reduce((t, a) => t + (a.litros || 0), 0);
  const ordData = (a, b) => a.data.localeCompare(b.data);
  const kmDe = (vid) => somaKm(viagensMes.filter((v) => v.veiculoId === vid));
  const dataNova = mes === mesAtual() ? hojeISO() : `${mes}-01`;

  el.innerHTML = `
    <div class="seletor-mes">
      <button type="button" id="mesAnt" aria-label="Mês anterior">‹</button>
      <strong>${nomeMes(mes)}</strong>
      <button type="button" id="mesProx" aria-label="Próximo mês">›</button>
    </div>

    <section class="card">
      <div class="stats">
        <div class="stat destaque"><b>${fmtKm(somaKm(viagensMes))} <small>km</small></b><span>rodados no mês</span></div>
        <div class="stat"><b>${viagensMes.length}</b><span>viagens · ${usados.length} ${usados.length === 1 ? 'veículo' : 'veículos'}</span></div>
      </div>
      <div class="btns" style="margin-top:14px">
        <button type="button" class="btn btn-grande" id="btnPdf">📄 ${alvosPdf.length > 1 ? `Gerar ${alvosPdf.length} PDFs` : 'Gerar PDF do boletim'}</button>
      </div>
      ${alvosPdf.length > 1 ? `<p class="sub" style="margin:10px 0 0">Um boletim para cada veículo: ${alvosPdf.map((v) => esc(rotulo(v))).join(', ')}.</p>` : ''}
    </section>

    ${abas.length > 1 ? `
      <div class="abas" role="tablist">
        ${abas.map((v) => `
          <button type="button" role="tab" class="aba ${v.id === sel.id ? 'ativa' : ''}" data-veiculo="${v.id}" aria-selected="${v.id === sel.id}">
            <i>${icone(v)}</i><span>${esc(v.apelido)}</span><small>${idsUsados.has(v.id) ? `${fmtKm(kmDe(v.id))} km` : 'sem registros'}</small>
          </button>`).join('')}
      </div>` : ''}

    <section class="card veiculo-card">
      <div class="card-titulo">
        <div><h2 style="margin:0">${esc(rotulo(sel))}</h2><p class="sub" style="margin:2px 0 0">${esc(descricao(sel))}</p></div>
        <button type="button" class="btn-link" id="editarVeiculo">Editar</button>
      </div>
      <div class="stats">
        <div class="stat"><b>${fmtKm(somaKm(viagens))} <small>km</small></b><span>neste veículo</span></div>
        <div class="stat"><b>${viagens.length}</b><span>viagens em ${porDia.size} dias</span></div>
      </div>
      <p class="sub" style="margin:10px 0 0">Motorista: <b>${esc(perfil?.nome || '')}</b></p>
    </section>

    <section class="card">
      <div class="card-titulo"><h2>Viagens</h2>
        <a class="btn-link" href="#/viagem/nova?data=${dataNova}&veiculo=${sel.id}">＋ Adicionar</a></div>
      ${porDia.size ? [...porDia.entries()].map(([data, lista]) => `
        <div class="dia-grupo">
          <div class="dia-cab"><span>Dia ${data.slice(8)} · ${dataBR(data).slice(0, 5)}</span><b>${fmtKm(somaKm(lista))} km</b></div>
          <div class="lista">${lista.map((v) => itemViagem(v)).join('')}</div>
        </div>`).join('') : '<p class="vazio">Nenhuma viagem com este veículo neste mês.</p>'}
    </section>

    <section class="card">
      <div class="card-titulo"><h2>⛽ Combustível</h2>
        <button type="button" class="btn-link" data-add="abastecimentos">＋ Adicionar</button></div>
      ${abast.length ? `<table class="tabela-mini">
        <thead><tr><th>Data</th><th>Km</th><th style="text-align:right">Litros</th></tr></thead>
        <tbody>${abast.sort(ordData).map((a) => `
          <tr data-id="${a.id}" data-tipo="abastecimentos"><td>${dataBR(a.data)}</td><td>${fmtKm(a.km)}</td><td>${fmtLitros(a.litros)} L</td></tr>`).join('')}
        </tbody></table>
        <p class="sub" style="margin:10px 0 0">Total: <b>${fmtLitros(litros)} L</b></p>`
        : '<p class="vazio">Nenhum abastecimento registrado.</p>'}
    </section>

    <section class="card">
      <div class="card-titulo"><h2>🛢️ Troca de óleo</h2>
        <button type="button" class="btn-link" data-add="oleo">＋ Adicionar</button></div>
      ${oleo.length ? `<table class="tabela-mini">
        <thead><tr><th>Data da troca</th><th style="text-align:right">Km</th></tr></thead>
        <tbody>${oleo.sort(ordData).map((o) => `
          <tr data-id="${o.id}" data-tipo="oleo"><td>${dataBR(o.data)}</td><td>${fmtKm(o.km)}</td></tr>`).join('')}
        </tbody></table>` : '<p class="vazio">Nenhuma troca registrada.</p>'}
    </section>

    <section class="card" id="verso">
      <div class="card-titulo"><h2>📋 Itens do veículo</h2>
        <button type="button" class="btn-link" id="todosS">Marcar todos S</button></div>
      <p class="sub" style="margin-top:-6px">Verso do boletim de <b>${esc(sel.apelido)}</b>. Toque em S (sim) ou N (não).</p>
      <ul class="checklist">
        ${ITENS_VEICULO.map(([k, rot]) => `
          <li><span>${rot}</span>
            <span class="sn" data-item="${k}">
              <button type="button" data-v="S" class="${itens[k] === 'S' ? 'on' : ''}" aria-pressed="${itens[k] === 'S'}">S</button>
              <button type="button" data-v="N" class="${itens[k] === 'N' ? 'on' : ''}" aria-pressed="${itens[k] === 'N'}">N</button>
            </span></li>`).join('')}
      </ul>
      <div class="campo">
        <label for="obsViagem">Observação na viagem / relatos de sinistro do veículo</label>
        <textarea id="obsViagem" placeholder="Ex.: pneu furado na CE-060, sem avarias.">${esc(boletim.observacoes || '')}</textarea>
      </div>
      <div class="campo" style="margin-bottom:0">
        <label for="autorizadoPor">Solicitação de veículo: autorizado por</label>
        <input type="text" id="autorizadoPor" value="${esc(boletim.autorizadoPor || '')}" placeholder="Nome de quem autorizou">
        <div class="ajuda">"Ciente motorista" fica em branco no PDF para assinar.</div>
      </div>
    </section>
  `;

  const recarregar = () => render(el, mes, sel.id);

  el.querySelector('#mesAnt').onclick = () => navegar(`#/mes/${somarMes(mes, -1)}/${sel.id}`, true);
  el.querySelector('#mesProx').onclick = () => navegar(`#/mes/${somarMes(mes, 1)}/${sel.id}`, true);
  el.querySelectorAll('.aba').forEach((b) => b.addEventListener('click', () => navegar(`#/mes/${mes}/${b.dataset.veiculo}`, true)));
  el.querySelector('.aba.ativa')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  el.querySelector('#editarVeiculo').addEventListener('click', () => abrirFormVeiculo(sel, recarregar));

  // ---- Verso: checklist e observações (salva automaticamente) ----
  const salvarVerso = (dados) => db.salvarBoletim(mes, sel.id, dados);
  const pintarItem = (grupo, valor) => grupo.querySelectorAll('button').forEach((b) => {
    const on = b.dataset.v === valor;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on);
  });
  el.querySelectorAll('.sn').forEach((grupo) => grupo.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const k = grupo.dataset.item;
    itens[k] = itens[k] === b.dataset.v ? '' : b.dataset.v; // tocar de novo desmarca
    pintarItem(grupo, itens[k]);
    await salvarVerso({ itens });
  }));
  el.querySelector('#todosS').addEventListener('click', async () => {
    ITENS_VEICULO.forEach(([k]) => { itens[k] = 'S'; });
    el.querySelectorAll('.sn').forEach((g) => pintarItem(g, 'S'));
    await salvarVerso({ itens });
    toast('Todos os itens marcados como S');
  });
  el.querySelector('#obsViagem').addEventListener('change', async (e) => {
    await salvarVerso({ observacoes: e.target.value.trim() });
    toast('Observação salva');
  });
  el.querySelector('#autorizadoPor').addEventListener('change', async (e) => {
    await salvarVerso({ autorizadoPor: e.target.value.trim() });
    toast('Salvo');
  });

  // ---- PDF: um arquivo por veículo usado no mês ----
  el.querySelector('#btnPdf').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    const txt = btn.textContent;
    btn.textContent = 'Gerando PDF…';
    try {
      await salvarVerso({
        observacoes: el.querySelector('#obsViagem').value.trim(),
        autorizadoPor: el.querySelector('#autorizadoPor').value.trim(),
      });
      const { gerarPdfMes } = await import('../pdf.js');
      const pdfs = [];
      for (const v of alvosPdf) pdfs.push(await gerarPdfMes(mes, v.id));
      opcoesPdf(pdfs, mes);
    } catch (err) {
      console.error(err);
      toast('Erro ao gerar o PDF', 'erro');
    } finally {
      btn.disabled = false;
      btn.textContent = txt;
    }
  });

  el.querySelectorAll('[data-add]').forEach((b) =>
    b.addEventListener('click', () => formRegistro(b.dataset.add, null, mes, sel, recarregar)));
  el.querySelectorAll('tr[data-id]').forEach((tr) =>
    tr.addEventListener('click', async () => {
      const reg = await db.get(tr.dataset.tipo, tr.dataset.id);
      formRegistro(tr.dataset.tipo, reg, mes, sel, recarregar);
    }));
}

function baixar(url, nome) {
  const a = document.createElement('a');
  a.href = url; a.download = nome;
  document.body.appendChild(a); a.click(); a.remove();
}

/** Lista os PDFs gerados: compartilhar (WhatsApp, Drive), abrir para imprimir ou baixar */
function opcoesPdf(pdfs, mes) {
  const arquivos = pdfs.map((p) => ({
    ...p,
    file: new File([p.blob], p.nome, { type: 'application/pdf' }),
    url: URL.createObjectURL(p.blob),
  }));
  const pode = (files) => !!(navigator.canShare && navigator.canShare({ files }));
  const varios = arquivos.length > 1;
  const dlg = abrirModal(`
    <h2>📄 ${varios ? `${arquivos.length} PDFs prontos` : 'PDF pronto'}</h2>
    <p class="sub">Boletim de ${nomeMes(mes)}${varios ? ': um arquivo por veículo' : ''}</p>
    ${varios && pode(arquivos.map((a) => a.file)) ? '<div class="btns" style="margin-bottom:14px"><button type="button" class="btn" id="pdfShareTodos">Compartilhar todos</button></div>' : ''}
    <ul class="lista-pdfs">
      ${arquivos.map((a, i) => `
        <li>
          <div class="pdf-nome"><b>${esc(rotulo(a.veiculo))}</b><small>${esc(a.veiculo.placa)} · ${a.nViagens} ${a.nViagens === 1 ? 'viagem' : 'viagens'}</small></div>
          <div class="pdf-acoes">
            ${pode([a.file]) ? `<button type="button" class="btn" data-acao="share" data-i="${i}">Compartilhar</button>` : ''}
            <button type="button" class="btn btn-sec" data-acao="abrir" data-i="${i}">Abrir</button>
            <button type="button" class="btn btn-sec" data-acao="baixar" data-i="${i}">Baixar</button>
          </div>
        </li>`).join('')}
    </ul>
    <div class="btns">
      ${varios ? '<button type="button" class="btn btn-sec" id="pdfBaixarTodos">Baixar todos</button>' : ''}
      <button type="button" class="btn-link" id="pdfFechar">Fechar</button>
    </div>`);
  dlg.addEventListener('close', () => setTimeout(() => arquivos.forEach((a) => URL.revokeObjectURL(a.url)), 60000), { once: true });

  dlg.querySelectorAll('[data-acao]').forEach((b) => b.addEventListener('click', async () => {
    const a = arquivos[Number(b.dataset.i)];
    if (b.dataset.acao === 'share') {
      try { await navigator.share({ files: [a.file], title: a.nome }); } catch { /* cancelado */ }
    } else if (b.dataset.acao === 'abrir') {
      window.open(a.url, '_blank');
    } else {
      baixar(a.url, a.nome);
      toast('PDF salvo em Downloads');
    }
  }));
  dlg.querySelector('#pdfShareTodos')?.addEventListener('click', async () => {
    try { await navigator.share({ files: arquivos.map((a) => a.file), title: `Boletins ${nomeMes(mes)}` }); } catch { /* cancelado */ }
  });
  dlg.querySelector('#pdfBaixarTodos')?.addEventListener('click', () => {
    arquivos.forEach((a, i) => setTimeout(() => baixar(a.url, a.nome), i * 400));
    toast(`${arquivos.length} PDFs salvos em Downloads`);
  });
  dlg.querySelector('#pdfFechar').addEventListener('click', () => fecharModal());
}

/** Formulário em modal para abastecimento / troca de óleo do veículo selecionado */
function formRegistro(tipo, reg, mes, veiculo, aoSalvar) {
  const cfg = TIPOS[tipo];
  const novo = !reg;
  const dataPadrao = mes === mesAtual() ? hojeISO() : `${mes}-01`;
  const dlg = abrirModal(`
    <form method="dialog" id="fReg" novalidate>
      <h2>${novo ? 'Adicionar' : 'Editar'}: ${cfg.titulo}</h2>
      <p class="sub" style="margin-top:-8px">${esc(rotulo(veiculo))} · ${esc(veiculo.placa)}</p>
      <div class="campo"><label for="rData">Data</label>
        <input type="date" id="rData" required value="${esc(reg?.data || dataPadrao)}"></div>
      <div class="campo"><label for="rKm">Km</label>
        <input type="number" inputmode="numeric" min="0" step="1" id="rKm" value="${reg?.km ?? ''}"></div>
      ${cfg.comLitros ? `<div class="campo"><label for="rLitros">Litros</label>
        <input type="number" inputmode="decimal" min="0" step="0.01" id="rLitros" value="${reg?.litros ?? ''}"></div>` : ''}
      <div class="btns">
        <button type="submit" class="btn">Salvar</button>
        ${novo ? '' : '<button type="button" class="btn btn-perigo" id="rExcluir">Excluir</button>'}
        <button type="button" class="btn btn-sec" id="rCancelar">Cancelar</button>
      </div>
    </form>`);

  const f = dlg.querySelector('#fReg');
  dlg.querySelector('#rCancelar').onclick = () => fecharModal();
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = f.querySelector('#rData').value;
    if (!data) { toast('Informe a data', 'erro'); return; }
    const item = {
      id: reg?.id || uid(),
      veiculoId: reg?.veiculoId || veiculo.id,
      data,
      km: numOuNull(f.querySelector('#rKm').value),
    };
    if (cfg.comLitros) item.litros = numOuNull(f.querySelector('#rLitros').value);
    await db.put(tipo, item);
    fecharModal();
    toast('Salvo!');
    if (mesDe(data) !== mes) navegar(`#/mes/${mesDe(data)}/${item.veiculoId}`, true);
    else aoSalvar();
  });
  dlg.querySelector('#rExcluir')?.addEventListener('click', async () => {
    fecharModal();
    if (await confirmar('Excluir registro?', 'Essa ação não pode ser desfeita.', 'Excluir')) {
      await db.del(tipo, reg.id);
      toast('Registro excluído');
      aoSalvar();
    }
  });
}
