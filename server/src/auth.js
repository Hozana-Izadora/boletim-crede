// Login por nome + PIN, sessões por token e limite de tentativas
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { query } from './db.js';

const scrypt = promisify(crypto.scrypt);

/** Nome comparável: minúsculas, sem acentos, espaços simples */
export function normalizarNome(nome) {
  return String(nome || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Nome para exibição: espaços simples, até 80 caracteres */
export function limparNome(nome) {
  return String(nome || '').replace(/\s+/g, ' ').trim().slice(0, 80);
}

export const pinValido = (pin) => /^\d{4,6}$/.test(String(pin || ''));

export async function gerarHashPin(pin) {
  const sal = crypto.randomBytes(16);
  const hash = await scrypt(String(pin), sal, 32);
  return `${sal.toString('hex')}:${hash.toString('hex')}`;
}

export async function conferirPin(pin, armazenado) {
  const [salHex, hashHex] = String(armazenado || '').split(':');
  if (!salHex || !hashHex) return false;
  const esperado = Buffer.from(hashHex, 'hex');
  const hash = await scrypt(String(pin), Buffer.from(salHex, 'hex'), esperado.length);
  return crypto.timingSafeEqual(hash, esperado);
}

const hashToken = (t) => crypto.createHash('sha256').update(t).digest('hex');

export async function criarSessao(usuarioId) {
  const token = crypto.randomBytes(32).toString('base64url');
  await query('INSERT INTO sessoes (token_hash, usuario_id) VALUES ($1, $2)', [hashToken(token), usuarioId]);
  return token;
}

export async function encerrarSessao(token) {
  await query('DELETE FROM sessoes WHERE token_hash = $1', [hashToken(token)]);
}

function tokenDe(req) {
  const h = req.get('authorization') || '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : '';
}

/** Middleware: exige sessão válida e coloca o usuário em req.usuario */
export async function exigirLogin(req, res, next) {
  try {
    const token = tokenDe(req);
    if (!token) return res.status(401).json({ erro: 'Faça login novamente.' });
    const { rows } = await query(
      `UPDATE sessoes s SET ultimo_uso = now()
         FROM usuarios u
        WHERE s.token_hash = $1 AND u.id = s.usuario_id
          AND s.ultimo_uso > now() - interval '180 days'
       RETURNING u.id, u.nome`,
      [hashToken(token)],
    );
    if (!rows.length) return res.status(401).json({ erro: 'Sessão expirada. Faça login novamente.' });
    req.usuario = rows[0];
    req.token = token;
    next();
  } catch (err) {
    next(err);
  }
}

// ---- Limite de tentativas (memória): 5 erros em 15 min bloqueiam por 15 min ----
const LIMITE = 5;
const JANELA_MS = 15 * 60 * 1000;
const tentativas = new Map();

export function bloqueado(chave) {
  const t = tentativas.get(chave);
  if (!t) return 0;
  if (Date.now() - t.inicio > JANELA_MS) { tentativas.delete(chave); return 0; }
  return t.erros >= LIMITE ? Math.ceil((t.inicio + JANELA_MS - Date.now()) / 60000) : 0;
}

export function registrarErro(chave) {
  const t = tentativas.get(chave);
  if (!t || Date.now() - t.inicio > JANELA_MS) tentativas.set(chave, { inicio: Date.now(), erros: 1 });
  else t.erros++;
}

export const limparErros = (chave) => tentativas.delete(chave);

setInterval(() => {
  const agora = Date.now();
  for (const [k, t] of tentativas) if (agora - t.inicio > JANELA_MS) tentativas.delete(k);
}, JANELA_MS).unref();
