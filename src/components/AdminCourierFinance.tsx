import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  Banknote,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Coffee,
  Download,
  Edit3,
  FileSpreadsheet,
  FileText,
  History,
  Plus,
  RefreshCw,
  RotateCcw,
  Truck,
  Wallet,
  X,
} from 'lucide-react';
import {
  backfillCompletedOrdersToFinance,
  recordAdminLedgerAdjustment,
  recordCourierPayment,
  reverseCourierPayment,
  saveDailyClosing,
  subscribeCourierAcaiBenefits,
  subscribeCourierDailyClosings,
  subscribeCourierDailyStipends,
  subscribeCourierDeliveryLedgers,
  subscribeCourierFinanceAudits,
  subscribeCourierPayments,
  updateAcaiBenefitStatus,
} from '../services/firestoreService.ts';
import type {
  AcaiBenefitStatus,
  AdminRole,
  Courier,
  CourierAcaiBenefit,
  CourierBalanceStatus,
  CourierDailyClosing,
  CourierDailyStipend,
  CourierDeliveryLedger,
  CourierFinanceAudit,
  CourierPayment,
  CourierPaymentMethod,
  FinanceReportPreset,
  LedgerStatus,
  StoreSettings,
} from '../types/index.ts';
import {
  ACAI_STATUS_LABELS,
  BALANCE_STATUS_LABELS,
  buildDailyClosingSnapshot,
  computeStoreFinanceOverview,
  COURIER_PAYMENT_METHOD_LABELS,
  formatCents,
  formatDateKeyBR,
  getBrasiliaDateKey,
  getReportDateRange,
  reaisInputToCents,
} from '../utils/courierFinance.ts';
import {
  exportCourierFinanceCSV,
  exportCourierFinanceExcel,
  exportCourierFinancePDF,
} from '../utils/courierFinanceExport.ts';

interface AdminCourierFinanceProps {
  user: User;
  adminRole?: AdminRole;
  settings: StoreSettings;
  couriers: Courier[];
}

type FinanceSubTab = 'overview' | 'closing' | 'acai' | 'payments';

function makeIdempotencyKey(): string {
  return `k_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

function getBalanceBadgeClasses(status: CourierBalanceStatus): string {
  if (status === 'paid') return 'bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]';
  if (status === 'partial') return 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]';
  if (status === 'pending') return 'bg-[#FFF1F2] text-[#BE123C] border-[#FECDD3]';
  return 'bg-[#FAF6FC] text-[#6E5B7B] border-[#E4D5EC]';
}

function getAcaiBadgeClasses(status: AcaiBenefitStatus | 'none'): string {
  if (status === 'delivered') return 'bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]';
  if (status === 'available') return 'bg-[#F4EBF9] text-[#4A0E78] border-[#D8C2E6]';
  if (status === 'not_withdrawn') return 'bg-[#F3F4F6] text-[#4B5563] border-[#D1D5DB]';
  return 'bg-[#FAF6FC] text-[#8D7A9B] border-[#E4D5EC]';
}

export const AdminCourierFinance: React.FC<AdminCourierFinanceProps> = ({
  user,
  adminRole,
  settings,
  couriers,
}) => {
  const [subTab, setSubTab] = useState<FinanceSubTab>('overview');

  const [ledgers, setLedgers] = useState<CourierDeliveryLedger[]>([]);
  const [stipends, setStipends] = useState<CourierDailyStipend[]>([]);
  const [benefits, setBenefits] = useState<CourierAcaiBenefit[]>([]);
  const [payments, setPayments] = useState<CourierPayment[]>([]);
  const [closings, setClosings] = useState<CourierDailyClosing[]>([]);
  const [audits, setAudits] = useState<CourierFinanceAudit[]>([]);

  const [loading, setLoading] = useState(true);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [busyAction, setBusyAction] = useState(false);

  // Report filter state
  const [preset, setPreset] = useState<FinanceReportPreset>('today');
  const [customStart, setCustomStart] = useState(() => getBrasiliaDateKey());
  const [customEnd, setCustomEnd] = useState(() => getBrasiliaDateKey());

  // Payment modal state
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [payCourierId, setPayCourierId] = useState('');
  const [payAmountInput, setPayAmountInput] = useState('');
  const [payDate, setPayDate] = useState(() => getBrasiliaDateKey());
  const [payMethod, setPayMethod] = useState<CourierPaymentMethod>('pix');
  const [payNotes, setPayNotes] = useState('');
  const [payClosingId, setPayClosingId] = useState('');
  const [payIdempotencyKey, setPayIdempotencyKey] = useState(() => makeIdempotencyKey());
  const [savingPayment, setSavingPayment] = useState(false);

  // Daily closing state
  const [closingDateKey, setClosingDateKey] = useState(() => getBrasiliaDateKey());
  const [closingNotes, setClosingNotes] = useState('');
  const [selectedClosingView, setSelectedClosingView] = useState<CourierDailyClosing | null>(null);

  // Acai benefit filter & edit modal state
  const [acaiFilter, setAcaiFilter] = useState<'all' | AcaiBenefitStatus>('all');
  const [editingBenefit, setEditingBenefit] = useState<CourierAcaiBenefit | null>(null);
  const [benefitStatusDraft, setBenefitStatusDraft] = useState<AcaiBenefitStatus>('delivered');
  const [benefitCostInput, setBenefitCostInput] = useState('0,00');
  const [benefitNotesDraft, setBenefitNotesDraft] = useState('');

  // Courier detail & adjustment modal state
  const [detailCourierId, setDetailCourierId] = useState<string | null>(null);
  const [editingLedger, setEditingLedger] = useState<CourierDeliveryLedger | null>(null);
  const [ledgerStatusDraft, setLedgerStatusDraft] = useState<LedgerStatus>('active');
  const [ledgerAmountInput, setLedgerAmountInput] = useState('7,00');
  const [ledgerReasonDraft, setLedgerReasonDraft] = useState('');

  // Reverse payment modal state
  const [reversingPayment, setReversingPayment] = useState<CourierPayment | null>(null);
  const [reverseReason, setReverseReason] = useState('');

  const actor = useMemo(
    () => ({
      uid: user.uid,
      email: (user.email || '').trim().toLowerCase(),
      name:
        user.displayName ||
        (adminRole === 'owner' ? 'Proprietário' : adminRole === 'manager' ? 'Gerente' : 'Admin'),
    }),
    [user.uid, user.email, user.displayName, adminRole],
  );

  useEffect(() => {
    setLoading(true);
    let settled = 0;
    const markSettled = () => {
      settled += 1;
      if (settled >= 4) setLoading(false);
    };
    const onErr = () => setLoading(false);

    const u1 = subscribeCourierDeliveryLedgers(
      (list) => {
        setLedgers(list);
        markSettled();
      },
      undefined,
      onErr,
    );
    const u2 = subscribeCourierDailyStipends(
      (list) => {
        setStipends(list);
        markSettled();
      },
      undefined,
      onErr,
    );
    const u3 = subscribeCourierAcaiBenefits(
      (list) => {
        setBenefits(list);
        markSettled();
      },
      undefined,
      onErr,
    );
    const u4 = subscribeCourierPayments(
      (list) => {
        setPayments(list);
        markSettled();
      },
      undefined,
      onErr,
    );
    const u5 = subscribeCourierDailyClosings((list) => setClosings(list), onErr);
    const u6 = subscribeCourierFinanceAudits((list) => setAudits(list), undefined, onErr);

    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
      u6();
    };
  }, []);

  const notify = (msg: string) => {
    setErrorMessage('');
    setStatusMessage(msg);
    window.setTimeout(() => setStatusMessage(''), 4500);
  };

  const notifyError = (err: unknown, fallback: string) => {
    let msg = fallback;
    if (err instanceof Error && err.message) {
      try {
        const parsed = JSON.parse(err.message) as { error?: string };
        msg = parsed?.error || err.message;
      } catch {
        msg = err.message;
      }
    }
    setStatusMessage('');
    setErrorMessage(msg);
    window.setTimeout(() => setErrorMessage(''), 6500);
  };

  const dateRange = useMemo(
    () => getReportDateRange(preset, customStart, customEnd),
    [preset, customStart, customEnd],
  );

  const overview = useMemo(
    () =>
      computeStoreFinanceOverview({
        couriers,
        ledgers,
        stipends,
        benefits,
        payments,
        startDateKey: dateRange.startDateKey,
        endDateKey: dateRange.endDateKey,
      }),
    [couriers, ledgers, stipends, benefits, payments, dateRange.startDateKey, dateRange.endDateKey],
  );

  const allTimeOverview = useMemo(
    () =>
      computeStoreFinanceOverview({
        couriers,
        ledgers,
        stipends,
        benefits,
        payments,
        startDateKey: '2000-01-01',
        endDateKey: '2099-12-31',
      }),
    [couriers, ledgers, stipends, benefits, payments],
  );

  const closingSnapshot = useMemo(
    () =>
      buildDailyClosingSnapshot({
        dateKey: closingDateKey,
        couriers,
        ledgers,
        stipends,
        benefits,
        payments,
        closedByUid: actor.uid,
        closedByEmail: actor.email,
        closedByName: actor.name,
        notes: closingNotes,
      }),
    [closingDateKey, couriers, ledgers, stipends, benefits, payments, actor, closingNotes],
  );

  const filteredBenefits = useMemo(() => {
    if (acaiFilter === 'all') return benefits;
    return benefits.filter((b) => b.status === acaiFilter);
  }, [benefits, acaiFilter]);

  const openPaymentModal = (
    prefillCourierId?: string,
    suggestedCents?: number,
    closingId = '',
  ) => {
    const firstRow =
      allTimeOverview.rows.find((r) => r.courierId === prefillCourierId) ||
      allTimeOverview.rows.find((r) => r.lifetimePendingCents > 0) ||
      allTimeOverview.rows[0];

    const targetId = prefillCourierId || firstRow?.courierId || couriers[0]?.id || '';
    const defaultCents =
      suggestedCents !== undefined
        ? suggestedCents
        : firstRow?.lifetimePendingCents || 0;

    setPayCourierId(targetId);
    setPayAmountInput(
      defaultCents > 0 ? (defaultCents / 100).toFixed(2).replace('.', ',') : '',
    );
    setPayDate(getBrasiliaDateKey());
    setPayMethod('pix');
    setPayNotes('');
    setPayClosingId(closingId);
    setPayIdempotencyKey(makeIdempotencyKey());
    setPaymentModalOpen(true);
  };

  const selectedPayRow = useMemo(
    () => allTimeOverview.rows.find((r) => r.courierId === payCourierId) || null,
    [allTimeOverview.rows, payCourierId],
  );

  const handleSavePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingPayment) return;

    const courierObj = couriers.find((c) => c.id === payCourierId);
    const courierRow = allTimeOverview.rows.find((r) => r.courierId === payCourierId);
    const courierName = courierObj?.name || courierRow?.courierName || '';
    const courierEmail = courierObj?.email || courierRow?.courierEmail || '';

    if (!payCourierId || !courierName || !courierEmail) {
      notifyError(null, 'Selecione um entregador válido com e-mail cadastrado.');
      return;
    }

    const amountCents = reaisInputToCents(payAmountInput);
    if (amountCents < 1) {
      notifyError(null, 'Informe um valor de pagamento válido maior que R$ 0,00.');
      return;
    }

    setSavingPayment(true);
    try {
      await recordCourierPayment({
        courierId: payCourierId,
        courierName,
        courierEmail,
        amountCents,
        paymentDate: payDate,
        paymentMethod: payMethod,
        notes: payNotes,
        closingId: payClosingId,
        idempotencyKey: payIdempotencyKey,
        actor,
      });
      setPaymentModalOpen(false);
      notify(`Pagamento de ${formatCents(amountCents)} registrado para ${courierName}!`);
    } catch (err) {
      notifyError(err, 'Não foi possível registrar o pagamento.');
    } finally {
      setSavingPayment(false);
    }
  };

  const handleSaveDailyClosing = async () => {
    if (busyAction) return;
    setBusyAction(true);
    try {
      await saveDailyClosing(closingSnapshot, actor);
      notify(
        `Fechamento do dia ${formatDateKeyBR(closingDateKey)} salvo no histórico permanente!`,
      );
    } catch (err) {
      notifyError(err, 'Não foi possível salvar o fechamento diário.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleQuickAcaiStatus = async (
    benefit: CourierAcaiBenefit,
    nextStatus: AcaiBenefitStatus,
  ) => {
    if (busyAction) return;
    setBusyAction(true);
    try {
      await updateAcaiBenefitStatus({
        benefitId: benefit.id,
        status: nextStatus,
        estimatedCostCents: benefit.estimatedCostCents,
        notes: benefit.notes,
        actor,
      });
      notify(
        `Açaí 30 ml de ${benefit.courierName} (${formatDateKeyBR(benefit.dateKey)}) atualizado para "${ACAI_STATUS_LABELS[nextStatus]}".`,
      );
    } catch (err) {
      notifyError(err, 'Não foi possível atualizar o status do benefício de açaí.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleSaveAcaiModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBenefit || busyAction) return;
    setBusyAction(true);
    try {
      await updateAcaiBenefitStatus({
        benefitId: editingBenefit.id,
        status: benefitStatusDraft,
        estimatedCostCents: reaisInputToCents(benefitCostInput),
        notes: benefitNotesDraft,
        actor,
      });
      setEditingBenefit(null);
      notify('Benefício de açaí atualizado com sucesso!');
    } catch (err) {
      notifyError(err, 'Erro ao atualizar benefício de açaí.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleSaveLedgerAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLedger || busyAction) return;
    if (!ledgerReasonDraft.trim()) {
      notifyError(null, 'Informe o motivo da correção administrativa.');
      return;
    }
    setBusyAction(true);
    try {
      await recordAdminLedgerAdjustment({
        ledgerId: editingLedger.id,
        nextStatus: ledgerStatusDraft,
        nextAmountCents: reaisInputToCents(ledgerAmountInput),
        reason: ledgerReasonDraft,
        actor,
      });
      setEditingLedger(null);
      notify('Correção registrada com histórico de auditoria.');
    } catch (err) {
      notifyError(err, 'Erro ao salvar correção administrativa.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleConfirmReversePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reversingPayment || busyAction) return;
    if (!reverseReason.trim()) {
      notifyError(null, 'Informe o motivo do estorno.');
      return;
    }
    setBusyAction(true);
    try {
      await reverseCourierPayment({
        paymentId: reversingPayment.id,
        reason: reverseReason,
        actor,
      });
      setReversingPayment(null);
      setReverseReason('');
      notify('Estorno registrado com sucesso.');
    } catch (err) {
      notifyError(err, 'Erro ao registrar estorno.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleBackfillOldOrders = async () => {
    if (busyAction) return;
    setBusyAction(true);
    try {
      const res = await backfillCompletedOrdersToFinance(couriers, actor);
      if (res.createdLedgers > 0) {
        notify(
          `${res.createdLedgers} entrega(s) anterior(es) sincronizada(s) ao financeiro sem duplicidade!`,
        );
      } else {
        notify(
          `Verificadas ${res.checkedOrders} entrega(s) concluída(s): todos os lançamentos já estavam em dia.`,
        );
      }
    } catch (err) {
      notifyError(err, 'Erro ao sincronizar entregas anteriores.');
    } finally {
      setBusyAction(false);
    }
  };

  const detailRow = detailCourierId
    ? allTimeOverview.rows.find((r) => r.courierId === detailCourierId) || null
    : null;
  const detailLedgers = detailCourierId
    ? ledgers.filter((l) => l.courierId === detailCourierId)
    : [];

  return (
    <div className="space-y-6">
      {/* Header + Primary Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-[#2E0B46] flex items-center gap-2">
            <Wallet className="w-5 h-5 text-[#E11D48]" />
            <span>Financeiro dos Entregadores</span>
          </h2>
          <p className="text-xs text-[#5C4B68] mt-1">
            Política vigente: <strong>R$ 7,00</strong> por entrega concluída ·{' '}
            <strong>R$ 30,00</strong> de ajuda de custo por dia trabalhado ·{' '}
            <strong>1 açaí de 30 ml</strong> gratuito por dia (fuso de Brasília).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busyAction}
            onClick={() => void handleBackfillOldOrders()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-[#E4D5EC] bg-white hover:bg-[#FAF6FC] text-xs font-bold text-[#4A0E78] whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busyAction ? 'animate-spin' : ''}`} />
            <span>Sincronizar Entregas</span>
          </button>

          <button
            type="button"
            onClick={() => openPaymentModal()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#4A0E78] hover:bg-[#5B1491] text-white text-xs font-bold whitespace-nowrap shrink-0 transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Registrar Pagamento</span>
          </button>
        </div>
      </div>

      {statusMessage && (
        <div className="p-3.5 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] text-xs font-semibold text-[#065F46] flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div className="p-3.5 rounded-xl bg-[#FFF1F2] border border-[#FECDD3] text-xs font-semibold text-[#BE123C] flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMessage}</span>
          </span>
          <button
            type="button"
            onClick={() => setErrorMessage('')}
            className="text-[#BE123C]"
            aria-label="Fechar alerta"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Highlighted Pending Payout Card + All 7 Indicators */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Highlight Pending Payment */}
        <div className="lg:col-span-4 rounded-2xl bg-[#2E0B46] text-white p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#E4D5EC] uppercase tracking-wider">
              Total Pendente de Pagamento
            </span>
            <Banknote className="w-5 h-5 text-[#FB7185]" />
          </div>
          <div>
            <p className="font-display text-3xl font-extrabold tabular-nums">
              {formatCents(overview.totalLifetimePendingCents)}
            </p>
            <p className="text-[11px] text-[#D8C7E3] mt-1 tabular-nums">
              Acumulado devido: {formatCents(overview.totalLifetimeDueCents)} · Já pago:{' '}
              {formatCents(overview.totalLifetimePaidCents)}
            </p>
          </div>
          <div className="pt-2 border-t border-white/10 flex items-center justify-between text-xs">
            <span className="text-[#E4D5EC]">
              {overview.rows.filter((r) => r.lifetimePendingCents > 0).length} entregador(es) com saldo em aberto
            </span>
            <button
              type="button"
              onClick={() => openPaymentModal()}
              className="px-3 py-1 rounded-lg bg-[#E11D48] hover:bg-[#BE123C] text-white font-bold whitespace-nowrap shrink-0"
            >
              Pagar agora
            </button>
          </div>
        </div>

        {/* Remaining 6 Indicators */}
        <div className="lg:col-span-8 grid grid-cols-2 sm:grid-cols-3 gap-3">
          <div className="p-4 rounded-2xl bg-white border border-[#EFE6F2] flex flex-col justify-between">
            <span className="text-[11px] font-semibold text-[#6E5B7B]">
              Entregas realizadas
            </span>
            <p className="font-display text-2xl font-bold text-[#2E0B46] tabular-nums mt-1">
              {overview.totalDeliveries}
            </p>
            <span className="text-[11px] text-[#8D7A9B] mt-0.5 tabular-nums">
              R$ 7,00 por entrega
            </span>
          </div>

          <div className="p-4 rounded-2xl bg-white border border-[#EFE6F2] flex flex-col justify-between">
            <span className="text-[11px] font-semibold text-[#6E5B7B]">
              Pgto. por entregas
            </span>
            <p className="font-display text-xl font-bold text-[#4A0E78] tabular-nums mt-1">
              {formatCents(overview.totalDeliveryPayCents)}
            </p>
            <span className="text-[11px] text-[#8D7A9B] mt-0.5">
              Período selecionado
            </span>
          </div>

          <div className="p-4 rounded-2xl bg-white border border-[#EFE6F2] flex flex-col justify-between">
            <span className="text-[11px] font-semibold text-[#6E5B7B]">
              Total ajuda de custo
            </span>
            <p className="font-display text-xl font-bold text-[#2E0B46] tabular-nums mt-1">
              {formatCents(overview.totalStipendCents)}
            </p>
            <span className="text-[11px] text-[#8D7A9B] mt-0.5">
              R$ 30,00 / dia trabalhado
            </span>
          </div>

          <div className="p-4 rounded-2xl bg-white border border-[#EFE6F2] flex flex-col justify-between">
            <span className="text-[11px] font-semibold text-[#6E5B7B]">
              Despesas gerais (dinheiro)
            </span>
            <p className="font-display text-xl font-bold text-[#2E0B46] tabular-nums mt-1">
              {formatCents(overview.totalGeneralExpensesCents)}
            </p>
            <span className="text-[11px] text-[#8D7A9B] mt-0.5">
              Entregas + ajuda de custo
            </span>
          </div>

          <div className="p-4 rounded-2xl bg-white border border-[#EFE6F2] flex flex-col justify-between">
            <span className="text-[11px] font-semibold text-[#6E5B7B]">
              Total já pago
            </span>
            <p className="font-display text-xl font-bold text-[#059669] tabular-nums mt-1">
              {formatCents(overview.totalPaidPeriodCents)}
            </p>
            <span className="text-[11px] text-[#8D7A9B] mt-0.5 tabular-nums">
              Geral: {formatCents(overview.totalLifetimePaidCents)}
            </span>
          </div>

          <div className="p-4 rounded-2xl bg-white border border-[#EFE6F2] flex flex-col justify-between">
            <span className="text-[11px] font-semibold text-[#6E5B7B]">
              Benefícios açaí 30 ml
            </span>
            <p className="font-display text-xl font-bold text-[#4A0E78] tabular-nums mt-1">
              {overview.totalAcaiBenefits} un.
            </p>
            <span className="text-[11px] text-[#8D7A9B] mt-0.5 tabular-nums">
              Custo produto loja: {formatCents(overview.totalAcaiStoreCostCents)}
            </span>
          </div>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 border-b border-[#EFE6F2]">
        {(
          [
            { id: 'overview', label: 'Resumo & Relatórios', icon: Truck },
            { id: 'closing', label: `Fechamento Diário (${closings.length})`, icon: ClipboardCheck },
            { id: 'acai', label: `Benefícios Açaí 30 ml (${benefits.length})`, icon: Coffee },
            { id: 'payments', label: `Pagamentos & Auditoria (${payments.length})`, icon: History },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2.5 rounded-t-xl text-xs font-bold whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                active
                  ? 'border-[#4A0E78] text-[#4A0E78] bg-[#FAF6FC]'
                  : 'border-transparent text-[#6E5B7B] hover:text-[#2E0B46]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* SUBTAB 1: OVERVIEW & REPORTS */}
      {subTab === 'overview' && (
        <div className="space-y-4">
          {/* Period Filters + Exports */}
          <div className="bg-white border border-[#EFE6F2] rounded-2xl p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'today', label: 'Hoje' },
                    { id: 'yesterday', label: 'Ontem' },
                    { id: 'last7', label: 'Últimos 7 dias' },
                    { id: 'thisMonth', label: 'Este mês' },
                    { id: 'lastMonth', label: 'Mês anterior' },
                    { id: 'custom', label: 'Personalizado' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setPreset(item.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
                      preset === item.id
                        ? 'bg-[#4A0E78] text-white'
                        : 'bg-[#FAF6FC] text-[#4A3856] hover:bg-[#F4EBF9]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {preset === 'custom' ? (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <label className="flex items-center gap-1.5 text-[#5C4B68] font-semibold">
                    <span>De:</span>
                    <input
                      type="date"
                      value={customStart}
                      onChange={(e) => setCustomStart(e.target.value)}
                      className="h-9 px-2.5 rounded-lg border border-[#E4D5EC] text-xs font-semibold text-[#2E0B46]"
                    />
                  </label>
                  <label className="flex items-center gap-1.5 text-[#5C4B68] font-semibold">
                    <span>Até:</span>
                    <input
                      type="date"
                      value={customEnd}
                      onChange={(e) => setCustomEnd(e.target.value)}
                      className="h-9 px-2.5 rounded-lg border border-[#E4D5EC] text-xs font-semibold text-[#2E0B46]"
                    />
                  </label>
                </div>
              ) : (
                <p className="text-[11px] font-medium text-[#6E5B7B]">
                  Período ativo: <strong className="text-[#2E0B46]">{dateRange.label}</strong>
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold text-[#6E5B7B] mr-1 flex items-center gap-1">
                <Download className="w-3.5 h-3.5" />
                <span>Exportar relatório:</span>
              </span>
              <button
                type="button"
                onClick={() =>
                  exportCourierFinancePDF({
                    storeName: settings.storeName,
                    periodLabel: dateRange.label,
                    overview,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] hover:bg-[#FFE4E6] text-xs font-bold text-[#BE123C] whitespace-nowrap shrink-0"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>PDF</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  exportCourierFinanceExcel({
                    storeName: settings.storeName,
                    periodLabel: dateRange.label,
                    overview,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] hover:bg-[#D1FAE5] text-xs font-bold text-[#065F46] whitespace-nowrap shrink-0"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Excel</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  exportCourierFinanceCSV({
                    storeName: settings.storeName,
                    periodLabel: dateRange.label,
                    overview,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E4D5EC] bg-[#FAF6FC] hover:bg-[#F4EBF9] text-xs font-bold text-[#4A0E78] whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>CSV</span>
              </button>
            </div>
          </div>

          {/* Individual Courier Table */}
          <div className="bg-white border border-[#EFE6F2] rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#EFE6F2] flex items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold text-[#2E0B46]">
                Resumo Individual por Entregador ({overview.rows.length})
              </h3>
              <span className="text-[11px] text-[#6E5B7B]">
                Benefício de açaí contabilizado separadamente do dinheiro a pagar
              </span>
            </div>

            {loading ? (
              <div className="p-8 text-center text-xs text-[#6E5B7B]">
                Carregando lançamentos financeiros...
              </div>
            ) : overview.rows.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <Wallet className="w-8 h-8 text-[#8D7A9B] mx-auto" />
                <p className="text-sm font-bold text-[#2E0B46]">
                  Nenhum entregador ou lançamento encontrado
                </p>
                <p className="text-xs text-[#5C4B68]">
                  Cadastre entregadores na aba Entregadores e conclua entregas para visualizar os cálculos automáticos aqui.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#FAF6FC] border-b border-[#EFE6F2] text-[11px] font-bold text-[#5C4B68] uppercase tracking-wider">
                      <th className="py-3 px-4">Entregador</th>
                      <th className="py-3 px-3 text-right">Entregas</th>
                      <th className="py-3 px-3 text-right">Valor Entregas</th>
                      <th className="py-3 px-3 text-right">Ajuda de Custo</th>
                      <th className="py-3 px-3 text-center">Açaí 30 ml</th>
                      <th className="py-3 px-3 text-right">Total a Receber</th>
                      <th className="py-3 px-3 text-right">Já Recebido</th>
                      <th className="py-3 px-3 text-right">Saldo Pendente</th>
                      <th className="py-3 px-3">Status</th>
                      <th className="py-3 px-4 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F4EBF9] text-xs">
                    {overview.rows.map((row) => (
                      <tr key={row.courierId} className="hover:bg-[#FAF6FC]/60 transition-colors">
                        <td className="py-3.5 px-4">
                          <p className="font-bold text-[#2E0B46]">{row.courierName}</p>
                          <p className="text-[11px] text-[#6E5B7B]">{row.courierEmail || 'Sem e-mail'}</p>
                        </td>
                        <td className="py-3.5 px-3 text-right font-bold text-[#2E0B46] tabular-nums">
                          {row.deliveriesCount}
                        </td>
                        <td className="py-3.5 px-3 text-right font-semibold text-[#4A0E78] tabular-nums">
                          {formatCents(row.deliveryPayCents)}
                        </td>
                        <td className="py-3.5 px-3 text-right tabular-nums">
                          <span className="font-semibold text-[#2E0B46]">
                            {formatCents(row.stipendCents)}
                          </span>
                          {row.stipendDaysCount > 0 && (
                            <span className="block text-[10px] text-[#8D7A9B]">
                              {row.stipendDaysCount} dia(s)
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-3 text-center">
                          {row.acaiCount > 0 ? (
                            <div className="inline-flex flex-col items-center">
                              <span className="font-bold text-[#4A0E78] tabular-nums">
                                {row.acaiCount} un.
                              </span>
                              <span className="text-[10px] text-[#6E5B7B]">
                                {row.acaiDeliveredCount} ent. · {row.acaiAvailableCount} disp.
                              </span>
                            </div>
                          ) : (
                            <span className="text-[#8D7A9B]">0</span>
                          )}
                        </td>
                        <td className="py-3.5 px-3 text-right tabular-nums">
                          <span className="font-bold text-[#2E0B46]">
                            {formatCents(row.periodDueCents)}
                          </span>
                          {row.lifetimeDueCents !== row.periodDueCents && (
                            <span className="block text-[10px] text-[#8D7A9B]">
                              Geral: {formatCents(row.lifetimeDueCents)}
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-3 text-right font-semibold text-[#059669] tabular-nums">
                          {formatCents(row.lifetimePaidCents)}
                        </td>
                        <td className="py-3.5 px-3 text-right font-extrabold tabular-nums">
                          <span
                            className={
                              row.lifetimePendingCents > 0 ? 'text-[#E11D48]' : 'text-[#059669]'
                            }
                          >
                            {formatCents(row.lifetimePendingCents)}
                          </span>
                        </td>
                        <td className="py-3.5 px-3">
                          <span
                            className={`inline-block px-2.5 py-1 rounded-lg border text-[11px] font-bold whitespace-nowrap ${getBalanceBadgeClasses(
                              row.paymentStatus,
                            )}`}
                          >
                            {BALANCE_STATUS_LABELS[row.paymentStatus]}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openPaymentModal(row.courierId, row.lifetimePendingCents)}
                              className="px-2.5 py-1.5 rounded-lg bg-[#4A0E78] hover:bg-[#5B1491] text-white text-[11px] font-bold whitespace-nowrap"
                            >
                              Pagar
                            </button>
                            <button
                              type="button"
                              onClick={() => setDetailCourierId(row.courierId)}
                              className="px-2.5 py-1.5 rounded-lg border border-[#E4D5EC] bg-white hover:bg-[#FAF6FC] text-[#4A0E78] text-[11px] font-bold whitespace-nowrap"
                            >
                              Lançamentos
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}

                    {/* Store Total Row */}
                    <tr className="bg-[#FAF6FC] font-bold text-[#2E0B46] border-t-2 border-[#E4D5EC]">
                      <td className="py-3.5 px-4">TOTAL GERAL DA LOJA</td>
                      <td className="py-3.5 px-3 text-right tabular-nums">
                        {overview.totalDeliveries}
                      </td>
                      <td className="py-3.5 px-3 text-right tabular-nums">
                        {formatCents(overview.totalDeliveryPayCents)}
                      </td>
                      <td className="py-3.5 px-3 text-right tabular-nums">
                        {formatCents(overview.totalStipendCents)}
                      </td>
                      <td className="py-3.5 px-3 text-center tabular-nums">
                        {overview.totalAcaiBenefits} un.
                      </td>
                      <td className="py-3.5 px-3 text-right tabular-nums">
                        {formatCents(overview.totalGeneralExpensesCents)}
                      </td>
                      <td className="py-3.5 px-3 text-right text-[#059669] tabular-nums">
                        {formatCents(overview.totalLifetimePaidCents)}
                      </td>
                      <td className="py-3.5 px-3 text-right text-[#E11D48] tabular-nums">
                        {formatCents(overview.totalLifetimePendingCents)}
                      </td>
                      <td className="py-3.5 px-3" colSpan={2} />
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBTAB 2: DAILY CLOSING (FECHAMENTO DIÁRIO) */}
      {subTab === 'closing' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#EFE6F2] rounded-2xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-[#2E0B46] flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-[#E11D48]" />
                  <span>Fechamento Diário ({formatDateKeyBR(closingDateKey)})</span>
                </h3>
                <p className="text-xs text-[#5C4B68] mt-0.5">
                  Confira os valores do dia no horário de Brasília, registre pagamentos individuais e salve o fechamento permanente no histórico.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  value={closingDateKey}
                  onChange={(e) => setClosingDateKey(e.target.value)}
                  className="h-10 px-3 rounded-xl border border-[#E4D5EC] text-xs font-bold text-[#2E0B46]"
                />
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void handleSaveDailyClosing()}
                  className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-[#4A0E78] hover:bg-[#5B1491] text-white text-xs font-bold whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Fechar Dia e Salvar Histórico</span>
                </button>
              </div>
            </div>

            <div>
              <input
                type="text"
                value={closingNotes}
                onChange={(e) => setClosingNotes(e.target.value)}
                placeholder="Observação opcional do fechamento diário (ex: Turno completo fechado às 23h)..."
                className="w-full h-10 px-3.5 rounded-xl border border-[#E4D5EC] text-xs focus:outline-none focus:border-[#4A0E78]"
              />
            </div>

            {closingSnapshot.courierSummaries.length === 0 ? (
              <div className="p-8 rounded-2xl bg-[#FAF6FC] border border-dashed border-[#D8C2E6] text-center text-xs text-[#5C4B68]">
                Nenhuma entrega ou movimentação financeira registrada em{' '}
                <strong>{formatDateKeyBR(closingDateKey)}</strong>.
              </div>
            ) : (
              <div className="overflow-x-auto border border-[#EFE6F2] rounded-xl">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#FAF6FC] border-b border-[#EFE6F2] text-[11px] font-bold text-[#5C4B68] uppercase">
                      <th className="py-2.5 px-3">Entregador</th>
                      <th className="py-2.5 px-3 text-right">Entregas</th>
                      <th className="py-2.5 px-3 text-right">Remuneração</th>
                      <th className="py-2.5 px-3 text-right">Ajuda de Custo</th>
                      <th className="py-2.5 px-3 text-right">Total do Dia</th>
                      <th className="py-2.5 px-3 text-center">Açaí 30 ml</th>
                      <th className="py-2.5 px-3">Situação Geral</th>
                      <th className="py-2.5 px-3 text-right">Pagamento</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F4EBF9] text-xs">
                    {closingSnapshot.courierSummaries.map((c) => (
                      <tr key={c.courierId}>
                        <td className="py-3 px-3 font-bold text-[#2E0B46]">{c.courierName}</td>
                        <td className="py-3 px-3 text-right tabular-nums">{c.deliveriesCount}</td>
                        <td className="py-3 px-3 text-right tabular-nums">
                          {formatCents(c.deliveryPayCents)}
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums">
                          {formatCents(c.stipendCents)}
                        </td>
                        <td className="py-3 px-3 text-right font-bold text-[#4A0E78] tabular-nums">
                          {formatCents(c.totalDueCents)}
                        </td>
                        <td className="py-3 px-3 text-center">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-md border text-[10px] font-bold ${getAcaiBadgeClasses(
                              c.acaiBenefitStatus,
                            )}`}
                          >
                            {c.acaiBenefitStatus === 'none'
                              ? 'Sem registro'
                              : ACAI_STATUS_LABELS[c.acaiBenefitStatus]}
                          </span>
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-md border text-[10px] font-bold ${getBalanceBadgeClasses(
                              c.paymentStatus,
                            )}`}
                          >
                            {BALANCE_STATUS_LABELS[c.paymentStatus]}
                          </span>
                          {c.pendingCents > 0 && (
                            <span className="block text-[10px] text-[#BE123C] mt-0.5 tabular-nums">
                              Pendente: {formatCents(c.pendingCents)}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              openPaymentModal(
                                c.courierId,
                                c.pendingCents > 0 ? c.pendingCents : c.totalDueCents,
                                closingDateKey,
                              )
                            }
                            className="px-2.5 py-1.5 rounded-lg bg-[#4A0E78] text-white text-[11px] font-bold whitespace-nowrap"
                          >
                            Registrar Pgto.
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Permanent History of Saved Daily Closings */}
          <div className="bg-white border border-[#EFE6F2] rounded-2xl p-5 space-y-3">
            <h3 className="font-display text-base font-bold text-[#2E0B46]">
              Histórico Permanente de Fechamentos Diários ({closings.length})
            </h3>
            {closings.length === 0 ? (
              <p className="text-xs text-[#6E5B7B]">
                Nenhum fechamento diário salvo ainda. Ao clicar em &quot;Fechar Dia e Salvar Histórico&quot;, o resumo do dia fica arquivado permanentemente aqui.
              </p>
            ) : (
              <div className="divide-y divide-[#F4EBF9] border border-[#EFE6F2] rounded-xl">
                {closings.map((cls) => (
                  <div
                    key={cls.id}
                    className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <p className="font-bold text-[#2E0B46] tabular-nums">
                        Dia {formatDateKeyBR(cls.dateKey)} · {cls.totalDeliveries} entrega(s) ·{' '}
                        {cls.totalAcaiBenefits} açaí(s) 30 ml
                      </p>
                      <p className="text-[11px] text-[#6E5B7B]">
                        Fechado por {cls.closedByName} ({cls.closedByEmail})
                        {cls.notes ? ` · Obs: ${cls.notes}` : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 tabular-nums">
                      <span className="font-bold text-[#4A0E78]">
                        Devido no dia: {formatCents(cls.totalDueCents)}
                      </span>
                      <span className="font-semibold text-[#059669]">
                        Pago no dia: {formatCents(cls.totalPaidCents)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedClosingView(cls)}
                        className="px-2.5 py-1 rounded-lg border border-[#E4D5EC] text-[#4A0E78] font-bold hover:bg-[#FAF6FC]"
                      >
                        Ver Detalhes
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBTAB 3: FREE 30ML ACAI BENEFIT CONTROL */}
      {subTab === 'acai' && (
        <div className="bg-white border border-[#EFE6F2] rounded-2xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-bold text-[#2E0B46]">
                Controle de Benefício Diário — Açaí 30 ml
              </h3>
              <p className="text-xs text-[#5C4B68]">
                1 açaí gratuito de 30 ml por dia trabalhado. O custo interno da loja é contabilizado separadamente do pagamento financeiro.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'Todos' },
                  { id: 'available', label: 'Disponível' },
                  { id: 'delivered', label: 'Entregue' },
                  { id: 'not_withdrawn', label: 'Não retirado' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setAcaiFilter(f.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap ${
                    acaiFilter === f.id
                      ? 'bg-[#4A0E78] text-white'
                      : 'bg-[#FAF6FC] text-[#4A3856]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {filteredBenefits.length === 0 ? (
            <p className="text-xs text-[#6E5B7B] py-6 text-center">
              Nenhum registro de benefício de açaí para este filtro.
            </p>
          ) : (
            <div className="overflow-x-auto border border-[#EFE6F2] rounded-xl">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#FAF6FC] border-b border-[#EFE6F2] text-[11px] font-bold text-[#5C4B68] uppercase">
                    <th className="py-2.5 px-3">Data (Brasília)</th>
                    <th className="py-2.5 px-3">Entregador</th>
                    <th className="py-2.5 px-3">Benefício</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Custo Loja</th>
                    <th className="py-2.5 px-3">Liberação / Responsável</th>
                    <th className="py-2.5 px-3 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F4EBF9]">
                  {filteredBenefits.map((ben) => (
                    <tr key={ben.id}>
                      <td className="py-3 px-3 font-bold text-[#2E0B46] tabular-nums">
                        {formatDateKeyBR(ben.dateKey)}
                      </td>
                      <td className="py-3 px-3">
                        <p className="font-bold text-[#2E0B46]">{ben.courierName}</p>
                        <p className="text-[11px] text-[#6E5B7B]">{ben.courierEmail}</p>
                      </td>
                      <td className="py-3 px-3 font-semibold text-[#4A0E78]">
                        1x Açaí {ben.volumeMl} ml
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`inline-block px-2.5 py-0.5 rounded-md border text-[11px] font-bold ${getAcaiBadgeClasses(
                            ben.status,
                          )}`}
                        >
                          {ACAI_STATUS_LABELS[ben.status]}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-[#4A3856]">
                        {formatCents(ben.estimatedCostCents)}
                      </td>
                      <td className="py-3 px-3 text-[11px] text-[#5C4B68]">
                        {ben.releasedByName || ben.releasedByEmail ? (
                          <div>
                            <p className="font-semibold text-[#2E0B46]">
                              {ben.releasedByName || ben.releasedByEmail}
                            </p>
                            {ben.releasedAt && (
                              <p className="tabular-nums">
                                {new Date(ben.releasedAt).toLocaleString('pt-BR', {
                                  timeZone: 'America/Sao_Paulo',
                                })}
                              </p>
                            )}
                          </div>
                        ) : (
                          <span>Aguardando liberação</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {ben.status !== 'delivered' && (
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() => void handleQuickAcaiStatus(ben, 'delivered')}
                              className="px-2.5 py-1 rounded-lg bg-[#059669] text-white text-[11px] font-bold whitespace-nowrap"
                            >
                              Entregar
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setEditingBenefit(ben);
                              setBenefitStatusDraft(ben.status);
                              setBenefitCostInput(
                                (ben.estimatedCostCents / 100).toFixed(2).replace('.', ','),
                              );
                              setBenefitNotesDraft(ben.notes || '');
                            }}
                            className="px-2.5 py-1 rounded-lg border border-[#E4D5EC] text-[#4A0E78] text-[11px] font-bold whitespace-nowrap"
                          >
                            Editar
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 4: PAYMENTS & AUDIT LOG */}
      {subTab === 'payments' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Payments History */}
          <div className="bg-white border border-[#EFE6F2] rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-[#2E0B46]">
                Pagamentos Registrados ({payments.length})
              </h3>
              <button
                type="button"
                onClick={() => openPaymentModal()}
                className="px-3 py-1.5 rounded-lg bg-[#4A0E78] text-white text-xs font-bold"
              >
                + Novo Pagamento
              </button>
            </div>
            {payments.length === 0 ? (
              <p className="text-xs text-[#6E5B7B] py-4">
                Nenhum pagamento registrado até o momento.
              </p>
            ) : (
              <div className="divide-y divide-[#F4EBF9] border border-[#EFE6F2] rounded-xl max-h-[520px] overflow-y-auto">
                {payments.map((pay) => (
                  <div key={pay.id} className="p-3.5 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#2E0B46]">{pay.courierName}</span>
                      <span
                        className={`font-extrabold tabular-nums ${
                          pay.status === 'reversed'
                            ? 'text-[#8D7A9B] line-through'
                            : 'text-[#059669]'
                        }`}
                      >
                        {formatCents(pay.amountCents)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5C4B68]">
                      <span className="tabular-nums">
                        {formatDateKeyBR(pay.paymentDate)} ·{' '}
                        {COURIER_PAYMENT_METHOD_LABELS[pay.paymentMethod]}
                        {pay.notes ? ` · ${pay.notes}` : ''}
                      </span>
                      {pay.status === 'confirmed' ? (
                        <button
                          type="button"
                          onClick={() => {
                            setReversingPayment(pay);
                            setReverseReason('');
                          }}
                          className="inline-flex items-center gap-1 text-[#BE123C] font-bold hover:underline"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Estornar</span>
                        </button>
                      ) : (
                        <span className="text-[#BE123C] font-bold">Estornado</span>
                      )}
                    </div>
                    <p className="text-[10px] text-[#8D7A9B]">
                      Responsável: {pay.recordedByName} ({pay.recordedByEmail})
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Immutable Audit History */}
          <div className="bg-white border border-[#EFE6F2] rounded-2xl p-5 space-y-3">
            <h3 className="font-display text-base font-bold text-[#2E0B46]">
              Histórico de Alterações & Auditoria ({audits.length})
            </h3>
            {audits.length === 0 ? (
              <p className="text-xs text-[#6E5B7B] py-4">
                Ainda não há movimentações registradas na auditoria.
              </p>
            ) : (
              <div className="divide-y divide-[#F4EBF9] border border-[#EFE6F2] rounded-xl max-h-[520px] overflow-y-auto">
                {audits.map((aud) => (
                  <div key={aud.id} className="p-3.5 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#2E0B46]">
                        {aud.courierName || 'Loja'}
                      </span>
                      <span className="text-[11px] font-bold text-[#4A0E78] tabular-nums">
                        {formatDateKeyBR(aud.dateKey)}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#4A3856]">{aud.description}</p>
                    <p className="text-[10px] text-[#8D7A9B]">
                      Por {aud.actorName || aud.actorEmail || 'Sistema'}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL: RECORD PAYMENT */}
      {paymentModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#2E0B46]/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-[#EFE6F2] w-full max-w-md p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-[#2E0B46]">
                Registrar Pagamento ao Entregador
              </h3>
              <button
                type="button"
                onClick={() => setPaymentModalOpen(false)}
                className="p-1.5 rounded-lg text-[#6E5B7B] hover:bg-[#FAF6FC]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSavePayment} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-[#4A3856] mb-1">
                  Entregador
                </label>
                <select
                  required
                  value={payCourierId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setPayCourierId(nextId);
                    const found = allTimeOverview.rows.find((r) => r.courierId === nextId);
                    if (found && found.lifetimePendingCents > 0) {
                      setPayAmountInput(
                        (found.lifetimePendingCents / 100).toFixed(2).replace('.', ','),
                      );
                    }
                  }}
                  className="w-full h-11 px-3 rounded-xl border border-[#E4D5EC] text-sm text-[#2E0B46] bg-white"
                >
                  <option value="">Selecione um entregador...</option>
                  {allTimeOverview.rows.map((r) => (
                    <option key={r.courierId} value={r.courierId}>
                      {r.courierName} (Pendente: {formatCents(r.lifetimePendingCents)})
                    </option>
                  ))}
                </select>
              </div>

              {selectedPayRow && (
                <div className="p-3 rounded-xl bg-[#FAF6FC] border border-[#E4D5EC] flex items-center justify-between text-xs">
                  <span className="text-[#5C4B68]">Saldo pendente atual:</span>
                  <div className="flex items-center gap-2">
                    <strong className="text-[#E11D48] tabular-nums">
                      {formatCents(selectedPayRow.lifetimePendingCents)}
                    </strong>
                    {selectedPayRow.lifetimePendingCents > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setPayAmountInput(
                            (selectedPayRow.lifetimePendingCents / 100)
                              .toFixed(2)
                              .replace('.', ','),
                          )
                        }
                        className="px-2 py-0.5 rounded-md bg-white border border-[#E4D5EC] text-[10px] font-bold text-[#4A0E78]"
                      >
                        Usar integral
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#4A3856] mb-1">
                    Valor pago (R$)
                  </label>
                  <input
                    type="text"
                    required
                    value={payAmountInput}
                    onChange={(e) => setPayAmountInput(e.target.value)}
                    placeholder="Ex: 100,00"
                    className="w-full h-11 px-3 rounded-xl border border-[#E4D5EC] text-sm font-bold text-[#2E0B46] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#4A3856] mb-1">
                    Data do pagamento
                  </label>
                  <input
                    type="date"
                    required
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-[#E4D5EC] text-sm text-[#2E0B46]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#4A3856] mb-1">
                  Forma de pagamento
                </label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as CourierPaymentMethod)}
                  className="w-full h-11 px-3 rounded-xl border border-[#E4D5EC] text-sm text-[#2E0B46] bg-white"
                >
                  <option value="pix">PIX</option>
                  <option value="cash">Dinheiro</option>
                  <option value="bank_transfer">Transferência bancária</option>
                  <option value="other">Outros</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#4A3856] mb-1">
                  Observação opcional
                </label>
                <input
                  type="text"
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  placeholder="Ex: Pagamento parcial referente à manhã"
                  className="w-full h-11 px-3 rounded-xl border border-[#E4D5EC] text-sm text-[#2E0B46]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPaymentModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-[#E4D5EC] text-xs font-bold text-[#5C4B68]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingPayment}
                  className="px-5 py-2.5 rounded-xl bg-[#4A0E78] hover:bg-[#5B1491] text-white text-xs font-bold disabled:opacity-50"
                >
                  {savingPayment ? 'Registrando...' : 'Confirmar Pagamento'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: EDIT ACAI BENEFIT */}
      {editingBenefit && (
        <div className="fixed inset-0 z-50 bg-[#2E0B46]/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-[#EFE6F2] w-full max-w-md p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-[#2E0B46]">
                Açaí 30 ml — {editingBenefit.courierName}
              </h3>
              <button
                type="button"
                onClick={() => setEditingBenefit(null)}
                className="p-1.5 rounded-lg text-[#6E5B7B]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveAcaiModal} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-[#4A3856] mb-1">
                  Situação do benefício ({formatDateKeyBR(editingBenefit.dateKey)})
                </label>
                <select
                  value={benefitStatusDraft}
                  onChange={(e) => setBenefitStatusDraft(e.target.value as AcaiBenefitStatus)}
                  className="w-full h-11 px-3 rounded-xl border border-[#E4D5EC] text-sm bg-white"
                >
                  <option value="available">Disponível</option>
                  <option value="delivered">Entregue</option>
                  <option value="not_withdrawn">Não retirado</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#4A3856] mb-1">
                  Custo interno do produto para a loja (R$)
                </label>
                <input
                  type="text"
                  value={benefitCostInput}
                  onChange={(e) => setBenefitCostInput(e.target.value)}
                  placeholder="Ex: 3,50"
                  className="w-full h-11 px-3 rounded-xl border border-[#E4D5EC] text-sm tabular-nums"
                />
                <p className="text-[11px] text-[#6E5B7B] mt-1">
                  Registrado apenas no controle de custos da loja; nunca somado ao saldo a pagar ao entregador.
                </p>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#4A3856] mb-1">
                  Observações
                </label>
                <input
                  type="text"
                  value={benefitNotesDraft}
                  onChange={(e) => setBenefitNotesDraft(e.target.value)}
                  placeholder="Observação opcional..."
                  className="w-full h-11 px-3 rounded-xl border border-[#E4D5EC] text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingBenefit(null)}
                  className="px-4 py-2 rounded-xl border border-[#E4D5EC] text-xs font-bold text-[#5C4B68]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busyAction}
                  className="px-5 py-2 rounded-xl bg-[#4A0E78] text-white text-xs font-bold disabled:opacity-50"
                >
                  Salvar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: COURIER DELIVERY LEDGERS DETAIL & ADMIN CORRECTION */}
      {detailRow && (
        <div className="fixed inset-0 z-50 bg-[#2E0B46]/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-[#EFE6F2] w-full max-w-2xl p-6 space-y-4 shadow-xl max-h-[88vh] flex flex-col">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-lg font-bold text-[#2E0B46]">
                  Lançamentos de {detailRow.courierName}
                </h3>
                <p className="text-xs text-[#6E5B7B] tabular-nums">
                  Acumulado devido: {formatCents(detailRow.lifetimeDueCents)} · Pago:{' '}
                  {formatCents(detailRow.lifetimePaidCents)} · Pendente:{' '}
                  {formatCents(detailRow.lifetimePendingCents)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailCourierId(null)}
                className="p-1.5 rounded-lg text-[#6E5B7B]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-y-auto divide-y divide-[#F4EBF9] border border-[#EFE6F2] rounded-xl flex-1">
              {detailLedgers.length === 0 ? (
                <p className="p-6 text-center text-xs text-[#6E5B7B]">
                  Nenhuma entrega lançada ainda para este entregador.
                </p>
              ) : (
                detailLedgers.map((l) => (
                  <div
                    key={l.id}
                    className="p-3.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <p className="font-bold text-[#2E0B46]">
                        Pedido #{l.orderCode} · {formatDateKeyBR(l.dateKey)}
                        {l.status === 'voided' && (
                          <span className="ml-2 px-2 py-0.5 rounded bg-[#FFF1F2] text-[#BE123C] text-[10px]">
                            Anulado
                          </span>
                        )}
                      </p>
                      <p className="text-[11px] text-[#6E5B7B]">
                        {l.customerName} · {l.neighborhood} ({l.city})
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span
                        className={`font-bold tabular-nums ${
                          l.status === 'voided'
                            ? 'text-[#8D7A9B] line-through'
                            : 'text-[#4A0E78]'
                        }`}
                      >
                        {formatCents(l.amountCents)}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingLedger(l);
                          setLedgerStatusDraft(l.status);
                          setLedgerAmountInput((l.amountCents / 100).toFixed(2).replace('.', ','));
                          setLedgerReasonDraft('');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#E4D5EC] text-[#4A0E78] font-bold hover:bg-[#FAF6FC]"
                      >
                        <Edit3 className="w-3 h-3" />
                        <span>Corrigir</span>
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: ADMIN LEDGER CORRECTION */}
      {editingLedger && (
        <div className="fixed inset-0 z-[60] bg-[#2E0B46]/55 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-[#EFE6F2] w-full max-w-md p-6 space-y-4 shadow-xl">
            <h3 className="font-display text-base font-bold text-[#2E0B46]">
              Correção Administrativa — Pedido #{editingLedger.orderCode}
            </h3>
            <form onSubmit={handleSaveLedgerAdjustment} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-[#4A3856] mb-1">Status</label>
                <select
                  value={ledgerStatusDraft}
                  onChange={(e) => setLedgerStatusDraft(e.target.value as LedgerStatus)}
                  className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm bg-white"
                >
                  <option value="active">Ativo (Contabilizar)</option>
                  <option value="voided">Anulado (Não contabilizar)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#4A3856] mb-1">Valor (R$)</label>
                <input
                  type="text"
                  value={ledgerAmountInput}
                  onChange={(e) => setLedgerAmountInput(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#4A3856] mb-1">
                  Motivo obrigatório (fica salvo na auditoria)
                </label>
                <input
                  type="text"
                  required
                  value={ledgerReasonDraft}
                  onChange={(e) => setLedgerReasonDraft(e.target.value)}
                  placeholder="Ex: Pedido entregue com ajuste combinado"
                  className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingLedger(null)}
                  className="px-4 py-2 rounded-xl border border-[#E4D5EC] text-xs font-bold text-[#5C4B68]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busyAction}
                  className="px-5 py-2 rounded-xl bg-[#4A0E78] text-white text-xs font-bold"
                >
                  Salvar Correção
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: REVERSE PAYMENT */}
      {reversingPayment && (
        <div className="fixed inset-0 z-[60] bg-[#2E0B46]/55 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-[#EFE6F2] w-full max-w-md p-6 space-y-4 shadow-xl">
            <h3 className="font-display text-base font-bold text-[#BE123C]">
              Estornar Pagamento — {reversingPayment.courierName}
            </h3>
            <p className="text-xs text-[#5C4B68]">
              Valor: <strong>{formatCents(reversingPayment.amountCents)}</strong>. O registro permanecerá no histórico como estornado para auditoria.
            </p>
            <form onSubmit={handleConfirmReversePayment} className="space-y-3">
              <input
                type="text"
                required
                value={reverseReason}
                onChange={(e) => setReverseReason(e.target.value)}
                placeholder="Motivo do estorno..."
                className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReversingPayment(null)}
                  className="px-4 py-2 rounded-xl border border-[#E4D5EC] text-xs font-bold text-[#5C4B68]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busyAction}
                  className="px-4 py-2 rounded-xl bg-[#E11D48] text-white text-xs font-bold"
                >
                  Confirmar Estorno
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: SAVED DAILY CLOSING DETAILS */}
      {selectedClosingView && (
        <div className="fixed inset-0 z-50 bg-[#2E0B46]/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-[#EFE6F2] w-full max-w-2xl p-6 space-y-4 shadow-xl max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-lg font-bold text-[#2E0B46]">
                  Fechamento Arquivado — {formatDateKeyBR(selectedClosingView.dateKey)}
                </h3>
                <p className="text-xs text-[#6E5B7B]">
                  Salvo por {selectedClosingView.closedByName} ({selectedClosingView.closedByEmail})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedClosingView(null)}
                className="p-1.5 rounded-lg text-[#6E5B7B]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="overflow-y-auto border border-[#EFE6F2] rounded-xl">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#FAF6FC] border-b border-[#EFE6F2] text-[11px] font-bold text-[#5C4B68]">
                    <th className="py-2.5 px-3">Entregador</th>
                    <th className="py-2.5 px-3 text-right">Entregas</th>
                    <th className="py-2.5 px-3 text-right">Valor Entregas</th>
                    <th className="py-2.5 px-3 text-right">Ajuda de Custo</th>
                    <th className="py-2.5 px-3 text-right">Total Dia</th>
                    <th className="py-2.5 px-3 text-center">Açaí 30 ml</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F4EBF9]">
                  {selectedClosingView.courierSummaries.map((cs) => (
                    <tr key={cs.courierId}>
                      <td className="py-2.5 px-3 font-bold text-[#2E0B46]">{cs.courierName}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums">{cs.deliveriesCount}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        {formatCents(cs.deliveryPayCents)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        {formatCents(cs.stipendCents)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-bold text-[#4A0E78] tabular-nums">
                        {formatCents(cs.totalDueCents)}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        {cs.acaiBenefitStatus === 'none'
                          ? '-'
                          : ACAI_STATUS_LABELS[cs.acaiBenefitStatus]}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
