// Servidor do Boletim de Tráfego: API (/api) + arquivos do app (public/)
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { aguardarBanco, migrar, query } from './db.js';
import {
  bloqueado, conferirPin, criarSessao, encerrarSessao, exigirLogin, gerarHashPin,
  limparErros, limparNome, normalizarNome, pinValido, registrarErro,
} from './auth.js';
import { sincronizar } from './sync.js';

const PORTA = Number(process.env.PORT) || 3000;
const CONVITE = process.env.CODIGO_CONVITE || '';
const PUBLICO = process.env.PUBLIC_DIR
  || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1); // atrás do Caddy

app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'Content-Security-Policy': [
      "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:", "connect-src 'self'", "object-src 'none'",
      "base-uri 'self'", "frame-ancestors 'none'", "form-action 'self'",
    ].join('; '),
  });
  next();
});

const api = express.Router();
api.use(express.json({ limit: '5mb' }));
api.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const usuarioPublico = (u) => ({ id: u.id, nome: u.nome });

/** Compara textos sem vazar o tamanho/conteúdo pelo tempo de resposta */
function textoIgual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

api.get('/saude', async (req, res) => {
  try {
    await query('SELECT 1');
    res.json({ ok: true });
  } catch {
    res.status(503).json({ ok: false });
  }
});

api.post('/cadastro', async (req, res, next) => {
  try {
    const nome = limparNome(req.body?.nome);
    const nomeNorm = normalizarNome(nome);
    const { pin, convite } = req.body || {};
    const chave = `${req.ip}|cadastro`;
    const min = bloqueado(chave);
    if (min) return res.status(429).json({ erro: `Muitas tentativas. Tente de novo em ${min} min.` });
    if (!CONVITE) return res.status(503).json({ erro: 'Cadastro desativado: defina CODIGO_CONVITE no servidor.' });
    if (!textoIgual(String(convite || '').trim(), CONVITE)) {
      registrarErro(chave);
      await espera(400);
      return res.status(403).json({ erro: 'Código de convite incorreto.' });
    }
    if (nomeNorm.length < 3) return res.status(400).json({ erro: 'Informe seu nome completo.' });
    if (!pinValido(pin)) return res.status(400).json({ erro: 'O PIN deve ter de 4 a 6 números.' });

    const existe = await query('SELECT 1 FROM usuarios WHERE nome_norm = $1', [nomeNorm]);
    if (existe.rowCount) return res.status(409).json({ erro: 'Já existe um acesso com esse nome. Use "Entrar".' });

    const id = crypto.randomUUID();
    await query('INSERT INTO usuarios (id, nome, nome_norm, pin_hash) VALUES ($1, $2, $3, $4)',
      [id, nome, nomeNorm, await gerarHashPin(pin)]);
    const token = await criarSessao(id);
    limparErros(chave);
    res.status(201).json({ token, usuario: { id, nome } });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ erro: 'Já existe um acesso com esse nome.' });
    next(err);
  }
});

api.post('/login', async (req, res, next) => {
  try {
    const nomeNorm = normalizarNome(req.body?.nome);
    const pin = String(req.body?.pin || '');
    const chave = `${req.ip}|${nomeNorm}`;
    const min = bloqueado(chave);
    if (min) return res.status(429).json({ erro: `Muitas tentativas erradas. Tente de novo em ${min} min.` });

    const { rows } = await query('SELECT id, nome, pin_hash FROM usuarios WHERE nome_norm = $1', [nomeNorm]);
    const ok = rows.length && pinValido(pin) && (await conferirPin(pin, rows[0].pin_hash));
    if (!ok) {
      registrarErro(chave);
      await espera(400);
      return res.status(401).json({ erro: 'Nome ou PIN incorretos.' });
    }
    limparErros(chave);
    const token = await criarSessao(rows[0].id);
    res.json({ token, usuario: usuarioPublico(rows[0]) });
  } catch (err) {
    next(err);
  }
});

api.post('/logout', exigirLogin, async (req, res, next) => {
  try {
    await encerrarSessao(req.token);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

api.get('/eu', exigirLogin, (req, res) => res.json({ usuario: usuarioPublico(req.usuario) }));

api.get('/motoristas', exigirLogin, async (req, res, next) => {
  try {
    const { rows } = await query('SELECT id, nome FROM usuarios ORDER BY nome');
    res.json({ motoristas: rows });
  } catch (err) {
    next(err);
  }
});

api.post('/sync', exigirLogin, async (req, res, next) => {
  try {
    res.json(await sincronizar(req.usuario.id, req.body));
  } catch (err) {
    next(err);
  }
});

api.use((req, res) => res.status(404).json({ erro: 'Rota não encontrada.' }));

// eslint-disable-next-line no-unused-vars
api.use((err, req, res, next) => {
  if (err.type === 'entity.too.large') return res.status(413).json({ erro: 'Dados grandes demais.' });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ erro: 'JSON inválido.' });
  console.error(err);
  res.status(err.status || 500).json({ erro: err.status ? err.message : 'Erro no servidor.' });
});

app.use('/api', api);

// Arquivos do app. "no-cache" = o navegador sempre confere se há versão nova
// (o service worker é quem guarda tudo para uso offline).
app.use(express.static(PUBLICO, {
  index: 'index.html',
  setHeaders: (res) => res.set('Cache-Control', 'no-cache'),
}));
app.use((req, res) => res.status(404).send('Não encontrado'));

await aguardarBanco();
await migrar();
app.listen(PORTA, () => console.log(`Boletim de Tráfego rodando na porta ${PORTA}`));
