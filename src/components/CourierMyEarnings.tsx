import React, { useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  CalendarDays,
  CheckCircle2,
  Coffee,
  PackageCheck,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  subscribeCourierAcaiBenefits,
  subscribeCourierDailyStipends,
  subscribeCourierDeliveryLedgers,
  subscribeCourierPayments,
} from '../services/firestoreService.ts';
import type {
  AcaiBenefitStatus,
  Courier,
  CourierAcaiBenefit,
  CourierBalanceStatus,
  CourierDailyStipend,
  CourierDeliveryLedger,
  CourierPayment,
} from '../types/index.ts';
import {
  ACAI_STATUS_LABELS,
  BALANCE_STATUS_LABELS,
  computeCourierPeriodBuckets,
  COURIER_PAYMENT_METHOD_LABELS,
  formatCents,
  formatDateKeyBR,
  getBrasiliaDateKey,
  resolveBalanceStatus,
} from '../utils/courierFinance.ts';

interface CourierMyEarningsProps {
  courier: Courier;
}

type HistoryGranularity = 'day' | 'week' | 'month';

function getAcaiBadgeClasses(status: AcaiBenefitStatus | 'none'): string {
  if (status === 'delivered') return 'bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]';
  if (status === 'available') return 'bg-[#F4EBF9] text-[#4A0E78] border-[#D8C2E6]';
  if (status === 'not_withdrawn') return 'bg-[#F3F4F6] text-[#4B5563] border-[#D1D5DB]';
  return 'bg-[#FAF6FC] text-[#8D7A9B] border-[#E4D5EC]';
}

function getBalanceBadgeClasses(status: CourierBalanceStatus): string {
  if (status === 'paid') return 'bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]';
  if (status === 'partial') return 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]';
  if (status === 'pending') return 'bg-[#FFF1F2] text-[#BE123C] border-[#FECDD3]';
  return 'bg-[#FAF6FC] text-[#6E5B7B] border-[#E4D5EC]';
}

export const CourierMyEarnings: React.FC<CourierMyEarningsProps> = ({ courier }) => {
  const [ledgers, setLedgers] = useState<CourierDeliveryLedger[]>([]);
  const [stipends, setStipends] = useState<CourierDailyStipend[]>([]);
  const [benefits, setBenefits] = useState<CourierAcaiBenefit[]>([]);
  const [payments, setPayments] = useState<CourierPayment[]>([]);
  const [loading, setLoading] = useState(true);
  const [granularity, setGranularity] = useState<HistoryGranularity>('day');

  useEffect(() => {
    const email = courier.email?.trim().toLowerCase();
    if (!email) {
      setLedgers([]);
      setStipends([]);
      setBenefits([]);
      setPayments([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    let settled = 0;
    const markSettled = () => {
      settled += 1;
      if (settled >= 4) setLoading(false);
    };
    const onErr = () => setLoading(false);

    const u1 = subscribeCourierDeliveryLedgers(
      (items) => {
        setLedgers(items);
        markSettled();
      },
      email,
      onErr,
    );
    const u2 = subscribeCourierDailyStipends(
      (items) => {
        setStipends(items);
        markSettled();
      },
      email,
      onErr,
    );
    const u3 = subscribeCourierAcaiBenefits(
      (items) => {
        setBenefits(items);
        markSettled();
      },
      email,
      onErr,
    );
    const u4 = subscribeCourierPayments(
      (items) => {
        setPayments(items);
        markSettled();
      },
      email,
      onErr,
    );

    return () => {
      u1();
      u2();
      u3();
      u4();
    };
  }, [courier.email]);

  const todayKey = getBrasiliaDateKey();

  const summary = useMemo(() => {
    const activeLedgers = ledgers.filter((l) => l.status === 'active');
    const activeStipends = stipends.filter((s) => s.status === 'active');
    const confirmedPayments = payments.filter((p) => p.status === 'confirmed');

    const todayLedgers = activeLedgers.filter((l) => l.dateKey === todayKey);
    const todayStipend = activeStipends.find((s) => s.dateKey === todayKey) || null;
    const todayBenefit = benefits.find((b) => b.dateKey === todayKey) || null;

    const todayDeliveriesCount = todayLedgers.length;
    const todayDeliveryPayCents = todayLedgers.reduce((acc, l) => acc + l.amountCents, 0);
    const todayStipendCents = todayStipend ? todayStipend.amountCents : 0;
    const todayTotalEarnedCents = todayDeliveryPayCents + todayStipendCents;

    const totalDeliveriesCount = activeLedgers.length;
    const totalDeliveryPayCents = activeLedgers.reduce((acc, l) => acc + l.amountCents, 0);
    const totalStipendCents = activeStipends.reduce((acc, s) => acc + s.amountCents, 0);
    const totalReceivableCents = totalDeliveryPayCents + totalStipendCents;
    const totalPaidCents = confirmedPayments.reduce((acc, p) => acc + p.amountCents, 0);
    const pendingBalanceCents = Math.max(0, totalReceivableCents - totalPaidCents);

    return {
      todayDeliveriesCount,
      todayDeliveryPayCents,
      todayStipendCents,
      todayTotalEarnedCents,
      todayBenefit,
      totalDeliveriesCount,
      totalDeliveryPayCents,
      totalStipendCents,
      totalReceivableCents,
      totalPaidCents,
      pendingBalanceCents,
      balanceStatus: resolveBalanceStatus(totalReceivableCents, totalPaidCents),
      confirmedPayments,
    };
  }, [ledgers, stipends, benefits, payments, todayKey]);

  const historyBuckets = useMemo(
    () =>
      computeCourierPeriodBuckets({
        ledgers,
        stipends,
        benefits,
        payments,
        granularity,
      }),
    [ledgers, stipends, benefits, payments, granularity],
  );

  if (loading) {
    return (
      <div className="bg-white border border-[#EFE6F2] rounded-3xl p-10 text-center text-xs text-[#6E5B7B]">
        Carregando seus ganhos e lançamentos...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Highlight Card: Today's Accumulated Earnings */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 rounded-3xl bg-[#2E0B46] text-white p-6 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#E4D5EC]">
                Ganhos Acumulados de Hoje ({formatDateKeyBR(todayKey)})
              </p>
              <p className="font-display text-3xl sm:text-4xl font-extrabold tabular-nums mt-1">
                {formatCents(summary.todayTotalEarnedCents)}
              </p>
            </div>
            <div className="w-11 h-11 rounded-2xl bg-white/10 flex items-center justify-center shrink-0">
              <TrendingUp className="w-5 h-5 text-[#FB7185]" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-3 border-t border-white/10 text-xs">
            <div>
              <span className="text-[#D8C7E3] block">Entregas de hoje</span>
              <strong className="text-base font-bold tabular-nums">
                {summary.todayDeliveriesCount} ({formatCents(summary.todayDeliveryPayCents)})
              </strong>
            </div>
            <div>
              <span className="text-[#D8C7E3] block">Ajuda de custo hoje</span>
              <strong className="text-base font-bold tabular-nums">
                {formatCents(summary.todayStipendCents)}
              </strong>
            </div>
          </div>

          <div className="pt-2 border-t border-white/10 flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5 text-[#E4D5EC]">
              <Coffee className="w-4 h-4 text-[#FB7185]" />
              <span>Açaí gratuito de hoje (30 ml):</span>
            </span>
            <span className="font-bold px-2.5 py-0.5 rounded-md bg-white/15 text-white">
              {summary.todayBenefit
                ? ACAI_STATUS_LABELS[summary.todayBenefit.status]
                : 'Aguardando 1ª entrega'}
            </span>
          </div>
        </div>

        {/* Overall Accumulated & Receivable Summary */}
        <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-3 gap-3.5">
          <div className="p-4 rounded-2xl bg-white border border-[#EFE6F2] flex flex-col justify-between">
            <span className="text-[11px] font-semibold text-[#6E5B7B] flex items-center gap-1">
              <PackageCheck className="w-3.5 h-3.5 text-[#4A0E78]" />
              <span>Entregas realizadas</span>
            </span>
            <p className="font-display text-2xl font-bold text-[#2E0B46] tabular-nums mt-1">
              {summary.totalDeliveriesCount}
            </p>
            <span className="text-[11px] text-[#8D7A9B] tabular-nums">
              Acumulado: {formatCents(summary.totalDeliveryPayCents)}
            </span>
          </div>

          <div className="p-4 rounded-2xl bg-white border border-[#EFE6F2] flex flex-col justify-between">
            <span className="text-[11px] font-semibold text-[#6E5B7B]">
              Ajuda de custo acumulada
            </span>
            <p className="font-display text-xl font-bold text-[#2E0B46] tabular-nums mt-1">
              {formatCents(summary.totalStipendCents)}
            </p>
            <span className="text-[11px] text-[#8D7A9B]">
              R$ 30,00 por dia trabalhado
            </span>
          </div>

          <div className="p-4 rounded-2xl bg-white border border-[#EFE6F2] flex flex-col justify-between">
            <span className="text-[11px] font-semibold text-[#6E5B7B] flex items-center gap-1">
              <Wallet className="w-3.5 h-3.5 text-[#4A0E78]" />
              <span>Total a receber</span>
            </span>
            <p className="font-display text-xl font-bold text-[#4A0E78] tabular-nums mt-1">
              {formatCents(summary.totalReceivableCents)}
            </p>
            <span className="text-[11px] text-[#8D7A9B]">
              Entregas + ajuda de custo
            </span>
          </div>

          <div className="p-4 rounded-2xl bg-white border border-[#EFE6F2] flex flex-col justify-between">
            <span className="text-[11px] font-semibold text-[#6E5B7B] flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#059669]" />
              <span>Valores já pagos</span>
            </span>
            <p className="font-display text-xl font-bold text-[#059669] tabular-nums mt-1">
              {formatCents(summary.totalPaidCents)}
            </p>
            <span className="text-[11px] text-[#8D7A9B] tabular-nums">
              {summary.confirmedPayments.length} pagamento(s)
            </span>
          </div>

          <div className="p-4 rounded-2xl bg-white border border-[#EFE6F2] flex flex-col justify-between col-span-2 sm:col-span-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-[#6E5B7B] flex items-center gap-1">
                <Banknote className="w-3.5 h-3.5 text-[#E11D48]" />
                <span>Saldo pendente para receber</span>
              </span>
              <span
                className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${getBalanceBadgeClasses(
                  summary.balanceStatus,
                )}`}
              >
                {BALANCE_STATUS_LABELS[summary.balanceStatus]}
              </span>
            </div>
            <p
              className={`font-display text-2xl font-extrabold tabular-nums mt-1 ${
                summary.pendingBalanceCents > 0 ? 'text-[#E11D48]' : 'text-[#059669]'
              }`}
            >
              {formatCents(summary.pendingBalanceCents)}
            </p>
            <span className="text-[11px] text-[#8D7A9B]">
              Visualização individual exclusiva de {courier.name}
            </span>
          </div>
        </div>
      </div>

      {/* Period History (Day / Week / Month) */}
      <div className="bg-white border border-[#EFE6F2] rounded-3xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold text-[#2E0B46] flex items-center gap-2">
              <CalendarDays className="w-4 h-4 text-[#E11D48]" />
              <span>Histórico de Ganhos</span>
            </h3>
            <p className="text-xs text-[#5C4B68]">
              Acompanhe seus resultados agrupados por dia, semana ou mês (fuso de Brasília).
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {(
              [
                { id: 'day', label: 'Por Dia' },
                { id: 'week', label: 'Por Semana' },
                { id: 'month', label: 'Por Mês' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setGranularity(opt.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap ${
                  granularity === opt.id
                    ? 'bg-[#4A0E78] text-white'
                    : 'bg-[#FAF6FC] text-[#4A3856] hover:bg-[#F4EBF9]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {historyBuckets.length === 0 ? (
          <p className="text-xs text-[#6E5B7B] py-6 text-center">
            Você ainda não possui entregas concluídas registradas no módulo financeiro.
          </p>
        ) : (
          <div className="overflow-x-auto border border-[#EFE6F2] rounded-2xl">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#FAF6FC] border-b border-[#EFE6F2] text-[11px] font-bold text-[#5C4B68] uppercase">
                  <th className="py-2.5 px-3.5">Período</th>
                  <th className="py-2.5 px-3 text-right">Entregas</th>
                  <th className="py-2.5 px-3 text-right">Valor Entregas</th>
                  <th className="py-2.5 px-3 text-right">Ajuda de Custo</th>
                  <th className="py-2.5 px-3 text-right">Total Ganho</th>
                  <th className="py-2.5 px-3 text-right">Já Recebido</th>
                  <th className="py-2.5 px-3.5 text-center">Açaí 30 ml</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F4EBF9]">
                {historyBuckets.map((b) => (
                  <tr key={b.bucketKey}>
                    <td className="py-3 px-3.5 font-bold text-[#2E0B46] tabular-nums">
                      {b.label}
                    </td>
                    <td className="py-3 px-3 text-right font-semibold tabular-nums">
                      {b.deliveriesCount}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-[#4A0E78]">
                      {formatCents(b.deliveryPayCents)}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums">
                      {formatCents(b.stipendCents)}
                    </td>
                    <td className="py-3 px-3 text-right font-bold text-[#2E0B46] tabular-nums">
                      {formatCents(b.totalEarnedCents)}
                    </td>
                    <td className="py-3 px-3 text-right font-semibold text-[#059669] tabular-nums">
                      {formatCents(b.paidCents)}
                    </td>
                    <td className="py-3 px-3.5 text-center">
                      {b.acaiBenefits.length === 0 ? (
                        <span className="text-[#8D7A9B]">-</span>
                      ) : b.acaiBenefits.length === 1 ? (
                        <span
                          className={`inline-block px-2 py-0.5 rounded-md border text-[10px] font-bold ${getAcaiBadgeClasses(
                            b.acaiBenefits[0].status,
                          )}`}
                        >
                          {ACAI_STATUS_LABELS[b.acaiBenefits[0].status]}
                        </span>
                      ) : (
                        <span className="font-semibold text-[#4A0E78] tabular-nums">
                          {b.acaiBenefits.length} dia(s)
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Bottom 2 Columns: Payments Received & Acai Benefits History */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Payments Received */}
        <div className="bg-white border border-[#EFE6F2] rounded-3xl p-5 space-y-3">
          <h3 className="font-display text-base font-bold text-[#2E0B46]">
            Pagamentos Recebidos ({summary.confirmedPayments.length})
          </h3>
          {summary.confirmedPayments.length === 0 ? (
            <p className="text-xs text-[#6E5B7B] py-4">
              Nenhum pagamento registrado ainda pela loja.
            </p>
          ) : (
            <div className="divide-y divide-[#F4EBF9] border border-[#EFE6F2] rounded-2xl max-h-80 overflow-y-auto">
              {summary.confirmedPayments.map((pay) => (
                <div key={pay.id} className="p-3.5 text-xs flex items-center justify-between gap-3">
                  <div>
                    <p className="font-bold text-[#2E0B46] tabular-nums">
                      {formatDateKeyBR(pay.paymentDate)} ·{' '}
                      {COURIER_PAYMENT_METHOD_LABELS[pay.paymentMethod]}
                    </p>
                    <p className="text-[11px] text-[#6E5B7B]">
                      Registrado por {pay.recordedByName}
                      {pay.notes ? ` · ${pay.notes}` : ''}
                    </p>
                  </div>
                  <span className="font-extrabold text-[#059669] tabular-nums">
                    {formatCents(pay.amountCents)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Acai Benefits History */}
        <div className="bg-white border border-[#EFE6F2] rounded-3xl p-5 space-y-3">
          <h3 className="font-display text-base font-bold text-[#2E0B46]">
            Histórico de Açaí 30 ml Gratuito ({benefits.length})
          </h3>
          {benefits.length === 0 ? (
            <p className="text-xs text-[#6E5B7B] py-4">
              Conclua sua primeira entrega do dia para liberar 1 açaí gratuito de 30 ml.
            </p>
          ) : (
            <div className="divide-y divide-[#F4EBF9] border border-[#EFE6F2] rounded-2xl max-h-80 overflow-y-auto">
              {benefits.map((ben) => (
                <div key={ben.id} className="p-3.5 text-xs flex items-center justify-between gap-3">
                  <div>
                    <p className="font-bold text-[#2E0B46] tabular-nums">
                      Dia {formatDateKeyBR(ben.dateKey)} · 1x Açaí {ben.volumeMl} ml
                    </p>
                    <p className="text-[11px] text-[#6E5B7B]">
                      {ben.releasedByName || ben.releasedByEmail
                        ? `Responsável: ${ben.releasedByName || ben.releasedByEmail}`
                        : 'Aguardando retirada na loja'}
                    </p>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-md border text-[11px] font-bold shrink-0 ${getAcaiBadgeClasses(
                      ben.status,
                    )}`}
                  >
                    {ACAI_STATUS_LABELS[ben.status]}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
