import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import type { StoreFinanceOverview } from '../types/index.ts';
import { BALANCE_STATUS_LABELS, formatCents } from './courierFinance.ts';

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportCourierFinanceCSV(params: {
  storeName: string;
  periodLabel: string;
  overview: StoreFinanceOverview;
}) {
  const { storeName, periodLabel, overview } = params;
  const headers = [
    'Entregador',
    'E-mail',
    'Entregas Concluidas',
    'Pagamento por Entregas (R$)',
    'Ajuda de Custo (R$)',
    'Beneficios Acai 30ml (un.)',
    'Custo Acai Loja (R$)',
    'Total Devido no Periodo (R$)',
    'Pago no Periodo (R$)',
    'Saldo Pendente Geral (R$)',
    'Situacao Geral',
  ];

  const escapeCsv = (val: string | number) => {
    const str = String(val ?? '').replace(/"/g, '""');
    return `"${str}"`;
  };

  const rows = overview.rows.map((r) => [
    r.courierName,
    r.courierEmail || '-',
    r.deliveriesCount,
    (r.deliveryPayCents / 100).toFixed(2).replace('.', ','),
    (r.stipendCents / 100).toFixed(2).replace('.', ','),
    r.acaiCount,
    (r.acaiStoreCostCents / 100).toFixed(2).replace('.', ','),
    (r.periodDueCents / 100).toFixed(2).replace('.', ','),
    (r.periodPaidCents / 100).toFixed(2).replace('.', ','),
    (r.lifetimePendingCents / 100).toFixed(2).replace('.', ','),
    BALANCE_STATUS_LABELS[r.paymentStatus],
  ]);

  rows.push([
    'TOTAL GERAL DA LOJA',
    '',
    overview.totalDeliveries,
    (overview.totalDeliveryPayCents / 100).toFixed(2).replace('.', ','),
    (overview.totalStipendCents / 100).toFixed(2).replace('.', ','),
    overview.totalAcaiBenefits,
    (overview.totalAcaiStoreCostCents / 100).toFixed(2).replace('.', ','),
    (overview.totalGeneralExpensesCents / 100).toFixed(2).replace('.', ','),
    (overview.totalPaidPeriodCents / 100).toFixed(2).replace('.', ','),
    (overview.totalLifetimePendingCents / 100).toFixed(2).replace('.', ','),
    '',
  ]);

  const lines = [
    `${escapeCsv(storeName)};${escapeCsv(`Relatorio Financeiro Entregadores — ${periodLabel}`)}`,
    headers.map(escapeCsv).join(';'),
    ...rows.map((r) => r.map(escapeCsv).join(';')),
  ];

  const csvContent = `\uFEFF${lines.join('\r\n')}`;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  downloadBlob(blob, `financeiro-entregadores-${Date.now()}.csv`);
}

export function exportCourierFinanceExcel(params: {
  storeName: string;
  periodLabel: string;
  overview: StoreFinanceOverview;
}) {
  const { storeName, periodLabel, overview } = params;

  const sheetData = overview.rows.map((r) => ({
    Entregador: r.courierName,
    Email: r.courierEmail || '-',
    'Entregas Concluidas': r.deliveriesCount,
    'Pgto. Entregas (R$)': Number((r.deliveryPayCents / 100).toFixed(2)),
    'Ajuda de Custo (R$)': Number((r.stipendCents / 100).toFixed(2)),
    'Acais 30ml Concedidos': r.acaiCount,
    'Custo Interno Acai (R$)': Number((r.acaiStoreCostCents / 100).toFixed(2)),
    'Total Periodo (R$)': Number((r.periodDueCents / 100).toFixed(2)),
    'Pago no Periodo (R$)': Number((r.periodPaidCents / 100).toFixed(2)),
    'Saldo Pendente Geral (R$)': Number((r.lifetimePendingCents / 100).toFixed(2)),
    'Status Geral': BALANCE_STATUS_LABELS[r.paymentStatus],
  }));

  sheetData.push({
    Entregador: 'TOTAL GERAL DA LOJA',
    Email: '',
    'Entregas Concluidas': overview.totalDeliveries,
    'Pgto. Entregas (R$)': Number((overview.totalDeliveryPayCents / 100).toFixed(2)),
    'Ajuda de Custo (R$)': Number((overview.totalStipendCents / 100).toFixed(2)),
    'Acais 30ml Concedidos': overview.totalAcaiBenefits,
    'Custo Interno Acai (R$)': Number((overview.totalAcaiStoreCostCents / 100).toFixed(2)),
    'Total Periodo (R$)': Number((overview.totalGeneralExpensesCents / 100).toFixed(2)),
    'Pago no Periodo (R$)': Number((overview.totalPaidPeriodCents / 100).toFixed(2)),
    'Saldo Pendente Geral (R$)': Number((overview.totalLifetimePendingCents / 100).toFixed(2)),
    'Status Geral': '',
  });

  const wsSummary = XLSX.utils.json_to_sheet([
    {
      Loja: storeName,
      Periodo: periodLabel,
      'Total Entregas': overview.totalDeliveries,
      'Gasto Entregas (R$)': Number((overview.totalDeliveryPayCents / 100).toFixed(2)),
      'Ajuda de Custo (R$)': Number((overview.totalStipendCents / 100).toFixed(2)),
      'Despesa Financeira Total (R$)': Number(
        (overview.totalGeneralExpensesCents / 100).toFixed(2),
      ),
      'Acais 30ml (un.)': overview.totalAcaiBenefits,
      'Custo Produto Acai (R$)': Number((overview.totalAcaiStoreCostCents / 100).toFixed(2)),
      'Pago no Periodo (R$)': Number((overview.totalPaidPeriodCents / 100).toFixed(2)),
      'Pendente Acumulado (R$)': Number((overview.totalLifetimePendingCents / 100).toFixed(2)),
    },
  ]);

  const wsCouriers = XLSX.utils.json_to_sheet(sheetData);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, wsCouriers, 'Por Entregador');
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Resumo Loja');
  XLSX.writeFile(wb, `financeiro-entregadores-${Date.now()}.xlsx`);
}

export function exportCourierFinancePDF(params: {
  storeName: string;
  periodLabel: string;
  overview: StoreFinanceOverview;
}) {
  const { storeName, periodLabel, overview } = params;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

  doc.setFillColor(74, 14, 120);
  doc.rect(0, 0, 297, 26, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.text(`${storeName} — Financeiro dos Entregadores`, 14, 12);
  doc.setFontSize(10);
  doc.text(
    `Período: ${periodLabel} · Emitido em ${new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`,
    14,
    20,
  );

  doc.setTextColor(46, 11, 70);
  doc.setFontSize(10);
  const kpiLine = [
    `Entregas: ${overview.totalDeliveries}`,
    `Pgto. Entregas: ${formatCents(overview.totalDeliveryPayCents)}`,
    `Ajuda de Custo: ${formatCents(overview.totalStipendCents)}`,
    `Despesa Financeira: ${formatCents(overview.totalGeneralExpensesCents)}`,
    `Açaís 30 ml: ${overview.totalAcaiBenefits} un.`,
    `Pago (Período): ${formatCents(overview.totalPaidPeriodCents)}`,
    `Saldo Pendente Geral: ${formatCents(overview.totalLifetimePendingCents)}`,
  ].join('   |   ');
  doc.text(kpiLine, 14, 35, { maxWidth: 269 });

  autoTable(doc, {
    startY: 44,
    head: [
      [
        'Entregador',
        'Entregas',
        'Valor Entregas',
        'Ajuda de Custo',
        'Açaí 30 ml',
        'Total Período',
        'Pago Período',
        'Pendente Geral',
        'Situação',
      ],
    ],
    body: [
      ...overview.rows.map((r) => [
        r.courierName,
        String(r.deliveriesCount),
        formatCents(r.deliveryPayCents),
        formatCents(r.stipendCents),
        `${r.acaiCount} un.`,
        formatCents(r.periodDueCents),
        formatCents(r.periodPaidCents),
        formatCents(r.lifetimePendingCents),
        BALANCE_STATUS_LABELS[r.paymentStatus],
      ]),
      [
        'TOTAL GERAL DA LOJA',
        String(overview.totalDeliveries),
        formatCents(overview.totalDeliveryPayCents),
        formatCents(overview.totalStipendCents),
        `${overview.totalAcaiBenefits} un.`,
        formatCents(overview.totalGeneralExpensesCents),
        formatCents(overview.totalPaidPeriodCents),
        formatCents(overview.totalLifetimePendingCents),
        '-',
      ],
    ],
    headStyles: { fillColor: [74, 14, 120], textColor: [255, 255, 255], fontSize: 8.5 },
    bodyStyles: { fontSize: 8.5, textColor: [30, 16, 40] },
    alternateRowStyles: { fillColor: [250, 246, 252] },
    margin: { left: 14, right: 14 },
  });

  doc.save(`financeiro-entregadores-${Date.now()}.pdf`);
}
