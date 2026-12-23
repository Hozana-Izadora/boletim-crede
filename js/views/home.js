import * as db from '../db.js';
import {
  hojeISO, mesAtual, nomeMes, somarMes, dataExtenso, dataBR, kmViagem, somaKm,
  fmtKm, fmtLitros, ordenarViagens, esc, primeiroNome,
} from '../utils.js';
import { rotulo, icone } from '../veiculos.js';

/** Linha de viagem. "veiculo" é opcional: quando informado, mostra o apelido. */
export function itemViagem(v, veiculo) {
  const km = kmViagem(v);
  const kmHtml = km == null
    ? '<span class="item-km pendente">em andamento</span>'
    : `<span class="item-km">${fmtKm(km)} km</span>`;
  return `
    <a class="item" href="#/viagem/${v.id}">
      <span class="item-hora">${esc(v.horaSaida || '--:--')}</span>
      <span class="item-corpo">
        <strong>${esc(v.destino || 'Sem destino')}</strong>
        <span>de ${esc(v.localSaida || '—')}${v.horaChegada ? ` · chegada ${esc(v.horaChegada)}` : ''}</span>
        ${veiculo ? `<span class="item-veiculo">${esc(rotulo(veiculo))}</span>` : ''}
      </span>
      ${kmHtml}
    </a>`;
}

export async function render(el) {
  const hoje = hojeISO();
  const mes = mesAtual();
  const [perfil, viagensMes, abastMes, oleos, ultimoBackup, todas, veiculos] = await Promise.all([
    db.getPerfil(),
    db.doMes('viagens', mes),
    db.doMes('abastecimentos', mes),
    db.getAll('oleo'),
    db.getConfig('ultimoBackup'),
    db.getAll('viagens'),
    db.getVeiculos(),
  ]);
  const mapaV = new Map(veiculos.map((x) => [x.id, x]));
  const variosVeiculos = veiculos.length > 1;
  const veic = (v) => (variosVeiculos ? mapaV.get(v.veiculoId) : undefined);

  // km do mês por veículo (para quem dirigiu mais de um)
  const porVeiculo = [...new Set(viagensMes.map((v) => v.veiculoId))]
    .map((vid) => {
      const lista = viagensMes.filter((v) => v.veiculoId === vid);
      return { v: mapaV.get(vid), km: somaKm(lista), n: lista.length };
    })
    .sort((a, b) => b.km - a.km);

  const doDia = ordenarViagens(viagensMes.filter((v) => v.data === hoje));
  const kmHoje = somaKm(doDia);
  const kmMes = somaKm(viagensMes);
  const diasTrab = new Set(viagensMes.map((v) => v.data)).size;
  const litros = abastMes.reduce((t, a) => t + (a.litros || 0), 0);
  const ultimoOleo = [...oleos].sort((a, b) => b.data.localeCompare(a.data))[0];

  const pendente = ordenarViagens(todas.filter((v) => v.kmChegada == null)).pop();

  // Avisos
  const avisos = [];
  const diaDoMes = Number(hoje.slice(8));
  if (diaDoMes <= 5) {
    const anterior = somarMes(mes, -1);
    avisos.push(`<div class="aviso"><span class="ic">📄</span><div>
      Entregue o boletim de <b>${nomeMes(anterior)}</b> no primeiro dia útil do mês.
      <a class="btn-link" href="#/mes/${anterior}">Gerar PDF</a></div></div>`);
  }
  const diasSemBackup = ultimoBackup ? Math.floor((Date.now() - new Date(ultimoBackup)) / 864e5) : null;
  if (todas.length && (diasSemBackup == null || diasSemBackup >= 7)) {
    avisos.push(`<div class="aviso"><span class="ic">☁️</span><div>
      ${diasSemBackup == null ? 'Você ainda não fez backup.' : `Último backup há ${diasSemBackup} dias.`}
      Salve no Google Drive para não perder os dados.
      <a class="btn-link" href="#/config">Fazer backup</a></div></div>`);
  }

  el.innerHTML = `
    <h1>Olá, ${esc(primeiroNome(perfil?.nome))}!</h1>
    <p class="sub">${dataExtenso(hoje)}</p>

    ${pendente ? `
      <div class="andamento">
        <p><b>Viagem em andamento</b>${mapaV.get(pendente.veiculoId) ? ` · ${esc(rotulo(mapaV.get(pendente.veiculoId)))}` : ''}<br>
        ${esc(pendente.localSaida || '')} → ${esc(pendente.destino || '')}<br>
        <small>Saída ${dataBR(pendente.data)} às ${esc(pendente.horaSaida || '--:--')} · km ${fmtKm(pendente.kmSaida)}</small></p>
        <a class="btn" href="#/viagem/${pendente.id}?chegada=1">Registrar chegada</a>
      </div>` : ''}

    <a class="btn btn-grande" href="#/viagem/nova" style="margin-bottom:16px">＋ Nova viagem</a>

    ${avisos.join('')}

    <section class="card">
      <div class="card-titulo"><h2>Hoje</h2><span class="etiqueta">${dataBR(hoje).slice(0, 5)}</span></div>
      <div class="stats" style="margin-bottom:12px">
        <div class="stat destaque"><b>${fmtKm(kmHoje)} <small>km</small></b><span>rodados hoje</span></div>
        <div class="stat"><b>${doDia.length}</b><span>${doDia.length === 1 ? 'viagem' : 'viagens'}</span></div>
      </div>
      <div class="lista">
        ${doDia.length ? doDia.map((v) => itemViagem(v, veic(v))).join('') : '<p class="vazio">Nenhuma viagem registrada hoje.</p>'}
      </div>
    </section>

    <section class="card">
      <div class="card-titulo"><h2>${nomeMes(mes)}</h2>
        <a class="btn-link" href="#/mes/${mes}">Ver mês ›</a></div>
      <div class="stats">
        <div class="stat destaque"><b>${fmtKm(kmMes)} <small>km</small></b><span>rodados no mês</span></div>
        <div class="stat"><b>${viagensMes.length}</b><span>viagens</span></div>
        <div class="stat"><b>${diasTrab}</b><span>dias trabalhados</span></div>
        <div class="stat"><b>${fmtLitros(litros)} <small>L</small></b><span>combustível recebido</span></div>
      </div>
      ${porVeiculo.length > 1 ? `
        <ul class="lista-veiculos">
          ${porVeiculo.map(({ v, km, n }) => `
            <li><span><i>${icone(v)}</i>${esc(v?.apelido || 'Sem veículo')}</span>
              <span>${n} ${n === 1 ? 'viagem' : 'viagens'} · <b>${fmtKm(km)} km</b></span></li>`).join('')}
        </ul>` : ''}
      <p class="sub" style="margin:12px 0 0">🛢️ Última troca de óleo:
        <b>${ultimoOleo ? `${dataBR(ultimoOleo.data)} · km ${fmtKm(ultimoOleo.km)}` : 'não registrada'}</b></p>
    </section>

    <div class="aviso verde"><span class="ic">🔧</span>
      <div>Sempre olhar o <b>óleo do motor</b> e a <b>água do radiador</b>.</div></div>
  `;
}
