// Armazenamento local com IndexedDB (funciona offline, dados ficam no celular)

const DB_NOME = 'boletim-crede18';
const DB_VERSAO = 2;
export const STORES = ['perfil', 'veiculos', 'viagens', 'abastecimentos', 'oleo', 'boletins', 'meses', 'config'];

let dbPromise;

function abrir() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NOME, DB_VERSAO);
    req.onupgradeneeded = () => {
      const db = req.result;
      const criar = (nome, keyPath, comData) => {
        if (db.objectStoreNames.contains(nome)) return;
        const s = db.createObjectStore(nome, { keyPath });
        if (comData) s.createIndex('data', 'data');
      };
      criar('perfil', 'id');
      criar('viagens', 'id', true);
      criar('abastecimentos', 'id', true);
      criar('oleo', 'id', true);
      criar('meses', 'mes');            // v1 (legado): migrado para "boletins"
      criar('config', 'chave');
      criar('veiculos', 'id');          // v2
      criar('boletins', 'id');          // v2: verso por mês + veículo (id = "AAAA-MM|veiculoId")
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function reqP(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function store(nome, modo = 'readonly') {
  const db = await abrir();
  return db.transaction(nome, modo).objectStore(nome);
}

export async function get(nome, chave) {
  return reqP((await store(nome)).get(chave));
}

export async function getAll(nome) {
  return reqP((await store(nome)).getAll());
}

export async function put(nome, valor) {
  return reqP((await store(nome, 'readwrite')).put(valor));
}

export async function del(nome, chave) {
  return reqP((await store(nome, 'readwrite')).delete(chave));
}

/** Registros de um mês (YYYY-MM) usando o índice de data */
export async function doMes(nome, mes) {
  const s = await store(nome);
  const range = IDBKeyRange.bound(`${mes}-01`, `${mes}-31￿`);
  return reqP(s.index('data').getAll(range));
}

// ---- Atalhos de domínio ----

export async function getPerfil() {
  return get('perfil', 'motorista');
}

export async function salvarPerfil(dados) {
  const atual = (await getPerfil()) || { id: 'motorista', criadoEm: new Date().toISOString() };
  return put('perfil', { ...atual, ...dados, id: 'motorista' });
}

export async function getConfig(chave, padrao = null) {
  const r = await get('config', chave);
  return r ? r.valor : padrao;
}

export async function setConfig(chave, valor) {
  return put('config', { chave, valor });
}

/** Veículos ordenados por apelido (arquivados por último) */
export async function getVeiculos({ incluirArquivados = true } = {}) {
  const lista = await getAll('veiculos');
  return lista
    .filter((v) => incluirArquivados || v.ativo !== false)
    .sort((a, b) => (a.ativo === false) - (b.ativo === false) || a.apelido.localeCompare(b.apelido, 'pt-BR'));
}

/** Verso do boletim (itens do veículo, observações, autorizado por) de um mês + veículo */
export async function getBoletim(mes, veiculoId) {
  return (await get('boletins', `${mes}|${veiculoId}`)) || { id: `${mes}|${veiculoId}`, mes, veiculoId };
}

export async function salvarBoletim(mes, veiculoId, dados) {
  const atual = await getBoletim(mes, veiculoId);
  return put('boletins', { ...atual, ...dados, id: `${mes}|${veiculoId}`, mes, veiculoId });
}

export function boletimTemDados(b) {
  return !!(b && (b.observacoes || b.autorizadoPor || Object.values(b.itens || {}).some(Boolean)));
}

// ---- Migração v1 -> v2: dados sem veículo passam para um veículo criado a partir da placa ----

export async function migrarParaVeiculos() {
  const [perfil, veiculos, viagens, abast, oleo, meses] = await Promise.all([
    getPerfil(), getAll('veiculos'), getAll('viagens'), getAll('abastecimentos'), getAll('oleo'), getAll('meses'),
  ]);
  const orfaos = [
    ...viagens.map((r) => ['viagens', r]),
    ...abast.map((r) => ['abastecimentos', r]),
    ...oleo.map((r) => ['oleo', r]),
  ].filter(([, r]) => !r.veiculoId);
  if (!orfaos.length && !meses.length) return false;

  const placaMes = Object.fromEntries(meses.map((m) => [m.mes, (m.placa || '').toUpperCase()]));
  const padrao = (perfil?.placaPadrao || '').toUpperCase();
  const porPlaca = new Map(veiculos.map((v) => [v.placa, v]));
  const veiculoDaPlaca = async (placa) => {
    if (porPlaca.has(placa)) return porPlaca.get(placa);
    const v = {
      id: (crypto.randomUUID ? crypto.randomUUID() : `v${Date.now()}${Math.random()}`),
      apelido: placa ? `Veículo ${placa}` : 'Meu veículo',
      tipo: 'carro', modelo: '', placa, ativo: true, criadoEm: new Date().toISOString(),
    };
    await put('veiculos', v);
    porPlaca.set(placa, v);
    return v;
  };

  for (const [nome, r] of orfaos) {
    const v = await veiculoDaPlaca(placaMes[r.data.slice(0, 7)] || padrao);
    await put(nome, { ...r, veiculoId: v.id });
  }
  for (const m of meses) {
    const temVerso = m.observacoes || m.autorizadoPor || Object.values(m.itens || {}).some(Boolean);
    if (temVerso) {
      const v = await veiculoDaPlaca(m.placa ? m.placa.toUpperCase() : padrao);
      await salvarBoletim(m.mes, v.id, { itens: m.itens || {}, observacoes: m.observacoes || '', autorizadoPor: m.autorizadoPor || '' });
    }
    await del('meses', m.mes);
  }
  return true;
}

// ---- Backup completo ----

export async function exportarTudo() {
  const dados = {};
  for (const s of STORES) dados[s] = await getAll(s);
  return dados;
}

export async function substituirTudo(dados) {
  const db = await abrir();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORES, 'readwrite');
    for (const s of STORES) {
      const os = tx.objectStore(s);
      os.clear();
      for (const item of dados[s] || []) os.put(item);
    }
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
