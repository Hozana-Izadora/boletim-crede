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

export async function restaurarBackup(json) {
  const dados = { ...json.dados };
  // mantém a data do último backup como a do arquivo restaurado
  dados.config = (dados.config || []).filter((c) => c.chave !== 'ultimoBackup');
  dados.config.push({ chave: 'ultimoBackup', valor: json.geradoEm || new Date().toISOString() });
  await db.substituirTudo(dados);
  await db.migrarParaVeiculos(); // backups antigos (sem veículos) são convertidos
}
