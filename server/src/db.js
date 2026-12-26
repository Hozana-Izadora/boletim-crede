// Conexão com o Postgres e migrações automáticas na inicialização
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

// Datas (tipo date) voltam como texto "AAAA-MM-DD", sem conversão de fuso
pg.types.setTypeParser(1082, (v) => v);

export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,
});

pool.on('error', (err) => console.error('Erro no pool do Postgres', err));

export const query = (sql, params) => pool.query(sql, params);

/** Executa fn dentro de uma transação */
export async function transacao(fn) {
  const cliente = await pool.connect();
  try {
    await cliente.query('BEGIN');
    const r = await fn(cliente);
    await cliente.query('COMMIT');
    return r;
  } catch (err) {
    await cliente.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    cliente.release();
  }
}

const espera = (ms) => new Promise((r) => setTimeout(r, ms));

/** Aguarda o banco aceitar conexões (o contêiner do Postgres pode demorar a subir) */
export async function aguardarBanco(tentativas = 30) {
  for (let i = 1; ; i++) {
    try {
      await pool.query('SELECT 1');
      return;
    } catch (err) {
      if (i >= tentativas) throw err;
      console.log(`Aguardando o banco de dados... (${i})`);
      await espera(2000);
    }
  }
}

/** Aplica, em ordem, os arquivos .sql de migrations/ que ainda não foram aplicados */
export async function migrar() {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');
  await pool.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    nome text PRIMARY KEY, aplicado_em timestamptz NOT NULL DEFAULT now())`);
  const feitas = new Set((await pool.query('SELECT nome FROM schema_migrations')).rows.map((r) => r.nome));
  const arquivos = (await fs.readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
  for (const arq of arquivos) {
    if (feitas.has(arq)) continue;
    const sql = await fs.readFile(path.join(dir, arq), 'utf8');
    await transacao(async (c) => {
      await c.query(sql);
      await c.query('INSERT INTO schema_migrations (nome) VALUES ($1)', [arq]);
    });
    console.log(`Migração aplicada: ${arq}`);
  }
}
