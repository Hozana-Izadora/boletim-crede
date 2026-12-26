// Backup manual: gera um arquivo JSON e abre o menu de compartilhar (escolher Google Drive)
import * as db from './db.js';
import { hojeISO, compartilharOuBaixar } from './utils.js';

const APP = 'boletim-crede18';
const SCHEMA = 2; // 2 = cadastro de veículos

export async function exportarBackup() {
  const dados = await db.exportarTudo();
  const conteudo = { app: APP, schema: SCHEMA, geradoEm: new Date().toISOString(), dados };
  const blob = new Blob([JSON.stringify(conteudo, null, 1)], { type: 'application/json' });
  const nome = `boletim-backup-${hojeISO()}.json`;
  const r = await compartilharOuBaixar(blob, nome, 'Backup do Boletim de Tráfego');
  if (r !== 'cancelado') await db.setConfig('ultimoBackup', new Date().toISOString());
  return r;
}

/** Lê e valida o arquivo; retorna resumo para confirmação */
export async function lerBackup(file) {
  let json;
  try {
    json = JSON.parse(await file.text());
  } catch {
    throw new Error('Arquivo inválido: não é um backup do app.');
  }
  if (json?.app !== APP || typeof json.dados !== 'object') {
    throw new Error('Este arquivo não é um backup do Boletim de Tráfego.');
  }
  if (json.schema > SCHEMA) throw new Error('Backup feito por uma versão mais nova do app. Atualize o app.');
  for (const s of db.STORES) {
    if (json.dados[s] && !Array.isArray(json.dados[s])) throw new Error('Backup corrompido.');
  }
  return {
    json,
    resumo: {
      geradoEm: json.geradoEm,
      viagens: (json.dados.viagens || []).length,
      motorista: (json.dados.perfil || [])[0]?.nome || '',
    },
  };
}

/** Junta os registros do arquivo aos atuais; tudo vai para a fila de envio ao servidor */
export async function restaurarBackup(json) {
  const dados = { ...json.dados };
  // veículo do arquivo com a mesma placa de um já cadastrado: usa o cadastrado
  const porPlaca = new Map((await db.getAll('veiculos')).map((v) => [v.placa, v.id]));
  const troca = {};
  dados.veiculos = (dados.veiculos || []).filter((v) => {
    const id = porPlaca.get(v.placa);
    if (id && id !== v.id) { troca[v.id] = id; return false; }
    return true;
  });
  const novoId = (vid) => troca[vid] || vid;
  for (const s of ['viagens', 'abastecimentos', 'oleo']) {
    dados[s] = (dados[s] || []).map((r) => (r.veiculoId ? { ...r, veiculoId: novoId(r.veiculoId) } : r));
  }
  dados.boletins = (dados.boletins || []).map((b) => (b.veiculoId
    ? { ...b, veiculoId: novoId(b.veiculoId), id: `${b.mes}|${novoId(b.veiculoId)}` } : b));

  const placaAntiga = (dados.perfil || [])[0]?.placaPadrao;
  if (placaAntiga) await db.salvarPerfil({ placaPadrao: placaAntiga });
  await db.importarDados(dados);
  await db.migrarParaVeiculos(); // backups antigos (sem veículos) são convertidos
  await db.setConfig('ultimoBackup', json.geradoEm || new Date().toISOString());
}
