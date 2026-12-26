// Troca o PIN de um usuário que esqueceu (e desconecta os aparelhos dele).
// Uso na VPS:  docker compose exec app node scripts/resetar-pin.js "Nome do Motorista" 1234
//   Listar:    docker compose exec app node scripts/resetar-pin.js --listar
import { pool, query } from '../src/db.js';
import { gerarHashPin, normalizarNome, pinValido } from '../src/auth.js';

const [nome, pin] = process.argv.slice(2);

try {
  if (nome === '--listar') {
    const { rows } = await query('SELECT nome, criado_em FROM usuarios ORDER BY nome');
    for (const r of rows) console.log(`- ${r.nome} (desde ${r.criado_em.toLocaleDateString('pt-BR')})`);
    if (!rows.length) console.log('Nenhum usuário cadastrado.');
  } else {
    if (!nome || !pinValido(pin)) {
      console.error('Uso: node scripts/resetar-pin.js "Nome do Motorista" 1234   (PIN de 4 a 6 números)');
      process.exitCode = 1;
    } else {
      const { rows } = await query('UPDATE usuarios SET pin_hash = $1 WHERE nome_norm = $2 RETURNING id, nome',
        [await gerarHashPin(pin), normalizarNome(nome)]);
      if (!rows.length) {
        console.error(`Usuário "${nome}" não encontrado. Use --listar para ver os nomes.`);
        process.exitCode = 1;
      } else {
        await query('DELETE FROM sessoes WHERE usuario_id = $1', [rows[0].id]);
        console.log(`PIN de ${rows[0].nome} alterado. Entre novamente no app com o novo PIN.`);
      }
    }
  }
} finally {
  await pool.end();
}
