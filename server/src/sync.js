// Sincronização: o celular envia o que mudou e recebe o que mudou no servidor.
// Regra de conflito: vence quem editou por último (atualizado_em).
import { transacao } from './db.js';

// [campo no app, coluna no banco, tipo]
const TABELAS = {
  veiculos: {
    pessoal: true,
    campos: [
      ['apelido', 'apelido', 'texto'], ['tipo', 'tipo', 'texto'], ['modelo', 'modelo', 'texto'],
      ['placa', 'placa', 'texto'], ['ativo', 'ativo', 'bool'], ['criadoEm', 'criado_em', 'ts'],
    ],
  },
  viagens: {
    pessoal: true,
    campos: [
      ['veiculoId', 'veiculo_id', 'texto'], ['agendaId', 'agenda_id', 'texto'], ['data', 'data', 'data'],
      ['horaSaida', 'hora_saida', 'hora'], ['kmSaida', 'km_saida', 'num'], ['localSaida', 'local_saida', 'texto'],
      ['destino', 'destino', 'texto'], ['kmChegada', 'km_chegada', 'num'], ['horaChegada', 'hora_chegada', 'hora'],
    ],
  },
  abastecimentos: {
    pessoal: true,
    campos: [
      ['veiculoId', 'veiculo_id', 'texto'], ['data', 'data', 'data'], ['km', 'km', 'num'], ['litros', 'litros', 'num'],
    ],
  },
  oleo: {
    pessoal: true,
    campos: [['veiculoId', 'veiculo_id', 'texto'], ['data', 'data', 'data'], ['km', 'km', 'num']],
  },
  boletins: {
    pessoal: true,
    campos: [
      ['mes', 'mes', 'texto'], ['veiculoId', 'veiculo_id', 'texto'], ['itens', 'itens', 'json'],
      ['observacoes', 'observacoes', 'texto'], ['autorizadoPor', 'autorizado_por', 'texto'],
    ],
  },
  agenda: {
    pessoal: false,
    campos: [
      ['data', 'data', 'data'], ['motoristaId', 'motorista_id', 'uuid'], ['motoristaNome', 'motorista_nome', 'texto'],
      ['localSaida', 'local_saida', 'texto'], ['destino', 'destino', 'texto'], ['horaSaida', 'hora_saida', 'hora'],
      ['horaChegada', 'hora_chegada', 'hora'], ['observacao', 'observacao', 'texto'],
      ['criadoPor', 'criado_por', 'leitura'], ['atualizadoPor', 'atualizado_por', 'leitura'],
    ],
  },
};

export const STORES_SYNC = Object.keys(TABELAS);
const MAX_ALTERACOES = 5000;
const SOBREPOSICAO = "interval '30 seconds'"; // margem para transações concorrentes

const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function converter(valor, tipo) {
  if (valor === undefined || valor === null) return null;
  if (valor === '') return tipo === 'texto' || tipo === 'hora' ? '' : null;
  switch (tipo) {
    case 'texto': return String(valor).slice(0, 2000);
    case 'hora': return /^\d{2}:\d{2}$/.test(String(valor)) ? String(valor) : null;
    case 'data': return /^\d{4}-\d{2}-\d{2}$/.test(String(valor)) && !Number.isNaN(Date.parse(valor)) ? String(valor) : null;
    case 'num': { const n = Number(valor); return Number.isFinite(n) ? n : null; }
    case 'bool': return Boolean(valor);
    case 'ts': return Number.isNaN(Date.parse(valor)) ? null : new Date(valor).toISOString();
    case 'uuid': return RE_UUID.test(String(valor)) ? String(valor).toLowerCase() : null;
    case 'json': return typeof valor === 'object' ? JSON.stringify(valor).slice(0, 20000) : null;
    default: return null;
  }
}

/** Data de edição vinda do celular, limitada a no máximo 1 min no futuro */
function dataEdicao(v) {
  const t = Date.parse(v);
  const limite = Date.now() + 60_000;
  return new Date(Number.isNaN(t) ? Date.now() : Math.min(t, limite)).toISOString();
}

async function aplicar(c, usuarioId, alt, motoristasValidos) {
  const cfg = TABELAS[alt?.store];
  const id = typeof alt?.id === 'string' ? alt.id.slice(0, 200) : '';
  if (!cfg || !id) return false;
  const dados = alt.dados && typeof alt.dados === 'object' ? alt.dados : {};
  const campos = cfg.campos.filter(([, , tipo]) => tipo !== 'leitura');
  const valores = campos.map(([chave, , tipo]) => converter(dados[chave], tipo));

  if (alt.store === 'agenda') {
    const i = campos.findIndex(([chave]) => chave === 'motoristaId');
    if (valores[i] && !motoristasValidos.has(valores[i])) valores[i] = null;
  }
  if (cfg.pessoal && campos.some(([, col]) => col === 'ativo')) {
    const i = campos.findIndex(([, col]) => col === 'ativo');
    if (valores[i] === null) valores[i] = true;
  }

  const cols = campos.map(([, col]) => col);
  const atualizar = cols.map((col) => `${col} = EXCLUDED.${col}`);
  const comuns = [dataEdicao(dados.atualizadoEm), Boolean(alt.excluido)];

  if (cfg.pessoal) {
    const todas = ['usuario_id', 'id', ...cols, 'atualizado_em', 'excluido'];
    const params = [usuarioId, id, ...valores, ...comuns];
    await c.query(
      `INSERT INTO ${alt.store} (${todas.join(', ')})
       VALUES (${todas.map((_, i) => `$${i + 1}`).join(', ')})
       ON CONFLICT (usuario_id, id) DO UPDATE SET
         ${[...atualizar, 'atualizado_em = EXCLUDED.atualizado_em', 'excluido = EXCLUDED.excluido',
           'sincronizado_em = clock_timestamp()'].join(', ')}
       WHERE ${alt.store}.atualizado_em <= EXCLUDED.atualizado_em`,
      params,
    );
  } else {
    const todas = ['id', ...cols, 'criado_por', 'atualizado_por', 'atualizado_em', 'excluido'];
    const params = [id, ...valores, usuarioId, usuarioId, ...comuns];
    await c.query(
      `INSERT INTO ${alt.store} (${todas.join(', ')})
       VALUES (${todas.map((_, i) => `$${i + 1}`).join(', ')})
       ON CONFLICT (id) DO UPDATE SET
         ${[...atualizar, 'atualizado_por = EXCLUDED.atualizado_por', 'atualizado_em = EXCLUDED.atualizado_em',
           'excluido = EXCLUDED.excluido', 'sincronizado_em = clock_timestamp()'].join(', ')}
       WHERE ${alt.store}.atualizado_em <= EXCLUDED.atualizado_em`,
      params,
    );
  }
  return true;
}

/** Linha do banco -> registro no formato do app */
function paraApp(cfg, linha) {
  const r = { id: linha.id };
  for (const [chave, col] of cfg.campos) {
    const v = linha[col];
    r[chave] = v instanceof Date ? v.toISOString() : v;
  }
  r.atualizadoEm = linha.atualizado_em.toISOString();
  r.excluido = linha.excluido;
  return r;
}

export async function sincronizar(usuarioId, corpo) {
  const alteracoes = Array.isArray(corpo?.alteracoes) ? corpo.alteracoes : [];
  if (alteracoes.length > MAX_ALTERACOES) {
    const e = new Error(`Envie no máximo ${MAX_ALTERACOES} alterações por vez.`);
    e.status = 413;
    throw e;
  }
  const desde = corpo?.desde && !Number.isNaN(Date.parse(corpo.desde)) ? new Date(corpo.desde).toISOString() : null;

  return transacao(async (c) => {
    let motoristasValidos = new Set();
    if (alteracoes.some((a) => a?.store === 'agenda')) {
      motoristasValidos = new Set((await c.query('SELECT id FROM usuarios')).rows.map((r) => r.id));
    }
    let aplicadas = 0;
    for (const alt of alteracoes) {
      if (await aplicar(c, usuarioId, alt, motoristasValidos)) aplicadas++;
    }

    const agora = (await c.query('SELECT clock_timestamp() AS t')).rows[0].t;
    const mudancas = {};
    for (const [store, cfg] of Object.entries(TABELAS)) {
      const cond = [];
      const params = [];
      if (cfg.pessoal) { params.push(usuarioId); cond.push(`usuario_id = $${params.length}`); }
      if (desde) { params.push(desde); cond.push(`sincronizado_em > $${params.length}::timestamptz - ${SOBREPOSICAO}`); }
      else cond.push('NOT excluido'); // primeira sincronização: não precisa das exclusões
      const { rows } = await c.query(
        `SELECT * FROM ${store} WHERE ${cond.join(' AND ')} ORDER BY sincronizado_em`,
        params,
      );
      mudancas[store] = rows.map((l) => paraApp(cfg, l));
    }
    return { agora: agora.toISOString(), aplicadas, mudancas };
  });
}
