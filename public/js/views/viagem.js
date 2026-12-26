import * as db from '../db.js';
import {
  hojeISO, agoraHora, numOuNull, fmtKm, ordenarViagens, uid, esc, toast,
} from '../utils.js';
import { voltar, confirmar } from '../app.js';
import { icone } from '../veiculos.js';

export async function render(el, id, params) {
  const [todasBrutas, veiculos] = await Promise.all([db.getAll('viagens'), db.getVeiculos()]);
  const todas = ordenarViagens(todasBrutas);
  const nova = id === 'nova';
  let v = nova ? null : todas.find((x) => x.id === id);

  if (!nova && !v) {
    el.innerHTML = '<p class="vazio">Viagem não encontrada.</p>';
    return;
  }

  /** Última km conhecida de um veículo (km de chegada da última viagem dele) */
  const ultimaKm = (veiculoId) => {
    const dele = todas.filter((x) => x.veiculoId === veiculoId);
    const ult = [...dele].reverse().find((x) => x.kmChegada != null) || dele[dele.length - 1];
    return ult ? (ult.kmChegada ?? ult.kmSaida) : null;
  };

  const ativos = veiculos.filter((x) => x.ativo !== false);
  const agendado = nova && params.get('agenda') ? await db.get('agenda', params.get('agenda')) : null;
  if (nova) {
    const ultima = todas[todas.length - 1];
    const sugerido = [params.get('veiculo'), ultima?.veiculoId]
      .find((vid) => vid && ativos.some((x) => x.id === vid)) || ativos[0]?.id;
    v = {
      veiculoId: sugerido,
      data: params.get('data') || hojeISO(),
      horaSaida: agoraHora(),
      kmSaida: sugerido ? ultimaKm(sugerido) : null,
      localSaida: ultima ? (ultima.destino || ultima.localSaida || '') : '',
      destino: '',
      kmChegada: null,
      horaChegada: '',
    };
    if (agendado) {
      // começa a viagem a partir da agenda: data, horário e trajeto já vêm preenchidos
      v.agendaId = agendado.id;
      v.data = agendado.data || v.data;
      v.horaSaida = agendado.horaSaida || v.horaSaida;
      v.localSaida = agendado.localSaida || v.localSaida;
      v.destino = agendado.destino || '';
    }
  } else if (params.get('chegada') && !v.horaChegada) {
    v = { ...v, horaChegada: agoraHora() };
  }

  // na edição, mostra também o veículo da viagem mesmo que esteja arquivado
  const opcoes = veiculos.filter((x) => x.ativo !== false || x.id === v.veiculoId);
  const locais = [...new Set(todas.flatMap((x) => [x.localSaida, x.destino]).filter(Boolean))].sort();

  el.innerHTML = `
    <h1>${nova ? 'Nova viagem' : 'Editar viagem'}</h1>
    <p class="sub">${agendado ? `Da agenda: ${esc(agendado.destino || '')}. Confira os dados e salve.`
      : nova ? 'Preencha a saída agora e a chegada quando voltar.' : 'Altere o que precisar e toque em Salvar.'}</p>
    <form id="fViagem" class="card" novalidate autocomplete="off">
      <div class="secao-form">Veículo</div>
      <div class="chips chips-veiculo" role="radiogroup" id="cVeiculo">
        ${opcoes.map((x) => `
          <label class="chip">
            <input type="radio" name="veiculoId" value="${x.id}" ${x.id === v.veiculoId ? 'checked' : ''}>
            <span><i>${icone(x)}</i><b>${esc(x.apelido)}</b><small>${esc(x.placa)}</small></span>
          </label>`).join('')}
      </div>

      <div class="secao-form" style="margin-top:18px">Saída</div>
      <div class="linha-2">
        <div class="campo">
          <label for="data">Data</label>
          <input type="date" id="data" name="data" required value="${esc(v.data)}">
        </div>
        <div class="campo">
          <label for="horaSaida">Horário saída</label>
          <input type="time" id="horaSaida" name="horaSaida" value="${esc(v.horaSaida || '')}">
        </div>
      </div>
      <div class="campo" id="cKmSaida">
        <label for="kmSaida">Km de saída</label>
        <input type="number" inputmode="numeric" min="0" step="1" id="kmSaida" name="kmSaida" required
          value="${v.kmSaida ?? ''}" placeholder="Ex.: 45210">
        <div class="ajuda" id="ajudaKm" ${nova && v.kmSaida != null ? '' : 'hidden'}>Km de chegada da última viagem deste veículo.</div>
      </div>
      <div class="campo">
        <label for="localSaida">Local de saída</label>
        <input type="text" id="localSaida" name="localSaida" list="locais" value="${esc(v.localSaida || '')}" placeholder="Ex.: CREDE 18 - Crato">
      </div>
      <div class="campo" id="cDestino">
        <label for="destino">Destino da viagem</label>
        <input type="text" id="destino" name="destino" list="locais" value="${esc(v.destino || '')}" placeholder="Ex.: EEM Pedro Felício - Juazeiro">
      </div>

      <div class="secao-form" style="margin-top:18px">Chegada</div>
      <div class="linha-2">
        <div class="campo" id="cKmChegada">
          <label for="kmChegada">Km de chegada</label>
          <input type="number" inputmode="numeric" min="0" step="1" id="kmChegada" name="kmChegada"
            value="${v.kmChegada ?? ''}" placeholder="Ao voltar">
        </div>
        <div class="campo">
          <label for="horaChegada">Horário chegada</label>
          <input type="time" id="horaChegada" name="horaChegada" value="${esc(v.horaChegada || '')}">
        </div>
      </div>

      <div class="km-dia" id="kmDia" aria-live="polite"><span>Km do dia</span><b>—</b></div>

      <datalist id="locais">${locais.map((l) => `<option value="${esc(l)}">`).join('')}</datalist>

      <div class="btns">
        <button type="submit" class="btn btn-grande" id="btnSalvar">Salvar</button>
        ${nova ? '' : '<button type="button" class="btn btn-perigo" id="btnExcluir">Excluir viagem</button>'}
        <button type="button" class="btn btn-sec" id="btnCancelar">Cancelar</button>
      </div>
    </form>
  `;

  const f = el.querySelector('#fViagem');
  const kmDiaEl = el.querySelector('#kmDia');
  const btnSalvar = el.querySelector('#btnSalvar');
  const veiculoSel = () => f.querySelector('input[name="veiculoId"]:checked')?.value;

  function atualizarKm() {
    const s = numOuNull(f.kmSaida.value);
    const c = numOuNull(f.kmChegada.value);
    const campo = el.querySelector('#cKmChegada');
    campo.classList.remove('erro');
    campo.querySelector('.msg-erro')?.remove();
    kmDiaEl.classList.remove('invalido', 'vazio-km');
    let ok = true;
    if (s == null || c == null) {
      kmDiaEl.classList.add('vazio-km');
      kmDiaEl.querySelector('b').textContent = '—';
    } else if (c < s) {
      ok = false;
      kmDiaEl.classList.add('invalido');
      kmDiaEl.querySelector('b').textContent = `${fmtKm(c - s)} km`;
      campo.classList.add('erro');
      campo.insertAdjacentHTML('beforeend', '<div class="msg-erro">Menor que a km de saída</div>');
    } else {
      kmDiaEl.querySelector('b').textContent = `${fmtKm(c - s)} km`;
    }
    btnSalvar.disabled = !ok;
    return ok;
  }
  let kmEditado = false;
  f.kmSaida.addEventListener('input', () => { kmEditado = true; atualizarKm(); });
  f.kmChegada.addEventListener('input', atualizarKm);
  atualizarKm();

  // Nova viagem: ao trocar de veículo, sugere a km dele (se o motorista não digitou outra)
  el.querySelector('#cVeiculo').addEventListener('change', () => {
    if (!nova || kmEditado) return;
    const km = ultimaKm(veiculoSel());
    f.kmSaida.value = km ?? '';
    el.querySelector('#ajudaKm').hidden = km == null;
    atualizarKm();
  });

  if (params.get('chegada')) setTimeout(() => f.kmChegada.focus(), 50);

  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!atualizarKm()) return;
    const veiculoId = veiculoSel();
    const kmSaida = numOuNull(f.kmSaida.value);
    if (!veiculoId) { toast('Escolha o veículo', 'erro'); return; }
    if (!f.data.value) { toast('Informe a data', 'erro'); f.data.focus(); return; }
    if (kmSaida == null) {
      el.querySelector('#cKmSaida').classList.add('erro');
      toast('Informe a km de saída', 'erro'); f.kmSaida.focus(); return;
    }
    const registro = {
      id: nova ? uid() : v.id,
      veiculoId,
      data: f.data.value,
      horaSaida: f.horaSaida.value,
      kmSaida,
      localSaida: f.localSaida.value.trim(),
      destino: f.destino.value.trim(),
      kmChegada: numOuNull(f.kmChegada.value),
      horaChegada: f.horaChegada.value,
      agendaId: v.agendaId || null,
    };
    await db.put('viagens', registro);
    toast(nova ? 'Viagem registrada!' : 'Viagem atualizada!');
    voltar();
  });

  el.querySelector('#btnCancelar').addEventListener('click', () => voltar());
  el.querySelector('#btnExcluir')?.addEventListener('click', async () => {
    if (await confirmar('Excluir esta viagem?', 'Essa ação não pode ser desfeita.', 'Excluir')) {
      await db.del('viagens', v.id);
      toast('Viagem excluída');
      voltar();
    }
  });
}
