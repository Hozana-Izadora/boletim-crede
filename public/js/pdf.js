// Gera o PDF do "Boletim Diário de Tráfego" no layout da folha impressa (A4 retrato)
import * as db from './db.js';
import {
  diasNoMes, nomeMesCurto, ordenarViagens, somaKm, fmtKm, fmtLitros, dataBR, ITENS_VEICULO,
} from './utils.js';
import { tipoDe } from './veiculos.js';

/** Brasão + textos do Governo do Ceará à esquerda, logo CREDE 18 à direita */
function cabecalho(doc, brasao, logoCrede) {
  doc.addImage(brasao, 'PNG', MARGEM + 2, 7, 13.5, 18);
  const tx = MARGEM + 18;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17); doc.text('CEARÁ', tx, 15);
  doc.setFontSize(7.5); doc.text('GOVERNO DO ESTADO', tx + 0.5, 18.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6); doc.text('SECRETARIA DA EDUCAÇÃO', tx + 0.5, 21.5);
  doc.setFontSize(5); doc.text('18ª COORDENADORIA REGIONAL DE DESENVOLVIMENTO DA EDUCAÇÃO - CREDE 18', tx + 0.5, 24.2);
  const logoW = 44;
  doc.addImage(logoCrede, 'JPEG', LARG - MARGEM - logoW, 6, logoW, logoW * 1583 / 3497);
}

/** Faixa com borda e título centralizado (ex.: "ITENS DO VEÍCULO") */
function faixa(doc, texto, y, alt = 8) {
  doc.setLineWidth(0.25);
  doc.rect(MARGEM, y, LARG - 2 * MARGEM, alt);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(texto, LARG / 2, y + alt / 2 + 1.3, { align: 'center' });
  return y + alt;
}

/** Página 2: itens do veículo, observações/sinistro, solicitação de veículo */
function verso(doc, brasao, logoCrede, dadosMes, estiloBase) {
  cabecalho(doc, brasao, logoCrede);
  const itens = dadosMes.itens || {};
  let y = faixa(doc, 'ITENS DO VEÍCULO', 34) + 2;

  // 5 linhas x 3 grupos (ITEM | S | N)
  const marca = (k, v) => (itens[k] === v ? 'X' : '');
  const linhas = [];
  for (let i = 0; i < 5; i++) {
    const linha = [];
    for (let c = 0; c < 3; c++) {
      const [k, rot] = ITENS_VEICULO[c * 5 + i];
      linha.push(rot, marca(k, 'S'), marca(k, 'N'));
    }
    linhas.push(linha);
  }
  const larguraItem = (LARG - 2 * MARGEM) / 3 - 18;
  const colunas = {};
  for (let c = 0; c < 3; c++) {
    colunas[c * 3] = { cellWidth: larguraItem, fontStyle: 'bold' };
    colunas[c * 3 + 1] = { cellWidth: 9, halign: 'center', fontStyle: 'bold' };
    colunas[c * 3 + 2] = { cellWidth: 9, halign: 'center', fontStyle: 'bold' };
  }
  doc.autoTable({
    startY: y,
    margin: { left: MARGEM, right: MARGEM },
    theme: 'grid',
    head: [['ITEM', 'S', 'N', 'ITEM', 'S', 'N', 'ITEM', 'S', 'N']],
    body: linhas,
    styles: { ...estiloBase, fontSize: 8, cellPadding: 1.5, minCellHeight: 8 },
    headStyles: { ...estiloBase, fontStyle: 'bold', fontSize: 9, halign: 'center' },
    columnStyles: colunas,
  });
  y = doc.lastAutoTable.finalY + 5;

  // Observação na viagem / relatos de sinistro
  y = faixa(doc, 'OBSERVAÇÃO NA VIAGEM', y) + 2;
  const altCaixa = 62;
  doc.rect(MARGEM, y, LARG - 2 * MARGEM, altCaixa);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('RELATOS DE SINISTRO DO VEÍCULO', LARG / 2, y + 6, { align: 'center' });
  // linhas pautadas + texto das observações
  const yTexto = y + 14;
  const passo = 7;
  doc.setLineWidth(0.15);
  for (let ly = yTexto + 1.5; ly < y + altCaixa - 2; ly += passo) {
    doc.line(MARGEM + 3, ly, LARG - MARGEM - 3, ly);
  }
  if (dadosMes.observacoes) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    const maxLinhas = Math.floor((altCaixa - 16) / passo) + 1;
    const txt = doc.splitTextToSize(dadosMes.observacoes, LARG - 2 * MARGEM - 8).slice(0, maxLinhas);
    txt.forEach((t, i) => doc.text(t, MARGEM + 4, yTexto + i * passo));
  }
  y += altCaixa + 8;

  // Solicitação de veículo
  doc.autoTable({
    startY: y,
    margin: { left: MARGEM, right: MARGEM },
    theme: 'grid',
    head: [
      [{ content: 'SOLICITAÇÃO DE VEÍCULO', colSpan: 2 }],
      ['AUTORIZADO POR', 'CIENTE MOTORISTA'],
    ],
    body: [[dadosMes.autorizadoPor || '', '']],
    styles: { ...estiloBase, fontSize: 10, halign: 'center' },
    headStyles: { ...estiloBase, fontStyle: 'bold', fontSize: 10, halign: 'center', minCellHeight: 8 },
    bodyStyles: { minCellHeight: 22 },
    columnStyles: { 0: { cellWidth: (LARG - 2 * MARGEM) / 2 }, 1: { cellWidth: (LARG - 2 * MARGEM) / 2 } },
  });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('OBS.: SEMPRE OLHAR O ÓLEO DO MOTOR E ÁGUA DO RADIADOR', LARG / 2, ALT - 18, { align: 'center' });
}

const imgCache = {};

async function imagemDataURL(src) {
  if (imgCache[src]) return imgCache[src];
  const blob = await (await fetch(src)).blob();
  const url = await new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = reject;
    fr.readAsDataURL(blob);
  });
  imgCache[src] = url;
  return url;
}

function slug(s) {
  return (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

const PRETO = [0, 0, 0];
const MARGEM = 10;
const LARG = 210;
const ALT = 297;

/** PDF do mês de UM veículo. Retorna { blob, nome, veiculo, nViagens } */
export async function gerarPdfMes(mes, veiculoId) {
  if (!window.jspdf?.jsPDF) throw new Error('Biblioteca de PDF não carregada');
  const { jsPDF } = window.jspdf;

  const [perfil, veiculo, viagensMes, abastMes, oleoMes, dadosMes, brasao, logoCrede] = await Promise.all([
    db.getPerfil(),
    db.get('veiculos', veiculoId),
    db.doMes('viagens', mes),
    db.doMes('abastecimentos', mes),
    db.doMes('oleo', mes),
    db.getBoletim(mes, veiculoId),
    imagemDataURL('img/brasao.png'),
    imagemDataURL('img/logo-crede18.jpg'),
  ]);
  if (!veiculo) throw new Error('Veículo não encontrado');
  const doVeiculo = (lista) => lista.filter((r) => r.veiculoId === veiculoId);
  const viagens = doVeiculo(viagensMes);
  const abast = doVeiculo(abastMes);
  const oleo = doVeiculo(oleoMes);
  const placa = veiculo.placa;

  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  doc.setProperties({ title: `Boletim Diário de Tráfego - ${nomeMesCurto(mes)}`, author: perfil?.nome || '' });
  doc.setTextColor(...PRETO);

  // ---------- Cabeçalho ----------
  cabecalho(doc, brasao, logoCrede);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('BOLETIM DIÁRIO DE TRÁFEGO', LARG / 2, 33, { align: 'center' });

  // Motorista / Placa / Mês
  const yInfo = 40;
  doc.setFontSize(10);
  const campoInfo = (rotulo, valor, x, largura) => {
    doc.setFont('helvetica', 'bold');
    doc.text(rotulo, x, yInfo);
    const xv = x + doc.getTextWidth(rotulo) + 1.5;
    doc.setFont('helvetica', 'normal');
    doc.text(valor || '', xv + 1, yInfo - 0.6, { maxWidth: largura - 2 });
    doc.setLineWidth(0.25);
    doc.line(xv, yInfo + 0.6, xv + largura, yInfo + 0.6);
  };
  campoInfo('MOTORISTA:', (perfil?.nome || '').toUpperCase(), MARGEM, 72);
  campoInfo('PLACA:', (placa || '').toUpperCase(), 112, 24);
  campoInfo('MÊS:', nomeMesCurto(mes), 158, 32);

  // Identificação do veículo (tipo / modelo / apelido)
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'bold');
  doc.text('VEÍCULO:', MARGEM, yInfo + 5.5);
  doc.setFont('helvetica', 'normal');
  const descVeiculo = [tipoDe(veiculo).nome, veiculo.modelo, `(${veiculo.apelido})`].filter(Boolean).join(' - ').toUpperCase();
  doc.text(descVeiculo, MARGEM + doc.getTextWidth('VEÍCULO: ') + 1, yInfo + 5.5);

  // ---------- Tabela principal ----------
  const ord = ordenarViagens(viagens);
  const linhas = [];
  const nDias = diasNoMes(mes);
  for (let d = 1; d <= nDias; d++) {
    const dd = String(d).padStart(2, '0');
    const doDia = ord.filter((v) => v.data === `${mes}-${dd}`);
    if (!doDia.length) linhas.push([dd, '', '', '', '', '', '', '', '']);
    for (const v of doDia) {
      linhas.push([
        dd, v.horaSaida || '', fmtKm(v.kmSaida), v.localSaida || '', v.destino || '',
        fmtKm(v.kmChegada), v.horaChegada || '', '', '',
      ]);
    }
  }

  // espaço reservado: tabelas de combustível/óleo (~48mm) + rodapé (~22mm) + total (~6mm)
  const yTabela = 48;
  const espacoLinhas = ALT - MARGEM - 76 - yTabela - 9; // 9 = cabeçalho da tabela
  const altLinha = Math.max(4.2, Math.min(6.5, espacoLinhas / linhas.length));
  const fonte = altLinha < 5 ? 6.2 : 7;

  const estiloBase = {
    font: 'helvetica', textColor: PRETO, lineColor: PRETO, lineWidth: 0.2,
    fillColor: false, valign: 'middle',
  };

  doc.autoTable({
    startY: yTabela,
    margin: { left: MARGEM, right: MARGEM, top: 12, bottom: 12 },
    theme: 'grid',
    head: [['DIA', 'HORÁRIO\nSAÍDA', 'KM SAÍDA', 'LOCAL SAÍDA', 'DESTINO DE VIAGEM',
      'KM\nCHEGADA', 'HORÁRIO\nCHEGADA', 'ASS.\nCONDUTOR', 'ASS.\nCOORDENADOR']],
    body: linhas,
    styles: { ...estiloBase, fontSize: fonte, cellPadding: { top: 0.6, bottom: 0.6, left: 1, right: 1 }, minCellHeight: altLinha, overflow: 'linebreak' },
    headStyles: { ...estiloBase, fontStyle: 'bold', fontSize: 6.5, halign: 'center', minCellHeight: 8 },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      1: { cellWidth: 15, halign: 'center' },
      2: { cellWidth: 17, halign: 'center' },
      3: { cellWidth: 30 },
      4: { cellWidth: 37 },
      5: { cellWidth: 17, halign: 'center' },
      6: { cellWidth: 15, halign: 'center' },
      7: { cellWidth: 25 },
      8: { cellWidth: 25 },
    },
    showHead: 'everyPage',
  });

  let y = doc.lastAutoTable.finalY + 4.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text(`TOTAL DE KM RODADOS NO MÊS: ${fmtKm(somaKm(viagens))} km`, LARG - MARGEM, y, { align: 'right' });
  y += 3;

  // ---------- Combustível e troca de óleo ----------
  const nLinhasInf = Math.max(5, abast.length, oleo.length);
  const altInf = 5;
  const precisa = 12 + nLinhasInf * altInf + 24;
  if (y + precisa > ALT - MARGEM) { doc.addPage(); y = 15; }

  const porData = (a, b) => a.data.localeCompare(b.data);
  const linhasAbast = abast.sort(porData).map((a) => [dataBR(a.data), fmtKm(a.km), fmtLitros(a.litros), '']);
  const linhasOleo = oleo.sort(porData).map((o) => [dataBR(o.data), fmtKm(o.km), '']);
  while (linhasAbast.length < nLinhasInf) linhasAbast.push(['', '', '', '']);
  while (linhasOleo.length < nLinhasInf) linhasOleo.push(['', '', '']);

  const estiloInf = {
    styles: { ...estiloBase, fontSize: 7, cellPadding: 0.8, minCellHeight: altInf, halign: 'center' },
    headStyles: { ...estiloBase, fontStyle: 'bold', fontSize: 6.8, halign: 'center' },
    theme: 'grid',
    pageBreak: 'avoid',
  };

  doc.autoTable({
    ...estiloInf,
    startY: y,
    margin: { left: MARGEM },
    tableWidth: 96,
    head: [[{ content: 'COMBUSTÍVEL RECEBIDO MÊS', colSpan: 4 }], ['DATA', 'KM', 'LITROS', 'ASS. MOTORISTA']],
    body: linhasAbast,
    columnStyles: { 0: { cellWidth: 22 }, 1: { cellWidth: 20 }, 2: { cellWidth: 16 }, 3: { cellWidth: 38 } },
  });
  const fimEsq = doc.lastAutoTable.finalY;

  doc.autoTable({
    ...estiloInf,
    startY: y,
    margin: { left: MARGEM + 98 },
    tableWidth: 92,
    head: [[{ content: 'TROCA DE ÓLEOS', colSpan: 3 }], ['DATA DA TROCA', 'KM', 'ASS. MOTORISTA']],
    body: linhasOleo,
    columnStyles: { 0: { cellWidth: 26 }, 1: { cellWidth: 22 }, 2: { cellWidth: 44 } },
  });
  y = Math.max(fimEsq, doc.lastAutoTable.finalY) + 7;

  // ---------- Rodapé ----------
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('ENTREGAR ESTA FOLHA NO PRIMEIRO DIA ÚTIL DO MÊS', LARG / 2, y, { align: 'center' });
  doc.text('OBS.: SEMPRE OLHAR O ÓLEO DO MOTOR E ÁGUA DO RADIADOR', LARG / 2, y + 4.5, { align: 'center' });
  const rot = 'ASS. DO COORDENADOR DO TRANSPORTE:';
  doc.text(rot, MARGEM + 8, y + 12);
  doc.setLineWidth(0.25);
  doc.line(MARGEM + 9 + doc.getTextWidth(rot), y + 12.5, LARG - MARGEM - 8, y + 12.5);

  // ---------- Verso (página 2) ----------
  doc.addPage();
  verso(doc, brasao, logoCrede, dadosMes, estiloBase);

  const nome = `boletim-${mes}-${slug(veiculo.apelido) || 'veiculo'}-${slug(veiculo.placa)}-${slug(perfil?.nome).split('-')[0] || 'motorista'}.pdf`;
  return { blob: doc.output('blob'), nome, veiculo, nViagens: viagens.length };
}
