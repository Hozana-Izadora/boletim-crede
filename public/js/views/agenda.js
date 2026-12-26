// Agenda compartilhada: quem viaja, para onde, em que dia e horários.
// As viagens do usuário são reconhecidas pelo nome (ou pelo cadastro do motorista).
import * as db from '../db.js';
import {
  hojeISO, dataBR, dataExtenso, esc, toast, uid, ehMinha, normalizarNome, primeiroNome,
} from '../utils.js';
import { voltar, confirmar, navegar } from '../app.js';
import { carregarMotoristas } from '../sync.js';

const LOCAL_PADRAO = 'CREDE 18';

const ordenar = (lista) => [...lista].sort((a, b) =>
  (a.data || '').localeCompare(b.data || '') || (a.horaSaida || '').localeCompare(b.horaSaida || ''));

function amanhaISO() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return hojeISO(d);
}

function rotuloDia(data) {
  if (data === hojeISO()) return 'Hoje';
  if (data === amanhaISO()) return 'Amanhã';
  const t = dataExtenso(data);
  return t[0].toUpperCase() + t.slice(1);
}

/** Ids da agenda que já viraram viagem registrada por mim */
export async function idsRealizados() {
  return new Set((await db.getAll('viagens')).map((v) => v.agendaId).filter(Boolean));
}

/** Cartão de um compromisso da agenda (usado aqui e na Home) */
export function itemAgenda(a, { perfil, realizadas, mostrarData = false }) {
  const minha = ehMinha(a, perfil);
  const feita = minha && realizadas.has(a.id);
  const hora = a.horaSaida || '--:--';
  return `
    <div class="ag-item ${minha ? 'minha' : ''} ${feita ? 'realizada' : ''}" data-id="${esc(a.id)}" role="link" tabindex="0">
      <span class="ag-hora">${esc(hora)}${a.horaChegada ? `<small>até ${esc(a.horaChegada)}</small>` : ''}</span>
      <span class="ag-corpo">
        <strong>${esc(a.destino || 'Sem destino')}${minha ? '<span class="selo">Você</span>' : ''}${feita ? '<span class="selo ok">✔ realizada</span>' : ''}</strong>
        <span>${mostrarData ? `${esc(rotuloDia(a.data))} · ` : ''}saída de ${esc(a.localSaida || '—')}</span>
        ${minha ? '' : `<span>Motorista: <b>${esc(a.motoristaNome || '—')}</b></span>`}
        ${a.observacao ? `<span class="ag-obs">${esc(a.observacao)}</span>` : ''}
        ${minha && !feita ? `<span class="ag-acoes">
          <a class="btn" href="#/viagem/nova?agenda=${encodeURIComponent(a.id)}" data-acao="iniciar">▶ Iniciar viagem</a></span>` : ''}
      </span>
    </div>`;
}

/** Liga o toque nos cartões da agenda (abre a edição) */
export function ligarItens(raiz) {
  raiz.querySelectorAll('.ag-item').forEach((it) => {
    const abrir = (e) => {
      if (e.target.closest('[data-acao]')) return;
      navegar(`#/agenda/${encodeURIComponent(it.dataset.id)}`);
    };
    it.addEventListener('click', abrir);
    it.addEventListener('keydown', (e) => { if (e.key === 'Enter') abrir(e); });
  });
}

export async function render(el, id, params) {
  if (id) return renderForm(el, decodeURIComponent(id), params);

  const [agenda, perfil, realizadas] = await Promise.all([db.getAll('agenda'), db.getPerfil(), idsRealizados()]);
  let filtro = sessionStorage.getItem('agendaFiltro') || 'minhas';
  let anteriores = params.get('anteriores') === '1';
  const hoje = hojeISO();

  const desenhar = () => {
    const base = filtro === 'minhas' ? agenda.filter((a) => ehMinha(a, perfil)) : agenda;
    const futuras = ordenar(base.filter((a) => a.data >= hoje));
    const passadas = ordenar(base.filter((a) => a.data < hoje)).reverse();
    const lista = anteriores ? passadas : futuras;

    const grupos = new Map();
    for (const a of lista) {
      if (!grupos.has(a.data)) grupos.set(a.data, []);
      grupos.get(a.data).push(a);
    }
    if (anteriores) for (const g of grupos.values()) g.reverse();

    el.innerHTML = `
      <div class="card-titulo"><h1 style="margin:0">Agenda</h1>
        <a class="btn-link" href="#/agenda/nova">＋ Agendar</a></div>
      <p class="sub">Viagens programadas de todos os motoristas. As suas aparecem em verde.</p>

      <div class="filtro-agenda" role="tablist">
        <button type="button" data-f="minhas" class="${filtro === 'minhas' ? 'ativo' : ''}">Minhas</button>
        <button type="button" data-f="todas" class="${filtro === 'todas' ? 'ativo' : ''}">Todas</button>
      </div>

      ${anteriores ? '<p class="sub"><b>Viagens anteriores</b> (mais recentes primeiro)</p>' : ''}

      ${lista.length ? [...grupos].map(([data, itens]) => `
        <section class="dia-grupo">
          <div class="dia-cab"><b>${esc(rotuloDia(data))}</b><span>${dataBR(data)}</span></div>
          ${itens.map((a) => itemAgenda(a, { perfil, realizadas })).join('')}
        </section>`).join('')
        : `<div class="card"><p class="vazio">${anteriores ? 'Nenhuma viagem anterior.'
          : filtro === 'minhas' ? `Nenhuma viagem agendada para ${esc(primeiroNome(perfil?.nome))}.`
            : 'Nenhuma viagem agendada.'}</p></div>`}

      <p style="text-align:center;margin-top:16px">
        <button type="button" class="btn-link" id="btnAnteriores">
          ${anteriores ? '‹ Ver próximas viagens' : `Ver anteriores${passadas.length ? ` (${passadas.length})` : ''}`}</button>
      </p>`;

    el.querySelectorAll('.filtro-agenda button').forEach((b) => b.addEventListener('click', () => {
      filtro = b.dataset.f;
      try { sessionStorage.setItem('agendaFiltro', filtro); } catch { /* opcional */ }
      desenhar();
    }));
    el.querySelector('#btnAnteriores').addEventListener('click', () => { anteriores = !anteriores; desenhar(); });
    ligarItens(el);
  };
  desenhar();
}

async function renderForm(el, id, params) {
  const nova = id === 'nova';
  const [perfil, agenda, viagens, motoristasLocal] = await Promise.all([
    db.getPerfil(), db.getAll('agenda'), db.getAll('viagens'), db.getConfig('motoristas'),
  ]);
  let motoristas = motoristasLocal || [];
  const a = nova
    ? { data: params.get('data') || hojeISO(), motoristaNome: perfil?.nome || '', localSaida: LOCAL_PADRAO,
      destino: '', horaSaida: '', horaChegada: '', observacao: '' }
    : agenda.find((x) => x.id === id);

  if (!a) {
    el.innerHTML = '<p class="vazio">Compromisso não encontrado (pode ter sido excluído).</p>';
    return;
  }

  const nomeDe = (uidUsuario) => motoristas.find((m) => m.id === uidUsuario)?.nome;
  const locais = [...new Set([LOCAL_PADRAO, ...agenda.flatMap((x) => [x.localSaida, x.destino]),
    ...viagens.flatMap((x) => [x.localSaida, x.destino])].filter(Boolean))].sort((x, y) => x.localeCompare(y, 'pt-BR'));

  el.innerHTML = `
    <h1>${nova ? 'Agendar viagem' : 'Viagem agendada'}</h1>
    <p class="sub">${nova ? 'Todos os motoristas veem a agenda.' : 'Qualquer motorista pode alterar.'}
      <span id="autoria"></span></p>
    <form id="fAgenda" class="card" novalidate autocomplete="off">
      <div class="linha-2">
        <div class="campo"><label for="agData">Dia</label>
          <input type="date" id="agData" required value="${esc(a.data || '')}"></div>
        <div class="campo"><label for="agMotorista">Motorista</label>
          <input type="text" id="agMotorista" list="listaMotoristas" required value="${esc(a.motoristaNome || '')}"
            placeholder="Nome do motorista">
          <datalist id="listaMotoristas"></datalist></div>
      </div>
      <div class="campo"><label for="agDestino">Para onde vai (destino)</label>
        <input type="text" id="agDestino" list="listaLocaisAg" required maxlength="120" value="${esc(a.destino || '')}"
          placeholder="Ex.: EEM Presidente Geisel - Juazeiro"></div>
      <div class="campo"><label for="agSaida">Local de saída</label>
        <input type="text" id="agSaida" list="listaLocaisAg" maxlength="120" value="${esc(a.localSaida || '')}"></div>
      <datalist id="listaLocaisAg">${locais.map((l) => `<option value="${esc(l)}">`).join('')}</datalist>
      <div class="linha-2">
        <div class="campo"><label for="agHoraSaida">Hora de saída</label>
          <input type="time" id="agHoraSaida" value="${esc(a.horaSaida || '')}"></div>
        <div class="campo" id="cHoraCheg"><label for="agHoraChegada">Hora de chegada</label>
          <input type="time" id="agHoraChegada" value="${esc(a.horaChegada || '')}">
          <div class="msg-erro">A chegada é antes da saída.</div></div>
      </div>
      <div class="campo"><label for="agObs">Observação</label>
        <textarea id="agObs" rows="2" maxlength="500" placeholder="Ex.: levar 3 técnicos; solicitante: Ana">${esc(a.observacao || '')}</textarea></div>
      <div class="btns">
        <button type="submit" class="btn">Salvar</button>
        ${nova ? '' : '<button type="button" class="btn btn-perigo" id="agExcluir">Excluir</button>'}
        <button type="button" class="btn btn-sec" id="agCancelar">Cancelar</button>
      </div>
    </form>`;

  const f = el.querySelector('#fAgenda');
  const preencherMotoristas = () => {
    f.querySelector('#listaMotoristas').innerHTML = motoristas.map((m) => `<option value="${esc(m.nome)}">`).join('');
    const autor = !nova && (nomeDe(a.criadoPor) || '');
    const editor = !nova && (nomeDe(a.atualizadoPor) || '');
    el.querySelector('#autoria').textContent = autor
      ? ` Agendado por ${primeiroNome(autor)}${editor && editor !== autor ? `, alterado por ${primeiroNome(editor)}` : ''}.` : '';
  };
  preencherMotoristas();
  carregarMotoristas().then((lista) => { motoristas = lista; preencherMotoristas(); });

  const hs = f.querySelector('#agHoraSaida');
  const hc = f.querySelector('#agHoraChegada');
  const horasOk = () => {
    const ok = !hs.value || !hc.value || hc.value >= hs.value;
    f.querySelector('#cHoraCheg').classList.toggle('erro', !ok);
    return ok;
  };
  hs.addEventListener('input', horasOk);
  hc.addEventListener('input', horasOk);

  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = f.querySelector('#agData').value;
    const motoristaNome = f.querySelector('#agMotorista').value.replace(/\s+/g, ' ').trim();
    const destino = f.querySelector('#agDestino').value.trim();
    if (!data) { toast('Informe o dia', 'erro'); f.querySelector('#agData').focus(); return; }
    if (!motoristaNome) { toast('Informe o motorista', 'erro'); f.querySelector('#agMotorista').focus(); return; }
    if (!destino) { toast('Informe o destino', 'erro'); f.querySelector('#agDestino').focus(); return; }
    if (!horasOk()) { toast('A chegada é antes da saída', 'erro'); hc.focus(); return; }
    const cadastrado = motoristas.find((m) => normalizarNome(m.nome) === normalizarNome(motoristaNome));
    await db.put('agenda', {
      ...(nova ? {} : a),
      id: nova ? uid() : a.id,
      data,
      motoristaNome: cadastrado ? cadastrado.nome : motoristaNome,
      motoristaId: cadastrado ? cadastrado.id : null,
      localSaida: f.querySelector('#agSaida').value.trim(),
      destino,
      horaSaida: hs.value,
      horaChegada: hc.value,
      observacao: f.querySelector('#agObs').value.trim(),
    });
    toast(nova ? 'Viagem agendada!' : 'Agenda atualizada!');
    voltar();
  });

  f.querySelector('#agCancelar').addEventListener('click', () => voltar());
  f.querySelector('#agExcluir')?.addEventListener('click', async () => {
    if (await confirmar('Excluir da agenda?', 'A viagem some da agenda de todos os motoristas.', 'Excluir')) {
      await db.del('agenda', a.id);
      toast('Removida da agenda');
      voltar();
    }
  });
}
