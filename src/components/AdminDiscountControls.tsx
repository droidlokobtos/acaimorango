import React, { useEffect, useMemo, useState } from 'react';
import {
  BadgePercent,
  CheckCircle2,
  Gift,
  History,
  RefreshCw,
  Search,
  Sparkles,
  Tag,
  Users,
} from 'lucide-react';
import {
  saveStoreSettings,
  syncHistoricalFirstPurchaseClaims,
} from '../services/firestoreService.ts';
import type { OrderRecord, Promotion, StoreSettings } from '../types/index.ts';
import {
  buildDiscountAnalytics,
  fromCents,
  normalizeCanonicalPhone,
  resolveFirstPurchaseRule,
} from '../utils/discountEngine.ts';
import { formatCurrency } from '../utils/format.ts';

interface AdminDiscountControlsProps {
  orders: OrderRecord[];
  settings: StoreSettings;
  promotions: Promotion[];
  onRefreshCatalog: () => Promise<void>;
  notify: (msg: string) => void;
  notifyError: (err: unknown, fallback: string) => void;
}

type HistoryFilter = 'all' | 'first_purchase' | 'coupon';

export const AdminDiscountControls: React.FC<AdminDiscountControlsProps> = ({
  orders,
  settings,
  promotions,
  onRefreshCatalog,
  notify,
  notifyError,
}) => {
  const activeRule = useMemo(
    () => resolveFirstPurchaseRule(settings, promotions),
    [settings, promotions],
  );

  const [enabled, setEnabled] = useState<boolean>(Boolean(settings.firstPurchaseDiscountEnabled));
  const [discountType, setDiscountType] = useState<'percentage' | 'fixed'>(
    settings.firstPurchaseDiscountType === 'fixed' ? 'fixed' : 'percentage',
  );
  const [discountValue, setDiscountValue] = useState<number>(
    Number(settings.firstPurchaseDiscountValue) || 0,
  );
  const [allowStack, setAllowStack] = useState<boolean>(
    Boolean(settings.firstPurchaseAllowStackWithCoupon),
  );
  const [savingRule, setSavingRule] = useState(false);
  const [syncingClaims, setSyncingClaims] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('all');

  useEffect(() => {
    const rule = resolveFirstPurchaseRule(settings, promotions);
    if (settings.firstPurchaseDiscountEnabled || Number(settings.firstPurchaseDiscountValue) > 0) {
      setEnabled(Boolean(settings.firstPurchaseDiscountEnabled));
      setDiscountType(settings.firstPurchaseDiscountType === 'fixed' ? 'fixed' : 'percentage');
      setDiscountValue(Number(settings.firstPurchaseDiscountValue) || 0);
    } else if (rule && rule.source === 'promotion') {
      setEnabled(true);
      setDiscountType(rule.discountType === 'fixed' ? 'fixed' : 'percentage');
      setDiscountValue(rule.discountValue);
    } else {
      setEnabled(false);
      setDiscountType(settings.firstPurchaseDiscountType === 'fixed' ? 'fixed' : 'percentage');
      setDiscountValue(Number(settings.firstPurchaseDiscountValue) || 0);
    }
    setAllowStack(Boolean(settings.firstPurchaseAllowStackWithCoupon));
  }, [settings, promotions]);

  const analytics = useMemo(() => buildDiscountAnalytics(orders), [orders]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const qDigits = normalizeCanonicalPhone(searchQuery) || searchQuery.replace(/\D/g, '');

    return analytics.historyRows.filter((row) => {
      if (historyFilter === 'first_purchase' && row.firstPurchaseDiscountCents <= 0) {
        return false;
      }
      if (historyFilter === 'coupon' && row.couponDiscountCents <= 0) {
        return false;
      }
      if (!q) return true;
      const matchName = row.customerName.toLowerCase().includes(q);
      const matchCode = row.orderCode.toLowerCase().includes(q);
      const matchLabel = row.discountTypeLabel.toLowerCase().includes(q);
      const matchPhoneRaw = row.customerPhone.toLowerCase().includes(q);
      const matchPhoneDigits = Boolean(qDigits && row.normalizedPhone.includes(qDigits));
      return matchName || matchCode || matchLabel || matchPhoneRaw || matchPhoneDigits;
    });
  }, [analytics.historyRows, historyFilter, searchQuery]);

  const handleSaveFirstPurchaseRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingRule(true);
    try {
      await saveStoreSettings({
        ...settings,
        firstPurchaseDiscountEnabled: enabled,
        firstPurchaseDiscountType: discountType,
        firstPurchaseDiscountValue: Math.max(0, Number(discountValue) || 0),
        firstPurchaseAllowStackWithCoupon: allowStack,
      });
      await onRefreshCatalog();
      notify('Regra de desconto de primeira compra atualizada!');
    } catch (err) {
      notifyError(err, 'Erro ao salvar regra de primeira compra');
    } finally {
      setSavingRule(false);
    }
  };

  const handleSyncHistoricalClaims = async () => {
    setSyncingClaims(true);
    try {
      const res = await syncHistoricalFirstPurchaseClaims(orders);
      notify(
        res.syncedCount > 0
          ? `${res.syncedCount} telefone(s) histórico(s) bloqueado(s) contra reutilização de 1ª compra.`
          : 'Todos os telefones com pedidos válidos já estão protegidos.',
      );
    } catch (err) {
      notifyError(err, 'Erro ao sincronizar telefones históricos');
    } finally {
      setSyncingClaims(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* KPI CARDS */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 rounded-2xl bg-white border border-[#EFE6F2] space-y-1">
          <div className="flex items-center justify-between text-xs font-semibold text-[#5C4B68]">
            <span>Clientes de 1ª Compra</span>
            <Sparkles className="w-4 h-4 text-[#059669]" />
          </div>
          <p className="font-display text-2xl font-bold text-[#2E0B46] tabular-nums">
            {analytics.firstPurchaseCustomersCount}
          </p>
          <p className="text-[11px] text-[#7A6589]">Telefones com 1 pedido válido</p>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-[#EFE6F2] space-y-1">
          <div className="flex items-center justify-between text-xs font-semibold text-[#5C4B68]">
            <span>Clientes Recorrentes</span>
            <Users className="w-4 h-4 text-[#4A0E78]" />
          </div>
          <p className="font-display text-2xl font-bold text-[#2E0B46] tabular-nums">
            {analytics.recurrentCustomersCount}
          </p>
          <p className="text-[11px] text-[#7A6589]">Telefones com 2+ pedidos válidos</p>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-[#EFE6F2] space-y-1">
          <div className="flex items-center justify-between text-xs font-semibold text-[#5C4B68]">
            <span>Descontos Concedidos</span>
            <Tag className="w-4 h-4 text-[#E11D48]" />
          </div>
          <p className="font-display text-2xl font-bold text-[#2E0B46] tabular-nums">
            {analytics.totalDiscountsGrantedCount}
          </p>
          <p className="text-[11px] text-[#7A6589]">Pedidos válidos com abatimento</p>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-[#EFE6F2] space-y-1">
          <div className="flex items-center justify-between text-xs font-semibold text-[#5C4B68]">
            <span>Total em Descontos</span>
            <BadgePercent className="w-4 h-4 text-[#E11D48]" />
          </div>
          <p className="font-display text-2xl font-bold text-[#059669] tabular-nums">
            {formatCurrency(fromCents(analytics.totalDiscountValueCents))}
          </p>
          <p className="text-[11px] text-[#7A6589] tabular-nums">
            1ª compra: {formatCurrency(fromCents(analytics.totalFirstPurchaseDiscountCents))} · Cupons:{' '}
            {formatCurrency(fromCents(analytics.totalCouponDiscountCents))}
          </p>
        </div>
      </div>

      {/* FIRST PURCHASE RULE CONFIGURATION */}
      <form
        onSubmit={handleSaveFirstPurchaseRule}
        className="p-5 rounded-2xl bg-white border border-[#EFE6F2] space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-bold text-[#2E0B46] flex items-center gap-2">
              <Gift className="w-4 h-4 text-[#E11D48]" />
              <span>Desconto Automático de Primeira Compra</span>
            </h3>
            <p className="text-xs text-[#5C4B68] mt-0.5">
              Aplicado automaticamente apenas uma vez por telefone (validado no banco em compras não canceladas).
              {activeRule?.source === 'promotion' && !settings.firstPurchaseDiscountEnabled && (
                <span className="ml-1 font-semibold text-[#4A0E78]">
                  Usando regra da promoção “{activeRule.label}”.
                </span>
              )}
            </p>
          </div>

          <button
            type="button"
            onClick={handleSyncHistoricalClaims}
            disabled={syncingClaims}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E4D5EC] bg-[#FAF6FC] hover:bg-[#F4EBF9] text-xs font-bold text-[#4A0E78] self-start sm:self-auto disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingClaims ? 'animate-spin' : ''}`} />
            <span>
              {syncingClaims ? 'Sincronizando...' : 'Sincronizar Telefones Históricos'}
            </span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <label className="flex items-center gap-2.5 p-3 rounded-xl bg-[#FAF6FC] border border-[#E4D5EC] cursor-pointer text-xs font-bold text-[#2E0B46]">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="accent-[#4A0E78] w-4 h-4"
            />
            <span>Ativar 1ª Compra automática</span>
          </label>

          <div>
            <label className="block text-xs font-semibold text-[#5C4B68] mb-1">
              Tipo do desconto
            </label>
            <select
              value={discountType}
              onChange={(e) =>
                setDiscountType(e.target.value === 'fixed' ? 'fixed' : 'percentage')
              }
              className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] bg-white text-sm text-[#2E0B46]"
            >
              <option value="percentage">Percentual (%)</option>
              <option value="fixed">Valor fixo (R$)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#5C4B68] mb-1">
              {discountType === 'percentage' ? 'Percentual (%)' : 'Valor em Reais (R$)'}
            </label>
            <input
              type="number"
              min={0}
              max={discountType === 'percentage' ? 100 : 1000}
              step={discountType === 'percentage' ? '1' : '0.50'}
              value={discountValue}
              onChange={(e) => setDiscountValue(Math.max(0, Number(e.target.value) || 0))}
              className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm tabular-nums text-[#2E0B46]"
            />
          </div>

          <button
            type="submit"
            disabled={savingRule}
            className="h-10 px-4 rounded-xl bg-[#4A0E78] hover:bg-[#5B1491] text-white text-xs font-bold transition-colors disabled:opacity-50"
          >
            {savingRule ? 'Salvando...' : 'Salvar Regra de 1ª Compra'}
          </button>
        </div>

        <label className="flex items-center gap-2 text-xs font-medium text-[#5C4B68] cursor-pointer">
          <input
            type="checkbox"
            checked={allowStack}
            onChange={(e) => setAllowStack(e.target.checked)}
            className="accent-[#4A0E78]"
          />
          <span>Permitir acumular o desconto de 1ª compra com cupom promocional</span>
        </label>
      </form>

      {/* DISCOUNT USAGE HISTORY */}
      <div className="p-5 rounded-2xl bg-white border border-[#EFE6F2] space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-[#4A0E78]" />
            <h3 className="font-display text-base font-bold text-[#2E0B46]">
              Histórico de Utilização de Descontos ({filteredRows.length})
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#7A6589] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar cliente, telefone ou #pedido..."
                className="h-9 pl-8 pr-3 rounded-xl border border-[#E4D5EC] text-xs text-[#2E0B46] w-60 focus:outline-none focus:ring-2 focus:ring-[#4A0E78]/20"
              />
            </div>

            <div className="flex rounded-xl border border-[#E4D5EC] overflow-hidden text-xs font-bold">
              {(
                [
                  { id: 'all', label: 'Todos' },
                  { id: 'first_purchase', label: '1ª Compra' },
                  { id: 'coupon', label: 'Cupons' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setHistoryFilter(tab.id)}
                  className={`px-3 py-1.5 transition-colors ${
                    historyFilter === tab.id
                      ? 'bg-[#4A0E78] text-white'
                      : 'bg-white text-[#5C4B68] hover:bg-[#FAF6FC]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {filteredRows.length === 0 ? (
          <div className="p-6 rounded-xl bg-[#FAF6FC] border border-[#EFE6F2] text-center text-xs text-[#6E5B7B]">
            Nenhum desconto encontrado para os filtros atuais.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#EFE6F2] text-[#6E5B7B]">
                  <th className="py-2.5 pr-3 font-semibold">Pedido</th>
                  <th className="py-2.5 px-3 font-semibold">Cliente & Telefone</th>
                  <th className="py-2.5 px-3 font-semibold">Perfil</th>
                  <th className="py-2.5 px-3 font-semibold">Tipo de Desconto</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Subtotal</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Desconto</th>
                  <th className="py-2.5 pl-3 font-semibold text-right">Total Final</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F4EBF9]">
                {filteredRows.map((row) => (
                  <tr key={row.orderId} className="hover:bg-[#FAF6FC]/70">
                    <td className="py-2.5 pr-3 font-mono font-bold text-[#2E0B46] whitespace-nowrap">
                      #{row.orderCode}
                    </td>
                    <td className="py-2.5 px-3">
                      <p className="font-semibold text-[#2E0B46]">{row.customerName}</p>
                      <p className="text-[11px] text-[#5C4B68] tabular-nums">
                        {row.customerPhone}
                      </p>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold ${
                          row.customerType === 'first_purchase'
                            ? 'bg-[#ECFDF5] text-[#065F46]'
                            : 'bg-[#F4EBF9] text-[#4A0E78]'
                        }`}
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        {row.customerType === 'first_purchase' ? '1ª Compra' : 'Recorrente'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-[#4A0E78] font-medium">
                      {row.discountTypeLabel}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-[#5C4B68]">
                      {formatCurrency(fromCents(row.subtotalCents))}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-bold text-[#059669]">
                      - {formatCurrency(fromCents(row.discountCents))}
                    </td>
                    <td className="py-2.5 pl-3 text-right tabular-nums font-bold text-[#2E0B46]">
                      {formatCurrency(fromCents(row.totalCents))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
