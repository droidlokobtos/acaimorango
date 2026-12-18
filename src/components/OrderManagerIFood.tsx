import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  Bike,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  MapPin,
  MessageCircle,
  Package,
  Printer,
  RotateCcw,
  Search,
  Send,
  Store,
  Trash2,
  Truck,
  X,
  XCircle,
} from 'lucide-react';
import {
  assignCourierToOrder,
  deleteCancelledOrders,
  deleteOrder,
  findBestAvailableCourier,
  markOrderCourierNotified,
  saveStoreSettings,
  subscribeCouriersForAdmin,
  subscribeOrdersForAdmin,
  updateOrderStatus,
} from '../services/firestoreService.ts';
import type { Courier, OrderRecord, OrderStatus, StoreSettings } from '../types/index.ts';
import {
  buildCourierWhatsAppHref,
  buildCourierWhatsAppMessage,
  formatCurrency,
  normalizePhoneForWhatsApp,
  PAYMENT_LABELS,
} from '../utils/format.ts';

interface OrderManagerIFoodProps {
  settings: StoreSettings;
  onRefreshCatalog: () => Promise<void>;
  onOrdersCountChange?: (orders: OrderRecord[]) => void;
  onCourierDispatched?: (alert: { order: OrderRecord; courier: Courier; waHref: string }) => void;
}

const STAGE_META: Record<
  OrderStatus,
  { label: string; short: string; colorClass: string; bgClass: string }
> = {
  pending: {
    label: 'Novo pedido',
    short: 'Novos',
    colorClass: 'text-[#B91C1C]',
    bgClass: 'bg-[#FEF2F2] border-[#FECACA]',
  },
  preparing: {
    label: 'Em preparo',
    short: 'Em preparo',
    colorClass: 'text-[#B45309]',
    bgClass: 'bg-[#FFFBEB] border-[#FDE68A]',
  },
  delivering: {
    label: 'Saiu para entrega',
    short: 'Em entrega',
    colorClass: 'text-[#4A0E78]',
    bgClass: 'bg-[#FAF6FC] border-[#E4D5EC]',
  },
  completed: {
    label: 'Concluído',
    short: 'Concluídos',
    colorClass: 'text-[#047857]',
    bgClass: 'bg-[#ECFDF5] border-[#A7F3D0]',
  },
  cancelled: {
    label: 'Cancelado',
    short: 'Cancelados',
    colorClass: 'text-[#6B7280]',
    bgClass: 'bg-[#F3F4F6] border-[#E5E7EB]',
  },
};

function getTimestampSeconds(ts: unknown): number {
  if (!ts) return Math.floor(Date.now() / 1000);
  if (typeof ts === 'object' && ts !== null && 'seconds' in ts) {
    return Number((ts as { seconds: number }).seconds);
  }
  return Math.floor(Date.now() / 1000);
}

function formatElapsedTime(ts: unknown, nowMs: number): string {
  const sec = getTimestampSeconds(ts);
  const diffMin = Math.max(0, Math.floor((nowMs / 1000 - sec) / 60));
  if (diffMin < 1) return 'agora';
  if (diffMin < 60) return `há ${diffMin} min`;
  const hours = Math.floor(diffMin / 60);
  const rem = diffMin % 60;
  return `há ${hours}h ${rem}m`;
}

function formatDateTime(ts: unknown): string {
  const sec = getTimestampSeconds(ts);
  return new Date(sec * 1000).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function playNewOrderChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [587.33, 880]; // D5 -> A5 chime
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);
      gain.gain.setValueAtTime(0.08, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.36);
    });
  } catch {
    // Audio playback blocked before user gesture
  }
}

export const OrderManagerIFood: React.FC<OrderManagerIFoodProps> = ({
  settings,
  onRefreshCatalog,
  onOrdersCountChange,
  onCourierDispatched,
}) => {
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [couriers, setCouriers] = useState<Courier[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [stageFilter, setStageFilter] = useState<'active' | OrderStatus>('active');
  const [searchTerm, setSearchTerm] = useState('');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [assigningCourierId, setAssigningCourierId] = useState(false);
  const [copiedCourierMsg, setCopiedCourierMsg] = useState(false);
  const [dispatchedAlert, setDispatchedAlert] = useState<{
    order: OrderRecord;
    courier: Courier;
    waHref: string;
    popupBlocked: boolean;
  } | null>(null);
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported',
  );

  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelReason, setCancelReason] = useState('Produto indisponível no momento');
  const [clearValuesOnCancel, setClearValuesOnCancel] = useState(
    Boolean(settings.clearCancelledOrderValues),
  );
  const [deleteRecordOnCancel, setDeleteRecordOnCancel] = useState(false);
  const [confirmClearAllCancelled, setConfirmClearAllCancelled] = useState(false);

  useEffect(() => {
    setClearValuesOnCancel(Boolean(settings.clearCancelledOrderValues));
  }, [settings.clearCancelledOrderValues]);

  const prevPendingIdsRef = useRef<Set<string>>(new Set());
  const firstLoadRef = useRef(true);
  const assigningOrderIdsRef = useRef<Set<string>>(new Set());
  const autoOpenedOrderIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const unsubCouriers = subscribeCouriersForAdmin((liveCouriers) => {
      setCouriers(liveCouriers);
    });
    return unsubCouriers;
  }, []);

  useEffect(() => {
    const unsub = subscribeOrdersForAdmin((liveOrders) => {
      setOrders(liveOrders);
      onOrdersCountChange?.(liveOrders);

      const pendingIds = new Set(
        liveOrders.filter((o) => o.status === 'pending').map((o) => o.id),
      );
      if (!firstLoadRef.current) {
        for (const pid of pendingIds) {
          if (!prevPendingIdsRef.current.has(pid)) {
            if (soundEnabled) playNewOrderChime();
            const newOrd = liveOrders.find((o) => o.id === pid);
            if (
              newOrd &&
              typeof window !== 'undefined' &&
              'Notification' in window &&
              Notification.permission === 'granted'
            ) {
              try {
                new Notification(`Novo Pedido #${newOrd.orderCode} — ${settings.storeName}`, {
                  body: `${newOrd.customerName} · ${
                    newOrd.deliveryType === 'pickup'
                      ? 'Retirada na loja'
                      : `${newOrd.street}, ${newOrd.number} (${newOrd.neighborhood})`
                  } · ${formatCurrency(newOrd.total)}`,
                });
              } catch {
                // Notification blocked
              }
            }
            break;
          }
        }
      }
      firstLoadRef.current = false;
      prevPendingIdsRef.current = pendingIds;

      setSelectedOrderId((prev) => {
        if (prev && liveOrders.some((o) => o.id === prev)) return prev;
        return liveOrders[0]?.id ?? null;
      });
    });
    return unsub;
  }, [soundEnabled, settings.storeName]);

  // Automatic courier identification and WhatsApp dispatch preparation when delivery order arrives
  useEffect(() => {
    if (!settings.autoAssignCourier || couriers.length === 0 || orders.length === 0) return;

    const unassignedPending = orders.filter(
      (o) =>
        o.deliveryType === 'delivery' &&
        o.status === 'pending' &&
        !o.courierId &&
        !assigningOrderIdsRef.current.has(o.id),
    );

    if (unassignedPending.length === 0) return;

    for (const order of unassignedPending) {
      const bestCourier = findBestAvailableCourier(order, couriers, orders);
      if (!bestCourier) continue;

      assigningOrderIdsRef.current.add(order.id);
      const waHref = buildCourierWhatsAppHref(
        order,
        bestCourier.whatsappNumber,
        settings.storeName,
        bestCourier.name,
      );

      let popupBlocked = false;
      let markNotifiedNow = false;
      if (
        settings.autoOpenCourierWhatsApp &&
        waHref &&
        !autoOpenedOrderIdsRef.current.has(order.id)
      ) {
        autoOpenedOrderIdsRef.current.add(order.id);
        const opened = window.open(waHref, '_blank', 'noopener,noreferrer');
        if (opened) {
          markNotifiedNow = true;
        } else {
          popupBlocked = true;
        }
      }

      void assignCourierToOrder(order.id, bestCourier, markNotifiedNow)
        .then(() => {
          if (soundEnabled) playNewOrderChime();
          const alertPayload = { order, courier: bestCourier, waHref, popupBlocked };
          setDispatchedAlert(alertPayload);
          onCourierDispatched?.({ order, courier: bestCourier, waHref });

          if (
            typeof window !== 'undefined' &&
            'Notification' in window &&
            Notification.permission === 'granted'
          ) {
            try {
              new Notification(
                `Entregador ${bestCourier.name} definido (#${order.orderCode})`,
                {
                  body: `${order.street}, ${order.number} - ${order.neighborhood}. Clique no Gestor para abrir WhatsApp do entregador.`,
                },
              );
            } catch {
              // Notification skipped
            }
          }
        })
        .catch(() => {
          assigningOrderIdsRef.current.delete(order.id);
        });
    }
  }, [
    orders,
    couriers,
    settings.autoAssignCourier,
    settings.autoOpenCourierWhatsApp,
    settings.storeName,
    soundEnabled,
  ]);

  const counts = useMemo(() => {
    const c = { pending: 0, preparing: 0, delivering: 0, completed: 0, cancelled: 0 };
    for (const o of orders) {
      if (o.status in c) c[o.status] += 1;
    }
    return c;
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return orders.filter((o) => {
      const matchesStage =
        stageFilter === 'active'
          ? o.status === 'pending' || o.status === 'preparing' || o.status === 'delivering'
          : o.status === stageFilter;
      const matchesSearch =
        !term ||
        o.customerName.toLowerCase().includes(term) ||
        o.customerPhone.toLowerCase().includes(term) ||
        (o.orderCode || o.id).toLowerCase().includes(term) ||
        o.neighborhood.toLowerCase().includes(term);
      return matchesStage && matchesSearch;
    });
  }, [orders, stageFilter, searchTerm]);

  const selectedOrder =
    orders.find((o) => o.id === selectedOrderId) || filteredOrders[0] || null;

  const handleStatusChange = async (
    order: OrderRecord,
    nextStatus: OrderStatus,
    reason = '',
    clearValues = false,
    removeRecord = false,
  ) => {
    setUpdatingStatus(true);
    try {
      await updateOrderStatus(order.id, nextStatus, reason, clearValues);
      if (nextStatus === 'cancelled' && removeRecord) {
        await deleteOrder(order.id);
      }
      if (nextStatus === 'cancelled') {
        await onRefreshCatalog();
      }
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleDeleteCancelledOrder = async (orderId: string) => {
    setUpdatingStatus(true);
    try {
      await deleteOrder(orderId);
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleDeleteAllCancelled = async () => {
    const cancelledIds = orders.filter((o) => o.status === 'cancelled').map((o) => o.id);
    if (cancelledIds.length === 0) return;
    setUpdatingStatus(true);
    try {
      await deleteCancelledOrders(cancelledIds);
      setConfirmClearAllCancelled(false);
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleToggleStoreOpen = async () => {
    await saveStoreSettings({ ...settings, isOpen: !settings.isOpen });
    await onRefreshCatalog();
  };

  const handleToggleAutoClearCancelled = async () => {
    await saveStoreSettings({
      ...settings,
      clearCancelledOrderValues: !settings.clearCancelledOrderValues,
    });
    await onRefreshCatalog();
  };

  const handleToggleAutoOpenCourierWhatsApp = async () => {
    await saveStoreSettings({
      ...settings,
      autoOpenCourierWhatsApp: !settings.autoOpenCourierWhatsApp,
    });
    await onRefreshCatalog();
  };

  const handleRequestBrowserNotifications = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const res = await Notification.requestPermission();
      setNotifPermission(res);
      if (res === 'granted') playNewOrderChime();
    } catch {
      // Ignored
    }
  };

  const handleManualCourierChange = async (order: OrderRecord, courierId: string) => {
    setAssigningCourierId(true);
    try {
      const found = couriers.find((c) => c.id === courierId) || null;
      await assignCourierToOrder(order.id, found, false);
    } finally {
      setAssigningCourierId(false);
    }
  };

  const handleCopyCourierMessage = async (order: OrderRecord, courierName?: string) => {
    try {
      const msg = buildCourierWhatsAppMessage(order, settings.storeName, courierName);
      await navigator.clipboard.writeText(msg);
      setCopiedCourierMsg(true);
      window.setTimeout(() => setCopiedCourierMsg(false), 2500);
    } catch {
      // Clipboard blocked
    }
  };

  const buildCustomerWhatsAppHref = (order: OrderRecord): string => {
    const phone = normalizePhoneForWhatsApp(order.customerPhone);
    if (!phone) return '';
    const statusText: Record<OrderStatus, string> = {
      pending: `Olá ${order.customerName}! Recebemos seu pedido #${order.orderCode} no ${settings.storeName}.`,
      preparing: `Olá ${order.customerName}! Seu pedido #${order.orderCode} no ${settings.storeName} foi confirmado e já está em preparo! 🥤💜`,
      delivering:
        order.deliveryType === 'pickup'
          ? `Olá ${order.customerName}! Seu pedido #${order.orderCode} está pronto para retirada no ${settings.storeName}! 🍓`
          : `Olá ${order.customerName}! Seu pedido #${order.orderCode} do ${settings.storeName} acabou de sair para entrega! 🛵💜`,
      completed: `Obrigado pelo pedido #${order.orderCode}, ${order.customerName}! Esperamos que aproveite seu açaí! 💜`,
      cancelled: `Olá ${order.customerName}, sobre o pedido #${order.orderCode} no ${settings.storeName}: ${order.cancelReason || 'Cancelado'}.`,
    };
    return `https://wa.me/${phone}?text=${encodeURIComponent(statusText[order.status])}`;
  };

  const stepIndex = (status: OrderStatus): number => {
    if (status === 'pending') return 0;
    if (status === 'preparing') return 1;
    if (status === 'delivering') return 2;
    if (status === 'completed') return 3;
    return -1;
  };

  return (
    <div className="space-y-4">
      {/* iFood-Style Top Command Bar */}
      <div className="bg-white border border-[#EFE6F2] rounded-2xl p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleToggleStoreOpen}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors ${
              settings.isOpen
                ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
                : 'bg-[#FFF1F2] border-[#FECDD3] text-[#BE123C]'
            }`}
          >
            <Store className="w-4 h-4" />
            <span>{settings.isOpen ? 'Loja Aberta (Recebendo)' : 'Loja Pausada'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSoundEnabled((s) => !s);
              if (!soundEnabled) playNewOrderChime();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E4D5EC] bg-[#FAF6FC] text-xs font-semibold text-[#4A0E78]"
          >
            {soundEnabled ? <Bell className="w-4 h-4" /> : <BellOff className="w-4 h-4" />}
            <span>{soundEnabled ? 'Alerta sonoro ativo' : 'Alerta mudo'}</span>
          </button>

          <button
            type="button"
            onClick={handleToggleAutoClearCancelled}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition-colors ${
              settings.clearCancelledOrderValues
                ? 'bg-[#FFF1F2] border-[#FECDD3] text-[#BE123C]'
                : 'bg-[#FAF6FC] border-[#E4D5EC] text-[#5C4B68]'
            }`}
            title="Quando ativo, pedidos cancelados pela loja têm seus valores zerados automaticamente"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>
              {settings.clearCancelledOrderValues
                ? 'Zerar valores ao cancelar: Ativo'
                : 'Zerar valores ao cancelar: Desativado'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleToggleAutoOpenCourierWhatsApp}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition-colors ${
              settings.autoOpenCourierWhatsApp
                ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
                : 'bg-[#FAF6FC] border-[#E4D5EC] text-[#5C4B68]'
            }`}
            title="Quando ativo, tenta abrir automaticamente o WhatsApp do entregador assim que o pedido cair"
          >
            <Bike className="w-3.5 h-3.5" />
            <span>
              {settings.autoOpenCourierWhatsApp
                ? 'WhatsApp auto p/ Entregador: Ativo'
                : 'WhatsApp auto p/ Entregador: Manual'}
            </span>
          </button>

          {notifPermission !== 'unsupported' && notifPermission !== 'granted' && (
            <button
              type="button"
              onClick={() => void handleRequestBrowserNotifications()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] text-xs font-semibold text-[#B45309]"
            >
              <Bell className="w-3.5 h-3.5" />
              <span>Ativar notificações push</span>
            </button>
          )}
        </div>

        <div className="relative flex-1 lg:max-w-xs">
          <Search className="w-4 h-4 text-[#8D7A9B] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar #pedido, cliente ou bairro..."
            className="w-full h-10 pl-9 pr-3 rounded-xl border border-[#E4D5EC] text-xs sm:text-sm focus:outline-none focus:border-[#4A0E78]"
          />
        </div>
      </div>

      {/* Automatic Courier Dispatch Alert */}
      {dispatchedAlert && (
        <div className="bg-[#ECFDF5] border border-[#6EE7B7] rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 shadow-sm">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#059669] text-white flex items-center justify-center shrink-0">
              <Bike className="w-5 h-5" />
            </div>
            <div className="space-y-0.5">
              <p className="text-sm font-bold text-[#065F46]">
                Entregador definido automaticamente: {dispatchedAlert.courier.name} (#
                {dispatchedAlert.order.orderCode})
              </p>
              <p className="text-xs text-[#047857]">
                {dispatchedAlert.order.street}, {dispatchedAlert.order.number} —{' '}
                {dispatchedAlert.order.neighborhood} ({dispatchedAlert.order.city}/RS) ·{' '}
                {formatCurrency(dispatchedAlert.order.total)}
                {dispatchedAlert.popupBlocked &&
                  ' · O navegador bloqueou a abertura automática do pop-up; clique no botão ao lado para enviar.'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {dispatchedAlert.waHref && (
              <a
                href={dispatchedAlert.waHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => void markOrderCourierNotified(dispatchedAlert.order.id)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Enviar WhatsApp ao Entregador</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
            <button
              type="button"
              onClick={() =>
                void handleCopyCourierMessage(dispatchedAlert.order, dispatchedAlert.courier.name)
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-[#A7F3D0] text-xs font-bold text-[#065F46]"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>{copiedCourierMsg ? 'Copiado!' : 'Copiar'}</span>
            </button>
            <button
              type="button"
              onClick={() => setDispatchedAlert(null)}
              aria-label="Fechar aviso"
              className="p-2 rounded-lg text-[#065F46] hover:bg-[#D1FAE5]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Stage Filter Pills */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => {
            setConfirmClearAllCancelled(false);
            setStageFilter('active');
          }}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
            stageFilter === 'active'
              ? 'bg-[#4A0E78] text-white'
              : 'bg-white border border-[#EFE6F2] text-[#4A3856]'
          }`}
        >
          Em andamento ({counts.pending + counts.preparing + counts.delivering})
        </button>
        {(Object.keys(STAGE_META) as OrderStatus[]).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => {
              setConfirmClearAllCancelled(false);
              setStageFilter(st);
            }}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
              stageFilter === st
                ? 'bg-[#E11D48] text-white'
                : 'bg-white border border-[#EFE6F2] text-[#4A3856]'
            }`}
          >
            {STAGE_META[st].short} ({counts[st]})
          </button>
        ))}
      </div>

      {counts.cancelled > 0 && stageFilter === 'cancelled' && (
        <div className="bg-[#FFF1F2] border border-[#FECDD3] rounded-2xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-[#881337]">
            Pedidos cancelados não entram na contagem nem no faturamento da loja. Se forem pedidos de teste, você pode excluir os registros definitivamente.
          </p>
          {confirmClearAllCancelled ? (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={updatingStatus}
                onClick={() => setConfirmClearAllCancelled(false)}
                className="px-3 py-1.5 rounded-lg bg-white border border-[#E4D5EC] text-xs font-semibold text-[#2E0B46]"
              >
                Voltar
              </button>
              <button
                type="button"
                disabled={updatingStatus}
                onClick={() => void handleDeleteAllCancelled()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#B91C1C] text-white text-xs font-bold disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Confirmar exclusão ({counts.cancelled})</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={updatingStatus}
              onClick={() => setConfirmClearAllCancelled(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-[#FECACA] text-[#B91C1C] text-xs font-bold hover:bg-[#FEF2F2] shrink-0 self-start sm:self-auto"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Excluir todos os cancelados ({counts.cancelled})</span>
            </button>
          )}
        </div>
      )}

      {/* Master-Detail Split Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT PANE: ORDER QUEUE */}
        <div className="lg:col-span-5 bg-white border border-[#EFE6F2] rounded-2xl overflow-hidden">
          <div className="px-4 py-3 border-b border-[#EFE6F2] bg-[#FAF6FC] flex items-center justify-between">
            <span className="text-xs font-bold text-[#2E0B46]">
              Fila de Pedidos ({filteredOrders.length})
            </span>
            {counts.pending > 0 && (
              <span className="text-xs font-bold text-[#B91C1C]">
                {counts.pending} aguardando aceite
              </span>
            )}
          </div>

          {filteredOrders.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <Package className="w-8 h-8 text-[#9E8CAB] mx-auto" />
              <p className="text-sm font-semibold text-[#2E0B46]">
                Nenhum pedido nesta fila
              </p>
              <p className="text-xs text-[#6E5B7B]">
                Novos pedidos realizados pelos clientes aparecerão aqui automaticamente em tempo real.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#F4EBF9] max-h-[640px] overflow-y-auto">
              {filteredOrders.map((order) => {
                const isSelected = selectedOrder?.id === order.id;
                const meta = STAGE_META[order.status];
                return (
                  <button
                    key={order.id}
                    type="button"
                    onClick={() => setSelectedOrderId(order.id)}
                    className={`w-full p-4 text-left transition-colors flex flex-col gap-2 ${
                      isSelected
                        ? 'bg-[#FAF6FC] ring-1 ring-inset ring-[#4A0E78]'
                        : order.status === 'pending'
                          ? 'bg-[#FFF5F5] hover:bg-[#FEE2E2]/40'
                          : 'bg-white hover:bg-[#FAF6FC]/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-xs font-bold text-[#2E0B46]">
                          #{order.orderCode || order.id.slice(-4).toUpperCase()}
                        </span>
                        <span
                          className={`text-[11px] font-bold px-2 py-0.5 rounded-md border ${meta.bgClass} ${meta.colorClass}`}
                        >
                          {meta.label}
                        </span>
                        {order.customerType === 'first_purchase' && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#ECFDF5] text-[#065F46] border border-[#A7F3D0]">
                            1ª Compra
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] font-medium text-[#6E5B7B] flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {formatElapsedTime(order.createdAt, nowMs)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <p className="font-display text-sm font-bold text-[#2E0B46] truncate">
                        {order.customerName}
                      </p>
                      <span className="text-sm font-bold text-[#2E0B46] tabular-nums shrink-0">
                        {formatCurrency(order.total)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-xs text-[#5C4B68]">
                      <span className="truncate">
                        {order.deliveryType === 'pickup'
                          ? 'Retirada no balcão'
                          : `${order.neighborhood} · ${order.city}/RS`}
                      </span>
                      <span className="shrink-0 font-medium">
                        {order.items.reduce((s, i) => s + i.quantity, 0)} item(ns) ·{' '}
                        {PAYMENT_LABELS[order.paymentMethod]}
                      </span>
                    </div>

                    {order.deliveryType === 'delivery' && order.status !== 'cancelled' && (
                      <div className="flex items-center justify-between text-[11px] pt-0.5">
                        <span
                          className={`inline-flex items-center gap-1 font-semibold ${
                            order.courierName ? 'text-[#4A0E78]' : 'text-[#9E8CAB]'
                          }`}
                        >
                          <Bike className="w-3 h-3" />
                          <span>
                            {order.courierName
                              ? `Entregador: ${order.courierName}`
                              : 'Sem entregador definido'}
                          </span>
                        </span>
                        {order.courierName && (
                          <span
                            className={`font-bold ${
                              order.courierNotifiedAt ? 'text-[#059669]' : 'text-[#B45309]'
                            }`}
                          >
                            {order.courierNotifiedAt ? 'WhatsApp enviado' : 'Enviar WhatsApp'}
                          </span>
                        )}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* RIGHT PANE: SELECTED ORDER TICKET */}
        <div className="lg:col-span-7">
          {!selectedOrder ? (
            <div className="bg-white border border-[#EFE6F2] rounded-2xl p-12 text-center text-sm text-[#6E5B7B]">
              Selecione um pedido na fila ao lado para visualizar os detalhes, imprimir comanda e gerenciar o preparo.
            </div>
          ) : (
            <div className="bg-white border border-[#EFE6F2] rounded-2xl overflow-hidden flex flex-col">
              {/* Ticket Header */}
              <div className="p-5 border-b border-[#EFE6F2] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2.5">
                    <h3 className="font-display text-xl font-bold text-[#2E0B46]">
                      Pedido #{selectedOrder.orderCode || selectedOrder.id.slice(-4).toUpperCase()}
                    </h3>
                    <span
                      className={`text-xs font-bold px-2.5 py-0.5 rounded-md border ${
                        STAGE_META[selectedOrder.status].bgClass
                      } ${STAGE_META[selectedOrder.status].colorClass}`}
                    >
                      {STAGE_META[selectedOrder.status].label}
                    </span>
                  </div>
                  <p className="text-xs text-[#6E5B7B] mt-1">
                    Recebido em {formatDateTime(selectedOrder.createdAt)} ·{' '}
                    {formatElapsedTime(selectedOrder.createdAt, nowMs)}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E4D5EC] bg-[#FAF6FC] text-xs font-bold text-[#4A0E78] hover:bg-[#F4EBF9]"
                  >
                    <Printer className="w-4 h-4" />
                    <span>Imprimir Comanda</span>
                  </button>

                  {buildCustomerWhatsAppHref(selectedOrder) && (
                    <a
                      href={buildCustomerWhatsAppHref(selectedOrder)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold"
                    >
                      <MessageCircle className="w-4 h-4" />
                      <span>Avisar Cliente</span>
                    </a>
                  )}
                </div>
              </div>

              {/* 4-Step iFood Progress Stepper */}
              {selectedOrder.status !== 'cancelled' && (
                <div className="px-5 py-3.5 bg-[#FAF6FC] border-b border-[#EFE6F2] grid grid-cols-4 gap-2">
                  {[
                    { label: 'Novo', idx: 0 },
                    { label: 'Em preparo', idx: 1 },
                    {
                      label:
                        selectedOrder.deliveryType === 'pickup' ? 'Pronto p/ retirada' : 'Em entrega',
                      idx: 2,
                    },
                    { label: 'Concluído', idx: 3 },
                  ].map((step) => {
                    const current = stepIndex(selectedOrder.status);
                    const reached = current >= step.idx;
                    return (
                      <div key={step.idx} className="space-y-1.5">
                        <div
                          className={`h-1.5 rounded-full transition-colors ${
                            reached ? 'bg-[#E11D48]' : 'bg-[#E4D5EC]'
                          }`}
                        />
                        <p
                          className={`text-[11px] font-semibold truncate ${
                            reached ? 'text-[#2E0B46]' : 'text-[#8D7A9B]'
                          }`}
                        >
                          {step.label}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}

              {selectedOrder.status === 'cancelled' &&
                (selectedOrder.cancelReason || selectedOrder.total === 0) && (
                  <div className="px-5 py-3 bg-[#FEF2F2] border-b border-[#FECACA] text-xs font-semibold text-[#B91C1C] flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {selectedOrder.cancelReason
                        ? `Motivo do cancelamento: ${selectedOrder.cancelReason}`
                        : 'Pedido cancelado pela loja.'}
                    </span>
                    {selectedOrder.total === 0 && (
                      <span className="text-[11px] font-bold text-[#881337]">
                        Valores zerados automaticamente
                      </span>
                    )}
                  </div>
                )}

              {/* Ticket Body */}
              <div className="p-5 space-y-5">
                {/* Customer & Delivery */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="p-4 rounded-2xl bg-[#FAF6FC] border border-[#EFE6F2] space-y-1.5">
                    <div className="flex items-center gap-2 text-xs font-bold text-[#4A0E78]">
                      <MapPin className="w-4 h-4 text-[#E11D48]" />
                      <span>
                        {selectedOrder.deliveryType === 'pickup'
                          ? 'Retirada na Loja'
                          : 'Endereço de Entrega (RS)'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-bold text-[#2E0B46]">
                        {selectedOrder.customerName}
                      </p>
                      {selectedOrder.customerType && (
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                            selectedOrder.customerType === 'first_purchase'
                              ? 'bg-[#ECFDF5] text-[#065F46]'
                              : 'bg-[#F4EBF9] text-[#4A0E78]'
                          }`}
                        >
                          {selectedOrder.customerType === 'first_purchase'
                            ? 'Primeira Compra'
                            : 'Cliente Recorrente'}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#5C4B68]">{selectedOrder.customerPhone}</p>
                    {selectedOrder.deliveryType === 'delivery' && (
                      <div className="text-xs text-[#4A3856] pt-1 space-y-0.5">
                        <p>
                          {selectedOrder.street}, {selectedOrder.number}
                          {selectedOrder.complement ? ` — ${selectedOrder.complement}` : ''}
                        </p>
                        <p>
                          {selectedOrder.neighborhood} · {selectedOrder.city} - {selectedOrder.state}
                        </p>
                        {selectedOrder.cep && <p>CEP: {selectedOrder.cep}</p>}
                        {selectedOrder.reference && (
                          <p className="italic">Ref: {selectedOrder.reference}</p>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="p-4 rounded-2xl bg-[#FAF6FC] border border-[#EFE6F2] space-y-1.5">
                    <div className="flex items-center gap-2 text-xs font-bold text-[#4A0E78]">
                      <CreditCard className="w-4 h-4 text-[#E11D48]" />
                      <span>Pagamento</span>
                    </div>
                    <p className="text-sm font-bold text-[#2E0B46]">
                      {PAYMENT_LABELS[selectedOrder.paymentMethod]}
                    </p>
                    {selectedOrder.paymentMethod === 'cash' && (
                      <p className="text-xs text-[#5C4B68]">
                        {selectedOrder.needsChange && selectedOrder.changeFor > 0
                          ? `Troco para ${formatCurrency(selectedOrder.changeFor)} (levar ${formatCurrency(
                              Math.max(0, selectedOrder.changeFor - selectedOrder.total),
                            )})`
                          : 'Não precisa de troco'}
                      </p>
                    )}
                    <div className="pt-2 border-t border-[#EFE6F2] text-xs space-y-1">
                      <div className="flex justify-between text-[#5C4B68]">
                        <span>Subtotal dos produtos</span>
                        <span className="tabular-nums">{formatCurrency(selectedOrder.subtotal)}</span>
                      </div>
                      {selectedOrder.discount > 0 && (
                        <div className="flex justify-between text-[#059669] font-semibold">
                          <span>
                            (-) Desconto
                            {selectedOrder.discountTypeLabel
                              ? ` (${selectedOrder.discountTypeLabel})`
                              : selectedOrder.promoCode
                                ? ` (${selectedOrder.promoCode})`
                                : ''}
                          </span>
                          <span className="tabular-nums">
                            - {formatCurrency(selectedOrder.discount)}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between text-[#5C4B68]">
                        <span>(+) Taxa de entrega</span>
                        <span className="tabular-nums">
                          {formatCurrency(selectedOrder.deliveryFee)}
                        </span>
                      </div>
                      {(selectedOrder.otherFees ?? 0) > 0 && (
                        <div className="flex justify-between text-[#5C4B68]">
                          <span>(+) Outras taxas</span>
                          <span className="tabular-nums">
                            {formatCurrency(selectedOrder.otherFees ?? 0)}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between text-sm font-bold text-[#2E0B46] pt-1">
                        <span>Total final</span>
                        <span className="tabular-nums">{formatCurrency(selectedOrder.total)}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Courier Identification & WhatsApp Dispatch */}
                {selectedOrder.deliveryType === 'delivery' &&
                  selectedOrder.status !== 'cancelled' && (
                    <div className="p-4 rounded-2xl bg-[#F4EBF9]/70 border border-[#E4D5EC] space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Bike className="w-4 h-4 text-[#4A0E78]" />
                          <span className="text-xs font-bold text-[#2E0B46]">
                            Entregador Designado & Notificação WhatsApp
                          </span>
                        </div>
                        {selectedOrder.courierName && (
                          <span
                            className={`text-[11px] font-bold px-2.5 py-0.5 rounded-md self-start sm:self-auto ${
                              selectedOrder.courierNotifiedAt
                                ? 'bg-[#ECFDF5] text-[#065F46]'
                                : 'bg-[#FFFBEB] text-[#B45309]'
                            }`}
                          >
                            {selectedOrder.courierNotifiedAt
                              ? 'WhatsApp encaminhado'
                              : 'Aguardando envio no WhatsApp'}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-col sm:flex-row gap-2.5">
                        <select
                          disabled={assigningCourierId}
                          value={selectedOrder.courierId || ''}
                          onChange={(e) =>
                            void handleManualCourierChange(selectedOrder, e.target.value)
                          }
                          className="flex-1 h-10 px-3 rounded-xl border border-[#D8C2E6] bg-white text-xs sm:text-sm font-medium text-[#2E0B46]"
                        >
                          <option value="">
                            {couriers.length === 0
                              ? 'Nenhum entregador cadastrado (cadastre na aba Entregadores)'
                              : 'Selecionar entregador manualmente...'}
                          </option>
                          {couriers
                            .filter((c) => c.active)
                            .map((c) => {
                              const matchesHood = c.assignedNeighborhoods.some(
                                (n) =>
                                  n.trim().toLowerCase() ===
                                  selectedOrder.neighborhood.trim().toLowerCase(),
                              );
                              return (
                                <option key={c.id} value={c.id}>
                                  {c.name} ({c.vehicle}) ·{' '}
                                  {c.available ? 'Disponível' : 'Pausado'}
                                  {matchesHood ? ' ★ Atende este bairro' : ''}
                                </option>
                              );
                            })}
                        </select>

                        {selectedOrder.courierPhone && (
                          <a
                            href={buildCourierWhatsAppHref(
                              selectedOrder,
                              selectedOrder.courierPhone,
                              settings.storeName,
                              selectedOrder.courierName,
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => void markOrderCourierNotified(selectedOrder.id)}
                            className="inline-flex items-center justify-center gap-1.5 px-4 h-10 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold whitespace-nowrap"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>Enviar Tudo p/ WhatsApp do Entregador</span>
                          </a>
                        )}

                        <button
                          type="button"
                          onClick={() =>
                            void handleCopyCourierMessage(
                              selectedOrder,
                              selectedOrder.courierName,
                            )
                          }
                          className="inline-flex items-center justify-center gap-1.5 px-3.5 h-10 rounded-xl bg-white border border-[#D8C2E6] text-xs font-bold text-[#4A0E78] hover:bg-[#FAF6FC] whitespace-nowrap"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          <span>{copiedCourierMsg ? 'Copiado!' : 'Copiar Resumo'}</span>
                        </button>
                      </div>

                      {selectedOrder.courierName && (
                        <p className="text-[11px] text-[#5C4B68]">
                          Entregador: <strong>{selectedOrder.courierName}</strong> · WhatsApp:{' '}
                          <strong>{selectedOrder.courierPhone || 'não informado'}</strong>
                          {selectedOrder.courierEmail
                            ? ` · Acesso Área do Entregador: ${selectedOrder.courierEmail}`
                            : ''}
                        </p>
                      )}
                    </div>
                  )}

                {/* Items List */}
                <div className="space-y-2.5">
                  <h4 className="font-display text-sm font-bold text-[#2E0B46]">
                    Itens do Pedido
                  </h4>
                  <div className="border border-[#EFE6F2] rounded-2xl divide-y divide-[#F4EBF9]">
                    {selectedOrder.items.map((item, idx) => (
                      <div key={idx} className="p-3.5 space-y-1">
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-sm font-bold text-[#2E0B46]">
                            <span className="inline-block px-1.5 py-0.5 rounded bg-[#F4EBF9] text-[#4A0E78] text-xs mr-2 tabular-nums">
                              {item.quantity}x
                            </span>
                            {item.productName} ({item.sizeLabel})
                          </p>
                          <span className="text-sm font-bold text-[#2E0B46] tabular-nums shrink-0">
                            {formatCurrency(item.lineTotal)}
                          </span>
                        </div>

                        {(item.toppings.length > 0 || item.premiumToppings.length > 0) && (
                          <p className="text-xs text-[#5C4B68] pl-7">
                            {[
                              ...item.toppings,
                              ...item.premiumToppings.map((p) => `${p} (Adicional)`),
                            ].join(' · ')}
                          </p>
                        )}

                        {item.notes && (
                          <p className="text-xs font-semibold text-[#B45309] bg-[#FFFBEB] px-2.5 py-1.5 rounded-lg ml-7 mt-1">
                            Obs. do cliente: {item.notes}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Sticky iFood Action Footer */}
              <div className="p-4 sm:p-5 border-t border-[#EFE6F2] bg-[#FAF6FC] flex flex-wrap items-center justify-between gap-3">
                {selectedOrder.status === 'pending' && (
                  <>
                    <button
                      type="button"
                      disabled={updatingStatus}
                      onClick={() => {
                        setClearValuesOnCancel(Boolean(settings.clearCancelledOrderValues));
                        setDeleteRecordOnCancel(false);
                        setShowCancelModal(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 h-11 rounded-xl border border-[#FECACA] bg-white text-[#B91C1C] text-xs sm:text-sm font-bold hover:bg-[#FEF2F2]"
                    >
                      <XCircle className="w-4 h-4" />
                      <span>Recusar Pedido</span>
                    </button>
                    <button
                      type="button"
                      disabled={updatingStatus}
                      onClick={() => handleStatusChange(selectedOrder, 'preparing')}
                      className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-6 h-11 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-sm font-bold shadow-sm"
                    >
                      <Check className="w-4 h-4" />
                      <span>Aceitar e Iniciar Preparo</span>
                    </button>
                  </>
                )}

                {selectedOrder.status === 'preparing' && (
                  <>
                    <button
                      type="button"
                      disabled={updatingStatus}
                      onClick={() => {
                        setClearValuesOnCancel(Boolean(settings.clearCancelledOrderValues));
                        setDeleteRecordOnCancel(false);
                        setShowCancelModal(true);
                      }}
                      className="px-4 h-11 rounded-xl border border-[#FECACA] bg-white text-[#B91C1C] text-xs font-bold"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={updatingStatus}
                      onClick={() => handleStatusChange(selectedOrder, 'delivering')}
                      className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-6 h-11 rounded-xl bg-[#4A0E78] hover:bg-[#5B1491] text-white text-sm font-bold"
                    >
                      <Truck className="w-4 h-4" />
                      <span>
                        {selectedOrder.deliveryType === 'pickup'
                          ? 'Marcar Pronto para Retirada'
                          : 'Despachar para Entrega'}
                      </span>
                    </button>
                  </>
                )}

                {selectedOrder.status === 'delivering' && (
                  <button
                    type="button"
                    disabled={updatingStatus}
                    onClick={() => handleStatusChange(selectedOrder, 'completed')}
                    className="w-full sm:w-auto sm:ml-auto inline-flex items-center justify-center gap-2 px-6 h-11 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-sm font-bold"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Concluir Pedido</span>
                  </button>
                )}

                {selectedOrder.status === 'completed' && (
                  <p className="text-xs font-semibold text-[#6E5B7B]">
                    Pedido finalizado como {STAGE_META[selectedOrder.status].label}.
                  </p>
                )}

                {selectedOrder.status === 'cancelled' && (
                  <>
                    <p className="text-xs font-semibold text-[#6E5B7B]">
                      Cancelado (não computado nas vendas nem nos pedidos registrados).
                    </p>
                    <button
                      type="button"
                      disabled={updatingStatus}
                      onClick={() => void handleDeleteCancelledOrder(selectedOrder.id)}
                      className="inline-flex items-center gap-1.5 px-4 h-10 rounded-xl border border-[#FECACA] bg-white text-[#B91C1C] text-xs font-bold hover:bg-[#FEF2F2] disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Excluir registro</span>
                    </button>
                  </>
                )}
              </div>

              {/* Hidden Thermal Print Receipt */}
              <div id="ifood-print-receipt" className="hidden print:block font-mono text-xs">
                <p className="font-bold text-sm">{settings.storeName}</p>
                <p>Pedido #{selectedOrder.orderCode}</p>
                <p>{formatDateTime(selectedOrder.createdAt)}</p>
                <hr className="my-2 border-black" />
                <p>Cliente: {selectedOrder.customerName}</p>
                <p>Tel: {selectedOrder.customerPhone}</p>
                {selectedOrder.deliveryType === 'delivery' ? (
                  <p>
                    End: {selectedOrder.street}, {selectedOrder.number} - {selectedOrder.neighborhood} (
                    {selectedOrder.city}/RS) CEP {selectedOrder.cep}
                  </p>
                ) : (
                  <p>Modalidade: RETIRADA NA LOJA</p>
                )}
                <hr className="my-2 border-black" />
                {selectedOrder.items.map((it, i) => (
                  <div key={i} className="mb-1">
                    <p>
                      {it.quantity}x {it.productName} ({it.sizeLabel}) - {formatCurrency(it.lineTotal)}
                    </p>
                    {it.toppings.length > 0 && <p> + {it.toppings.join(', ')}</p>}
                    {it.premiumToppings.length > 0 && <p> * {it.premiumToppings.join(', ')}</p>}
                    {it.notes && <p> Obs: {it.notes}</p>}
                  </div>
                ))}
                <hr className="my-2 border-black" />
                <p>Pagamento: {PAYMENT_LABELS[selectedOrder.paymentMethod]}</p>
                {selectedOrder.paymentMethod === 'cash' && selectedOrder.needsChange && (
                  <p>Troco para: {formatCurrency(selectedOrder.changeFor)}</p>
                )}
                <p>Subtotal: {formatCurrency(selectedOrder.subtotal)}</p>
                <p>Entrega: {formatCurrency(selectedOrder.deliveryFee)}</p>
                {selectedOrder.discount > 0 && (
                  <p>Desconto: -{formatCurrency(selectedOrder.discount)}</p>
                )}
                <p className="font-bold text-sm">TOTAL: {formatCurrency(selectedOrder.total)}</p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Cancel Reason Modal */}
      {showCancelModal && selectedOrder && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowCancelModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl"
          >
            <h3 className="font-display text-lg font-bold text-[#2E0B46]">
              Cancelar Pedido #{selectedOrder.orderCode}
            </h3>
            <p className="text-xs text-[#5C4B68]">
              Informe o motivo do cancelamento para registro interno:
            </p>
            <select
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] bg-white text-sm"
            >
              <option value="Produto indisponível no momento">Produto indisponível no momento</option>
              <option value="Sem entregador disponível">Sem entregador disponível</option>
              <option value="Endereço fora da área de atendimento no RS">
                Endereço fora da área de atendimento no RS
              </option>
              <option value="Solicitado pelo cliente">Solicitado pelo cliente</option>
              <option value="Pedido de teste">Pedido de teste</option>
            </select>

            <label className="flex items-start gap-2.5 p-3 rounded-2xl bg-[#FAF6FC] border border-[#EFE6F2] cursor-pointer">
              <input
                type="checkbox"
                checked={clearValuesOnCancel}
                onChange={(e) => setClearValuesOnCancel(e.target.checked)}
                className="w-4 h-4 mt-0.5 accent-[#E11D48]"
              />
              <span className="text-xs text-[#2E0B46] leading-relaxed">
                <strong>Apagar automaticamente os valores deste pedido ao cancelar</strong>
                <span className="block text-[11px] text-[#5C4B68]">
                  Zera subtotal, taxa de entrega, desconto e total para R$ 0,00. O estoque dos itens rastreados é devolvido automaticamente.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2.5 p-3 rounded-2xl bg-[#FFF1F2] border border-[#FECDD3] cursor-pointer">
              <input
                type="checkbox"
                checked={deleteRecordOnCancel}
                onChange={(e) => setDeleteRecordOnCancel(e.target.checked)}
                className="w-4 h-4 mt-0.5 accent-[#B91C1C]"
              />
              <span className="text-xs text-[#881337] leading-relaxed">
                <strong>Excluir registro definitivamente (pedido de teste)</strong>
                <span className="block text-[11px] text-[#9F1239]">
                  Remove o pedido do banco após devolver o estoque, sem manter histórico ou contabilizar nas vendas.
                </span>
              </span>
            </label>

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowCancelModal(false)}
                className="px-4 h-10 rounded-xl border border-[#E4D5EC] text-xs font-semibold"
              >
                Voltar
              </button>
              <button
                type="button"
                disabled={updatingStatus}
                onClick={async () => {
                  await handleStatusChange(
                    selectedOrder,
                    'cancelled',
                    cancelReason,
                    clearValuesOnCancel,
                    deleteRecordOnCancel,
                  );
                  setShowCancelModal(false);
                }}
                className="px-5 h-10 rounded-xl bg-[#B91C1C] text-white text-xs font-bold disabled:opacity-50"
              >
                {deleteRecordOnCancel ? 'Cancelar e Excluir' : 'Confirmar Cancelamento'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
