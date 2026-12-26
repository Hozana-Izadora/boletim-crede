// Chamadas à API do servidor (mesmo endereço do app)
import * as db from './db.js';

export class ErroApi extends Error {
  constructor(msg, status = 0) {
    super(msg);
    this.status = status;
    this.offline = status === 0;
  }
}

export async function getSessao() {
  return db.getConfig('sessao');
}

export async function api(caminho, { method = 'GET', body, token } = {}) {
  const t = token ?? (await getSessao())?.token;
  let res;
  try {
    res = await fetch(new URL(`api${caminho}`, location.href), {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(t ? { Authorization: `Bearer ${t}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw new ErroApi('Sem conexão com o servidor.', 0);
  }
  let json = null;
  try { json = await res.json(); } catch { /* resposta sem JSON */ }
  if (!res.ok) throw new ErroApi(json?.erro || `Erro ${res.status}`, res.status);
  return json;
}
