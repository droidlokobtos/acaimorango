import type {
  AcaiBenefitStatus,
  Courier,
  CourierAcaiBenefit,
  CourierBalanceStatus,
  CourierDailyClosing,
  CourierDailyClosingSummary,
  CourierDailyStipend,
  CourierDeliveryLedger,
  CourierFinanceRow,
  CourierPayment,
  CourierPaymentMethod,
  FinanceReportPreset,
  StoreFinanceOverview,
} from '../types/index.ts';

export const DELIVERY_FEE_CENTS = 700; // R$ 7,00 per completed delivery
export const DAILY_STIPEND_CENTS = 3000; // R$ 30,00 per worked day
export const ACAI_BENEFIT_ML = 30; // 1x 30 ml free açaí per worked day

export const COURIER_PAYMENT_METHOD_LABELS: Record<CourierPaymentMethod, string> = {
  pix: 'PIX',
  cash: 'Dinheiro',
  bank_transfer: 'Transferência bancária',
  other: 'Outros',
};

export const ACAI_STATUS_LABELS: Record<AcaiBenefitStatus, string> = {
  available: 'Disponível',
  delivered: 'Entregue',
  not_withdrawn: 'Não retirado',
};

export const BALANCE_STATUS_LABELS: Record<CourierBalanceStatus, string> = {
  paid: 'Pago',
  partial: 'Parcialmente pago',
  pending: 'Pendente',
  none: 'Sem movimentação',
};

export function formatCents(cents: number): string {
  const safe = Math.round(Number(cents) || 0) / 100;
  return safe.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

export function reaisInputToCents(raw: string | number): number {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return 0;
    return Math.max(0, Math.round(raw * 100));
  }
  const cleaned = raw
    .trim()
    .replace(/\s+/g, '')
    .replace(/^R\$/i, '');
  if (!cleaned) return 0;
  // Handle Brazilian comma format (e.g. "1.234,50" -> "1234.50") or standard dot ("100.50")
  const normalized =
    cleaned.includes(',')
      ? cleaned.replace(/\./g, '').replace(',', '.')
      : cleaned;
  const num = Number(normalized);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round(num * 100);
}

/**
 * Returns YYYY-MM-DD in official Brasilia timezone (America/Sao_Paulo).
 */
export function getBrasiliaDateKey(input?: unknown): string {
  let date: Date;
  if (input instanceof Date) {
    date = input;
  } else if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.trim())) {
    return input.trim();
  } else if (typeof input === 'string' && input.trim()) {
    const parsed = new Date(input);
    date = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  } else if (
    input &&
    typeof input === 'object' &&
    'seconds' in input &&
    typeof (input as { seconds: unknown }).seconds === 'number'
  ) {
    date = new Date((input as { seconds: number }).seconds * 1000);
  } else {
    date = new Date();
  }

  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
  return utc.toISOString().slice(0, 10);
}

export function formatDateKeyBR(dateKey: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return dateKey;
  const [y, m, d] = dateKey.split('-');
  return `${d}/${m}/${y}`;
}

export function getBrasiliaWeekKey(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const day = dt.getUTCDay() || 7; // Monday = 1 ... Sunday = 7
  const monday = new Date(dt);
  monday.setUTCDate(dt.getUTCDate() - (day - 1));
  const sunday = new Date(monday);
  sunday.setUTCDate(monday.getUTCDate() + 6);
  const startKey = monday.toISOString().slice(0, 10);
  const endKey = sunday.toISOString().slice(0, 10);
  return `${startKey}__${endKey}`;
}

export function getReportDateRange(
  preset: FinanceReportPreset,
  customStart = '',
  customEnd = '',
  now: Date = new Date(),
): { startDateKey: string; endDateKey: string; label: string } {
  const today = getBrasiliaDateKey(now);
  if (preset === 'today') {
    return {
      startDateKey: today,
      endDateKey: today,
      label: `Hoje (${formatDateKeyBR(today)})`,
    };
  }
  if (preset === 'yesterday') {
    const y = shiftDateKey(today, -1);
    return {
      startDateKey: y,
      endDateKey: y,
      label: `Ontem (${formatDateKeyBR(y)})`,
    };
  }
  if (preset === 'last7') {
    const start = shiftDateKey(today, -6);
    return {
      startDateKey: start,
      endDateKey: today,
      label: `Últimos 7 dias (${formatDateKeyBR(start)} a ${formatDateKeyBR(today)})`,
    };
  }
  if (preset === 'thisMonth') {
    const start = `${today.slice(0, 7)}-01`;
    return {
      startDateKey: start,
      endDateKey: today,
      label: `Este mês (${formatDateKeyBR(start)} a ${formatDateKeyBR(today)})`,
    };
  }
  if (preset === 'lastMonth') {
    const [y, m] = today.slice(0, 7).split('-').map(Number);
    const firstPrev = new Date(Date.UTC(y, m - 2, 1, 12, 0, 0));
    const lastPrev = new Date(Date.UTC(y, m - 1, 0, 12, 0, 0));
    const start = firstPrev.toISOString().slice(0, 10);
    const end = lastPrev.toISOString().slice(0, 10);
    return {
      startDateKey: start,
      endDateKey: end,
      label: `Mês anterior (${formatDateKeyBR(start)} a ${formatDateKeyBR(end)})`,
    };
  }
  const s = /^\d{4}-\d{2}-\d{2}$/.test(customStart) ? customStart : today;
  const e = /^\d{4}-\d{2}-\d{2}$/.test(customEnd) ? customEnd : s;
  const startDateKey = s <= e ? s : e;
  const endDateKey = s <= e ? e : s;
  return {
    startDateKey,
    endDateKey,
    label: `Período (${formatDateKeyBR(startDateKey)} a ${formatDateKeyBR(endDateKey)})`,
  };
}

export function isDateKeyInRange(
  dateKey: string,
  startDateKey: string,
  endDateKey: string,
): boolean {
  return dateKey >= startDateKey && dateKey <= endDateKey;
}

export function resolveBalanceStatus(
  dueCents: number,
  paidCents: number,
): CourierBalanceStatus {
  const pendingCents = Math.max(0, dueCents - paidCents);
  if (dueCents <= 0 && paidCents <= 0) return 'none';
  if (pendingCents === 0) return 'paid';
  if (paidCents > 0) return 'partial';
  return 'pending';
}

export function computeStoreFinanceOverview(params: {
  couriers: Courier[];
  ledgers: CourierDeliveryLedger[];
  stipends: CourierDailyStipend[];
  benefits: CourierAcaiBenefit[];
  payments: CourierPayment[];
  startDateKey: string;
  endDateKey: string;
}): StoreFinanceOverview {
  const { couriers, ledgers, stipends, benefits, payments, startDateKey, endDateKey } = params;

  const courierIdentityMap = new Map<
    string,
    { courierId: string; courierName: string; courierEmail: string }
  >();

  for (const c of couriers) {
    courierIdentityMap.set(c.id, {
      courierId: c.id,
      courierName: c.name,
      courierEmail: c.email,
    });
  }
  for (const l of ledgers) {
    if (l.courierId && !courierIdentityMap.has(l.courierId)) {
      courierIdentityMap.set(l.courierId, {
        courierId: l.courierId,
        courierName: l.courierName,
        courierEmail: l.courierEmail,
      });
    }
  }
  for (const s of stipends) {
    if (s.courierId && !courierIdentityMap.has(s.courierId)) {
      courierIdentityMap.set(s.courierId, {
        courierId: s.courierId,
        courierName: s.courierName,
        courierEmail: s.courierEmail,
      });
    }
  }
  for (const p of payments) {
    if (p.courierId && !courierIdentityMap.has(p.courierId)) {
      courierIdentityMap.set(p.courierId, {
        courierId: p.courierId,
        courierName: p.courierName,
        courierEmail: p.courierEmail,
      });
    }
  }

  const rows: CourierFinanceRow[] = [];

  for (const ident of courierIdentityMap.values()) {
    const cid = ident.courierId;

    const allActiveLedgers = ledgers.filter(
      (l) => l.courierId === cid && l.status === 'active',
    );
    const allActiveStipends = stipends.filter(
      (s) => s.courierId === cid && s.status === 'active',
    );
    const allConfirmedPayments = payments.filter(
      (p) => p.courierId === cid && p.status === 'confirmed',
    );

    const periodLedgers = allActiveLedgers.filter((l) =>
      isDateKeyInRange(l.dateKey, startDateKey, endDateKey),
    );
    const periodStipends = allActiveStipends.filter((s) =>
      isDateKeyInRange(s.dateKey, startDateKey, endDateKey),
    );
    const periodBenefits = benefits.filter(
      (b) => b.courierId === cid && isDateKeyInRange(b.dateKey, startDateKey, endDateKey),
    );
    const periodPayments = allConfirmedPayments.filter((p) =>
      isDateKeyInRange(p.paymentDate, startDateKey, endDateKey),
    );

    const deliveriesCount = periodLedgers.length;
    const deliveryPayCents = periodLedgers.reduce((acc, l) => acc + l.amountCents, 0);
    const stipendDaysCount = periodStipends.length;
    const stipendCents = periodStipends.reduce((acc, s) => acc + s.amountCents, 0);

    const acaiAvailableCount = periodBenefits.filter((b) => b.status === 'available').length;
    const acaiDeliveredCount = periodBenefits.filter((b) => b.status === 'delivered').length;
    const acaiNotWithdrawnCount = periodBenefits.filter(
      (b) => b.status === 'not_withdrawn',
    ).length;
    const acaiStoreCostCents = periodBenefits.reduce(
      (acc, b) => acc + (Number(b.estimatedCostCents) || 0),
      0,
    );

    const periodDueCents = deliveryPayCents + stipendCents;
    const periodPaidCents = periodPayments.reduce((acc, p) => acc + p.amountCents, 0);

    const lifetimeDueCents =
      allActiveLedgers.reduce((acc, l) => acc + l.amountCents, 0) +
      allActiveStipends.reduce((acc, s) => acc + s.amountCents, 0);
    const lifetimePaidCents = allConfirmedPayments.reduce((acc, p) => acc + p.amountCents, 0);
    const lifetimePendingCents = Math.max(0, lifetimeDueCents - lifetimePaidCents);

    rows.push({
      courierId: cid,
      courierName: ident.courierName,
      courierEmail: ident.courierEmail,
      deliveriesCount,
      deliveryPayCents,
      stipendDaysCount,
      stipendCents,
      acaiCount: periodBenefits.length,
      acaiAvailableCount,
      acaiDeliveredCount,
      acaiNotWithdrawnCount,
      acaiStoreCostCents,
      periodDueCents,
      periodPaidCents,
      lifetimeDueCents,
      lifetimePaidCents,
      lifetimePendingCents,
      paymentStatus: resolveBalanceStatus(lifetimeDueCents, lifetimePaidCents),
    });
  }

  rows.sort((a, b) => {
    if (b.lifetimePendingCents !== a.lifetimePendingCents) {
      return b.lifetimePendingCents - a.lifetimePendingCents;
    }
    return a.courierName.localeCompare(b.courierName);
  });

  const totalDeliveries = rows.reduce((acc, r) => acc + r.deliveriesCount, 0);
  const totalDeliveryPayCents = rows.reduce((acc, r) => acc + r.deliveryPayCents, 0);
  const totalStipendCents = rows.reduce((acc, r) => acc + r.stipendCents, 0);
  const totalAcaiBenefits = rows.reduce((acc, r) => acc + r.acaiCount, 0);
  const totalAcaiAvailable = rows.reduce((acc, r) => acc + r.acaiAvailableCount, 0);
  const totalAcaiDelivered = rows.reduce((acc, r) => acc + r.acaiDeliveredCount, 0);
  const totalAcaiNotWithdrawn = rows.reduce((acc, r) => acc + r.acaiNotWithdrawnCount, 0);
  const totalAcaiStoreCostCents = rows.reduce((acc, r) => acc + r.acaiStoreCostCents, 0);
  const totalGeneralExpensesCents = totalDeliveryPayCents + totalStipendCents;
  const totalPaidPeriodCents = rows.reduce((acc, r) => acc + r.periodPaidCents, 0);
  const totalLifetimeDueCents = rows.reduce((acc, r) => acc + r.lifetimeDueCents, 0);
  const totalLifetimePaidCents = rows.reduce((acc, r) => acc + r.lifetimePaidCents, 0);
  const totalLifetimePendingCents = rows.reduce((acc, r) => acc + r.lifetimePendingCents, 0);

  return {
    totalDeliveries,
    totalDeliveryPayCents,
    totalStipendCents,
    totalAcaiBenefits,
    totalAcaiAvailable,
    totalAcaiDelivered,
    totalAcaiNotWithdrawn,
    totalAcaiStoreCostCents,
    totalGeneralExpensesCents,
    totalPaidPeriodCents,
    totalLifetimeDueCents,
    totalLifetimePaidCents,
    totalLifetimePendingCents,
    rows,
  };
}

export interface CourierHistoryBucket {
  bucketKey: string;
  label: string;
  deliveriesCount: number;
  deliveryPayCents: number;
  stipendCents: number;
  totalEarnedCents: number;
  paidCents: number;
  acaiBenefits: CourierAcaiBenefit[];
}

export function computeCourierPeriodBuckets(params: {
  ledgers: CourierDeliveryLedger[];
  stipends: CourierDailyStipend[];
  benefits: CourierAcaiBenefit[];
  payments: CourierPayment[];
  granularity: 'day' | 'week' | 'month';
}): CourierHistoryBucket[] {
  const { ledgers, stipends, benefits, payments, granularity } = params;

  const toBucket = (dateKey: string): { key: string; label: string } => {
    if (granularity === 'day') {
      return { key: dateKey, label: formatDateKeyBR(dateKey) };
    }
    if (granularity === 'week') {
      const wk = getBrasiliaWeekKey(dateKey);
      const [s, e] = wk.split('__');
      return {
        key: wk,
        label: `Semana ${formatDateKeyBR(s)} a ${formatDateKeyBR(e)}`,
      };
    }
    const ym = dateKey.slice(0, 7);
    const [y, m] = ym.split('-');
    return { key: ym, label: `${m}/${y}` };
  };

  const map = new Map<string, CourierHistoryBucket>();
  const ensure = (dateKey: string) => {
    const { key, label } = toBucket(dateKey);
    let item = map.get(key);
    if (!item) {
      item = {
        bucketKey: key,
        label,
        deliveriesCount: 0,
        deliveryPayCents: 0,
        stipendCents: 0,
        totalEarnedCents: 0,
        paidCents: 0,
        acaiBenefits: [],
      };
      map.set(key, item);
    }
    return item;
  };

  for (const l of ledgers) {
    if (l.status !== 'active') continue;
    const b = ensure(l.dateKey);
    b.deliveriesCount += 1;
    b.deliveryPayCents += l.amountCents;
    b.totalEarnedCents += l.amountCents;
  }

  for (const s of stipends) {
    if (s.status !== 'active') continue;
    const b = ensure(s.dateKey);
    b.stipendCents += s.amountCents;
    b.totalEarnedCents += s.amountCents;
  }

  for (const ben of benefits) {
    const b = ensure(ben.dateKey);
    b.acaiBenefits.push(ben);
  }

  for (const p of payments) {
    if (p.status !== 'confirmed') continue;
    const b = ensure(p.paymentDate);
    b.paidCents += p.amountCents;
  }

  return Array.from(map.values()).sort((a, b) => b.bucketKey.localeCompare(a.bucketKey));
}

export function buildDailyClosingSnapshot(params: {
  dateKey: string;
  couriers: Courier[];
  ledgers: CourierDeliveryLedger[];
  stipends: CourierDailyStipend[];
  benefits: CourierAcaiBenefit[];
  payments: CourierPayment[];
  closedByUid: string;
  closedByEmail: string;
  closedByName: string;
  notes?: string;
}): Omit<CourierDailyClosing, 'createdAt' | 'updatedAt'> {
  const {
    dateKey,
    couriers,
    ledgers,
    stipends,
    benefits,
    payments,
    closedByUid,
    closedByEmail,
    closedByName,
    notes = '',
  } = params;

  const overview = computeStoreFinanceOverview({
    couriers,
    ledgers,
    stipends,
    benefits,
    payments,
    startDateKey: dateKey,
    endDateKey: dateKey,
  });

  const courierSummaries: CourierDailyClosingSummary[] = overview.rows
    .filter(
      (r) =>
        r.deliveriesCount > 0 ||
        r.stipendCents > 0 ||
        r.periodPaidCents > 0 ||
        r.acaiCount > 0,
    )
    .map((r) => {
      const dayBenefit = benefits.find(
        (b) => b.courierId === r.courierId && b.dateKey === dateKey,
      );
      return {
        courierId: r.courierId,
        courierName: r.courierName,
        courierEmail: r.courierEmail,
        deliveriesCount: r.deliveriesCount,
        deliveryPayCents: r.deliveryPayCents,
        stipendCents: r.stipendCents,
        totalDueCents: r.periodDueCents,
        paidCents: r.periodPaidCents,
        pendingCents: r.lifetimePendingCents,
        acaiBenefitStatus: dayBenefit ? dayBenefit.status : 'none',
        paymentStatus: resolveBalanceStatus(r.lifetimeDueCents, r.lifetimePaidCents),
      };
    });

  return {
    id: dateKey,
    dateKey,
    closedAt: new Date().toISOString(),
    closedByUid,
    closedByEmail,
    closedByName,
    totalDeliveries: overview.totalDeliveries,
    totalDeliveryPayCents: overview.totalDeliveryPayCents,
    totalStipendCents: overview.totalStipendCents,
    totalDueCents: overview.totalGeneralExpensesCents,
    totalPaidCents: overview.totalPaidPeriodCents,
    totalPendingCents: overview.totalLifetimePendingCents,
    totalAcaiBenefits: overview.totalAcaiBenefits,
    courierSummaries: courierSummaries.slice(0, 100),
    notes: notes.trim().slice(0, 300),
  };
}
