// Cadastro de veículos: tipos, formulário reutilizável e modal de cadastro/edição
import * as db from './db.js';
import { esc, uid, toast } from './utils.js';
import { abrirModal, fecharModal, confirmar } from './app.js';

export const TIPOS = [
  { id: 'carro', nome: 'Carro', icone: '🚗' },
  { id: 'caminhonete', nome: 'Caminhonete', icone: '🛻' },
  { id: 'van', nome: 'Van', icone: '🚐' },
  { id: 'micro', nome: 'Micro-ônibus', icone: '🚌' },
  { id: 'onibus', nome: 'Ônibus', icone: '🚍' },
  { id: 'outro', nome: 'Outro', icone: '🚙' },
];

export function tipoDe(v) {
  return TIPOS.find((t) => t.id === v?.tipo) || TIPOS[TIPOS.length - 1];
}

export function icone(v) {
  return tipoDe(v).icone;
}

/** "🚍 Ônibus escolar" */
export function rotulo(v) {
  return v ? `${icone(v)} ${v.apelido}` : 'Veículo não informado';
}

/** "Ônibus · Marcopolo Volare · ABC1D23" */
export function descricao(v) {
  if (!v) return '';
  return [tipoDe(v).nome, v.modelo, v.placa].filter(Boolean).join(' · ');
}

/** Campos do formulário de veículo (usado no 1º acesso e no modal) */
export function camposVeiculo(v = {}, p = 've') {
  const tipoAtual = v.tipo || 'carro';
  return `
    <div class="campo"><label for="${p}Apelido">Apelido do veículo</label>
      <input type="text" id="${p}Apelido" required maxlength="30" value="${esc(v.apelido || '')}" placeholder="Ex.: Ônibus escolar, Hilux branca">
      <div class="ajuda">Um nome fácil para reconhecer o veículo.</div></div>
    <div class="campo"><label>Tipo</label>
      <div class="chips chips-3" role="radiogroup">
        ${TIPOS.map((t) => `
          <label class="chip">
            <input type="radio" name="${p}Tipo" value="${t.id}" ${t.id === tipoAtual ? 'checked' : ''}>
            <span><i>${t.icone}</i>${t.nome}</span>
          </label>`).join('')}
      </div></div>
    <div class="linha-2">
      <div class="campo"><label for="${p}Modelo">Modelo</label>
        <input type="text" id="${p}Modelo" maxlength="40" value="${esc(v.modelo || '')}" placeholder="Ex.: Volare W9"></div>
      <div class="campo"><label for="${p}Placa">Placa</label>
        <input type="text" id="${p}Placa" required maxlength="8" autocapitalize="characters" value="${esc(v.placa || '')}" placeholder="ABC1D23"></div>
    </div>`;
}

/** Lê e valida os campos; retorna { dados } ou { erro, campo } */
export function lerCampos(raiz, p = 've') {
  const apelido = raiz.querySelector(`#${p}Apelido`).value.trim();
  const placa = raiz.querySelector(`#${p}Placa`).value.trim().toUpperCase().replace(/[\s-]/g, '');
  const modelo = raiz.querySelector(`#${p}Modelo`).value.trim();
  const tipo = raiz.querySelector(`input[name="${p}Tipo"]:checked`)?.value || 'carro';
  if (!apelido) return { erro: 'Informe um apelido para o veículo', campo: `#${p}Apelido` };
  if (!placa) return { erro: 'Informe a placa do veículo', campo: `#${p}Placa` };
  return { dados: { apelido, tipo, modelo, placa } };
}

/** Salva novo veículo ou atualiza existente; impede placa duplicada */
export async function salvarVeiculo(dados, existente = null) {
  const todos = await db.getAll('veiculos');
  const dup = todos.find((v) => v.placa === dados.placa && v.id !== existente?.id);
  if (dup) throw new Error(`A placa ${dados.placa} já está cadastrada (${dup.apelido})`);
  const v = existente
    ? { ...existente, ...dados }
    : { id: uid(), ...dados, ativo: true, criadoEm: new Date().toISOString() };
  await db.put('veiculos', v);
  return v;
}

async function usosDoVeiculo(id) {
  const [vi, ab, ol] = await Promise.all([db.getAll('viagens'), db.getAll('abastecimentos'), db.getAll('oleo')]);
  return [...vi, ...ab, ...ol].filter((r) => r.veiculoId === id).length;
}

/** Modal de cadastro/edição. aoSalvar(veiculo) é chamado depois de salvar/arquivar/excluir. */
export function abrirFormVeiculo(veiculo, aoSalvar) {
  const novo = !veiculo;
  const dlg = abrirModal(`
    <form id="fVeiculo" novalidate autocomplete="off">
      <h2>${novo ? 'Novo veículo' : 'Editar veículo'}</h2>
      ${camposVeiculo(veiculo || {}, 'mv')}
      <div class="btns">
        <button type="submit" class="btn">Salvar</button>
        ${novo ? '' : `<button type="button" class="btn btn-sec" id="mvArquivar">${veiculo.ativo === false ? 'Reativar veículo' : 'Arquivar (não uso mais)'}</button>
          <button type="button" class="btn btn-perigo" id="mvExcluir">Excluir</button>`}
        <button type="button" class="btn-link" id="mvCancelar">Cancelar</button>
      </div>
    </form>`);
  const f = dlg.querySelector('#fVeiculo');
  dlg.querySelector('#mvCancelar').onclick = () => fecharModal();

  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const { dados, erro, campo } = lerCampos(f, 'mv');
    if (erro) { toast(erro, 'erro'); f.querySelector(campo)?.focus(); return; }
    try {
      const v = await salvarVeiculo(dados, veiculo);
      fecharModal();
      toast(novo ? 'Veículo cadastrado!' : 'Veículo atualizado!');
      aoSalvar?.(v);
    } catch (err) {
      toast(err.message, 'erro');
    }
  });

  dlg.querySelector('#mvArquivar')?.addEventListener('click', async () => {
    const v = { ...veiculo, ativo: veiculo.ativo === false };
    await db.put('veiculos', v);
    fecharModal();
    toast(v.ativo ? 'Veículo reativado' : 'Veículo arquivado. Os registros continuam salvos.');
    aoSalvar?.(v);
  });

  dlg.querySelector('#mvExcluir')?.addEventListener('click', async () => {
    const usos = await usosDoVeiculo(veiculo.id);
    fecharModal();
    if (usos) {
      toast(`Este veículo tem ${usos} registro(s). Use "Arquivar" em vez de excluir.`, 'erro');
      return;
    }
    if (await confirmar(`Excluir ${veiculo.apelido}?`, 'Essa ação não pode ser desfeita.', 'Excluir')) {
      await db.del('veiculos', veiculo.id);
      toast('Veículo excluído');
      aoSalvar?.(null);
    }
  });
}
