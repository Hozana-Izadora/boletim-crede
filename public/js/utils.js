// Utilitários gerais: datas, números, DOM

export const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

const pad = (n) => String(n).padStart(2, '0');

export function hojeISO(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function agoraHora(d = new Date()) {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function mesDe(dataISO) {
  return dataISO.slice(0, 7); // YYYY-MM
}

export function mesAtual() {
  return mesDe(hojeISO());
}

export function nomeMes(mes) {
  const [a, m] = mes.split('-').map(Number);
  const n = MESES[m - 1];
  return `${n[0].toUpperCase()}${n.slice(1)} de ${a}`;
}

// Itens do veículo (verso da folha), na ordem das 3 colunas do modelo
export const ITENS_VEICULO = [
  ['chave', 'CHAVE DO VEÍCULO'], ['calotas', 'CALOTAS'], ['rodas', 'RODAS'],
  ['bagageiro', 'BAGAGEIRO'], ['radio', 'RÁDIO C/CD PLAYER'],
  ['portaLuvas', 'OBJETOS PORTA-LUVAS'], ['tapetes', 'TAPETES'], ['extintor', 'EXTINTOR'],
  ['estepe', 'ESTEPE'], ['ferramentas', 'FERRAMENTAS'],
  ['chaveRodas', 'CHAVE DE RODAS'], ['triangulo', 'TRIÂNGULO'], ['antena', 'ANTENA'],
  ['macaco', 'MACACO'], ['documentos', 'DOCUMENTOS'],
];

export function nomeMesCurto(mes) {
  const [a, m] = mes.split('-').map(Number);
  return `${MESES[m - 1].toUpperCase()}/${a}`;
}

export function somarMes(mes, delta) {
  const [a, m] = mes.split('-').map(Number);
  const d = new Date(a, m - 1 + delta, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

export function diasNoMes(mes) {
  const [a, m] = mes.split('-').map(Number);
  return new Date(a, m, 0).getDate();
}

export function dataBR(dataISO) {
  if (!dataISO) return '';
  const [a, m, d] = dataISO.split('-');
  return `${d}/${m}/${a}`;
}

export function dataExtenso(dataISO) {
  const [a, m, d] = dataISO.split('-').map(Number);
  const dt = new Date(a, m - 1, d);
  return dt.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
}

export function numOuNull(v) {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

/** Km do dia de uma viagem: chegada - saída (null se incompleta) */
export function kmViagem(v) {
  if (v.kmSaida == null || v.kmChegada == null) return null;
  return v.kmChegada - v.kmSaida;
}

export function somaKm(viagens) {
  return viagens.reduce((t, v) => t + (kmViagem(v) > 0 ? kmViagem(v) : 0), 0);
}

export function fmtKm(n) {
  if (n == null) return '';
  return Number(n).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
}

export function fmtLitros(n) {
  if (n == null) return '';
  return Number(n).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
}

export function ordenarViagens(lista) {
  return [...lista].sort((a, b) =>
    a.data.localeCompare(b.data) ||
    (a.horaSaida || '').localeCompare(b.horaSaida || '') ||
    (a.kmSaida ?? 0) - (b.kmSaida ?? 0));
}

export function uid() {
  return (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function primeiroNome(nome) {
  return (nome || '').trim().split(/\s+/)[0] || '';
}

let toastTimer;
export function toast(msg, tipo = 'ok') {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = `toast show ${tipo}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.className = 'toast'), 2800);
}

/** Compartilha um arquivo (Drive, WhatsApp...) ou baixa como fallback */
export async function compartilharOuBaixar(blob, nome, titulo) {
  const file = new File([blob], nome, { type: blob.type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: titulo });
      return 'compartilhado';
    } catch (e) {
      if (e.name === 'AbortError') return 'cancelado';
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = nome;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return 'baixado';
}

/** Nome comparável: minúsculas, sem acentos, espaços simples (igual ao servidor) */
export function normalizarNome(nome) {
  return String(nome || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim();
}

/** A viagem da agenda é minha? Pelo cadastro (motoristaId) ou pelo nome */
export function ehMinha(item, perfil) {
  if (!item || !perfil) return false;
  if (item.motoristaId && perfil.usuarioId) return item.motoristaId === perfil.usuarioId;
  return !!item.motoristaNome && normalizarNome(item.motoristaNome) === normalizarNome(perfil.nome);
}
