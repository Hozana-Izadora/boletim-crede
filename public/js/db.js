// Armazenamento local com IndexedDB (funciona offline). As alterações das stores
// sincronizadas entram na fila "pendentes" e são enviadas ao servidor por sync.js.

const DB_NOME = 'boletim-crede18';
const DB_VERSAO = 3;
/** Stores incluídas no backup em arquivo */
export const STORES = ['perfil', 'veiculos', 'viagens', 'abastecimentos', 'oleo', 'boletins', 'meses'];
/** Stores guardadas também no servidor */
export const SINCRONIZADAS = ['veiculos', 'viagens', 'abastecimentos', 'oleo', 'boletins', 'agenda'];
const TODAS = [...STORES, 'config', 'agenda', 'pendentes'];
const ehSync = (nome) => SINCRONIZADAS.includes(nome);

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
      criar('agenda', 'id', true);      // v3: agenda compartilhada (vem do servidor)
      criar('pendentes', 'chave');      // v3: fila de alterações a enviar ("store|id")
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

function txP(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

async function store(nome, modo = 'readonly') {
  const db = await abrir();
  return db.transaction(nome, modo).objectStore(nome);
}

const visivel = (r) => r && !r.excluido;

// ---- Avisos de alteração (sync.js agenda o envio) ----
const ouvintes = new Set();
export function aoAlterar(fn) { ouvintes.add(fn); }
const avisar = () => ouvintes.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } });

let seqLocal = 0;
const proximoSeq = () => Date.now() * 1000 + (seqLocal = (seqLocal + 1) % 1000);

/** Grava registros e, nas stores sincronizadas, coloca cada um na fila de envio */
async function gravar(nome, registros) {
  const db = await abrir();
  const sync = ehSync(nome);
  const tx = db.transaction(sync ? [nome, 'pendentes'] : [nome], 'readwrite');
  const agora = new Date().toISOString();
  for (const r of registros) {
    const valor = sync ? { ...r, atualizadoEm: agora } : r;
    tx.objectStore(nome).put(valor);
    if (sync) tx.objectStore('pendentes').put({ chave: `${nome}|${valor.id}`, store: nome, id: valor.id, seq: proximoSeq() });
  }
  await txP(tx);
  if (sync && registros.length) avisar();
}

export async function get(nome, chave) {
  const r = await reqP((await store(nome)).get(chave));
  return visivel(r) ? r : undefined;
}

export async function getAll(nome) {
  return (await reqP((await store(nome)).getAll())).filter(visivel);
}

export async function put(nome, valor) {
  await gravar(nome, [valor]);
  return valor.id ?? valor.chave ?? valor.mes;
}

/** Exclui. Nas stores sincronizadas vira marca "excluido" para chegar aos outros aparelhos. */
export async function del(nome, chave) {
  if (!ehSync(nome)) return reqP((await store(nome, 'readwrite')).delete(chave));
  const atual = await reqP((await store(nome)).get(chave));
  if (atual && !atual.excluido) await gravar(nome, [{ ...atual, excluido: true }]);
}

/** Registros de um mês (YYYY-MM) usando o índice de data */
export async function doMes(nome, mes) {
  const s = await store(nome);
  const range = IDBKeyRange.bound(`${mes}-01`, `${mes}-31\uffff`);
  return (await reqP(s.index('data').getAll(range))).filter(visivel);
}

// ---- Usados pela sincronização ----

export async function getBruto(nome, chave) {
  return reqP((await store(nome)).get(chave));
}

export async function listarPendentes() {
  return reqP((await store('pendentes')).getAll());
}

export async function contarPendentes() {
  return reqP((await store('pendentes')).count());
}

/** Tira da fila o que foi enviado, se não foi alterado de novo durante o envio */
export async function removerPendentes(enviados) {
  const db = await abrir();
  const tx = db.transaction('pendentes', 'readwrite');
  const s = tx.objectStore('pendentes');
  for (const p of enviados) {
    const req = s.get(p.chave);
    req.onsuccess = () => { if (req.result && req.result.seq === p.seq) s.delete(p.chave); };
  }
  await txP(tx);
}

/** Aplica o que veio do servidor (sem voltar para a fila). Retorna quantos registros mudaram. */
export async function aplicarDoServidor(mudancas) {
  const db = await abrir();
  const nomes = Object.keys(mudancas || {}).filter(ehSync);
  if (!nomes.length) return 0;
  const tx = db.transaction([...nomes, 'pendentes'], 'readwrite');
  const fila = tx.objectStore('pendentes');
  let n = 0;
  for (const nome of nomes) {
    const s = tx.objectStore(nome);
    for (const r of mudancas[nome]) {
      const req = fila.get(`${nome}|${r.id}`);
      req.onsuccess = () => {
        if (req.result) return; // alteração local ainda não enviada: ela prevalece
        const atual = s.get(r.id);
        atual.onsuccess = () => {
          const a = atual.result;
          if (a && a.atualizadoEm === r.atualizadoEm && !!a.excluido === !!r.excluido) return;
          if (r.excluido) { if (a) { s.delete(r.id); n++; } } else { s.put(r); n++; }
        };
      };
    }
  }
  await txP(tx);
  return n;
}

/** Coloca todos os registros pessoais na fila (dados antigos deste celular ou backup restaurado) */
export async function marcarTudoPendente() {
  for (const nome of SINCRONIZADAS.filter((n) => n !== 'agenda')) {
    const todos = await reqP((await store(nome)).getAll());
    if (todos.length) await gravar(nome, todos);
  }
}

/** Apaga todos os dados deste celular (ao sair da conta) */
export async function limparTudo() {
  const db = await abrir();
  const tx = db.transaction(TODAS, 'readwrite');
  for (const s of TODAS) tx.objectStore(s).clear();
  await txP(tx);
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

/** Importa um backup: os registros são gravados (e enviados ao servidor) sem apagar os atuais */
export async function importarDados(dados) {
  for (const s of STORES.filter((n) => n !== 'perfil')) {
    const lista = (dados[s] || []).filter((r) => r && typeof r === 'object' && !r.excluido);
    if (lista.length) await gravar(s, lista);
  }
}
