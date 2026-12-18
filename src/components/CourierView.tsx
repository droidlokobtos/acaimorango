import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Bike,
  CheckCircle2,
  Clock,
  CreditCard,
  ExternalLink,
  LogOut,
  MapPin,
  MessageCircle,
  Navigation,
  Package,
  Phone,
  Power,
  ShieldCheck,
  Truck,
  Wallet,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  logOut,
  sendVerificationEmail,
  signInWithEmail,
  signInWithGoogle,
} from '../lib/firebase.ts';
import {
  advanceOrderStatusByCourier,
  subscribeCourierByEmail,
  subscribeOrdersForAdmin,
  subscribeOrdersForCourier,
  updateCourierAvailability,
  updateCourierOrderLocation,
} from '../services/firestoreService.ts';
import type {
  AdminRole,
  Courier,
  OrderRecord,
  StoreSettings,
} from '../types/index.ts';
import {
  buildCourierWhatsAppHref,
  buildGoogleMapsDirectionsUrl,
  calculateDistanceMeters,
  formatCurrency,
  normalizePhoneForWhatsApp,
  PAYMENT_LABELS,
} from '../utils/format.ts';
import { CourierMyEarnings } from './CourierMyEarnings.tsx';
import { LiveDeliveryMap } from './LiveDeliveryMap.tsx';

interface CourierViewProps {
  user: User | null;
  isAdmin: boolean;
  adminRole?: AdminRole;
  settings: StoreSettings;
  onRefreshAccess?: () => Promise<void>;
  onBackToStore: () => void;
  onOpenAdmin: () => void;
}

function getTimestampSeconds(ts: unknown): number {
  if (!ts) return Math.floor(Date.now() / 1000);
  if (typeof ts === 'object' && ts !== null && 'seconds' in ts) {
    return Number((ts as { seconds: number }).seconds);
  }
  return Math.floor(Date.now() / 1000);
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

function playCourierAlertChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [659.25, 880, 1046.5].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.12);
      gain.gain.setValueAtTime(0.08, now + idx * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.12 + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.12);
      osc.stop(now + idx * 0.12 + 0.36);
    });
  } catch {
    // Audio playback blocked before user gesture
  }
}

export const CourierView: React.FC<CourierViewProps> = ({
  user,
  isAdmin,
  settings,
  onRefreshAccess,
  onBackToStore,
  onOpenAdmin,
}) => {
  const [courier, setCourier] = useState<Courier | null>(null);
  const [courierTab, setCourierTab] = useState<'deliveries' | 'earnings'>('deliveries');
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [busyAvailability, setBusyAvailability] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported',
  );

  // Live GPS tracking state
  const [deviceCoords, setDeviceCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [gpsStatus, setGpsStatus] = useState<'idle' | 'watching' | 'denied' | 'unsupported'>(() =>
    typeof navigator !== 'undefined' && 'geolocation' in navigator ? 'idle' : 'unsupported',
  );
  const [gpsError, setGpsError] = useState('');
  const [adminShareOwnGps, setAdminShareOwnGps] = useState(false);

  // Login form state
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [authError, setAuthError] = useState('');
  const [authInfo, setAuthInfo] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  const prevOrderIdsRef = useRef<Set<string>>(new Set());
  const firstOrdersLoadRef = useRef(true);
  const lastGpsSentRef = useRef<Record<string, { lat: number; lng: number; time: number }>>({});

  useEffect(() => {
    const email = user?.email?.trim().toLowerCase();
    if (!user || !user.emailVerified || !email) {
      setCourier(null);
      setLoadingProfile(false);
      return;
    }
    setLoadingProfile(true);
    const unsub = subscribeCourierByEmail(
      email,
      (found) => {
        setCourier(found);
        setLoadingProfile(false);
      },
      () => {
        setCourier(null);
        setLoadingProfile(false);
      },
    );
    return unsub;
  }, [user]);

  useEffect(() => {
    const email = user?.email?.trim().toLowerCase();
    if (!user || !user.emailVerified || !email) {
      setOrders([]);
      return;
    }

    firstOrdersLoadRef.current = true;
    prevOrderIdsRef.current = new Set();

    const handleIncoming = (incomingOrders: OrderRecord[]) => {
      const deliveryOrders = incomingOrders.filter((o) => o.deliveryType === 'delivery');
      setOrders(deliveryOrders);

      const activeIds = new Set(
        deliveryOrders
          .filter((o) => o.status === 'pending' || o.status === 'preparing' || o.status === 'delivering')
          .map((o) => o.id),
      );

      if (!firstOrdersLoadRef.current) {
        for (const ord of deliveryOrders) {
          if (activeIds.has(ord.id) && !prevOrderIdsRef.current.has(ord.id)) {
            playCourierAlertChime();
            if (
              typeof window !== 'undefined' &&
              'Notification' in window &&
              Notification.permission === 'granted'
            ) {
              try {
                new Notification(`Nova Entrega #${ord.orderCode} — ${settings.storeName}`, {
                  body: `${ord.customerName} · ${ord.street}, ${ord.number} (${ord.neighborhood}) · ${formatCurrency(ord.total)}`,
                });
              } catch {
                // Notification blocked
              }
            }
            break;
          }
        }
      }

      firstOrdersLoadRef.current = false;
      prevOrderIdsRef.current = activeIds;
    };

    if (courier && courier.active) {
      return subscribeOrdersForCourier(courier.email, handleIncoming, () => setOrders([]));
    }
    if (isAdmin) {
      return subscribeOrdersForAdmin(handleIncoming, () => setOrders([]));
    }
    setOrders([]);
    return undefined;
  }, [user, courier, isAdmin, settings.storeName]);

  const activeDeliveries = useMemo(
    () =>
      orders.filter(
        (o) => o.status === 'pending' || o.status === 'preparing' || o.status === 'delivering',
      ),
    [orders],
  );

  const completedDeliveries = useMemo(
    () => orders.filter((o) => o.status === 'completed').slice(0, 15),
    [orders],
  );

  const normalizedUserEmail = user?.email?.trim().toLowerCase() || '';

  const ordersToBroadcastGps = useMemo(
    () =>
      activeDeliveries.filter(
        (o) =>
          o.status === 'delivering' &&
          ((Boolean(normalizedUserEmail) && o.courierEmail === normalizedUserEmail) ||
            (isAdmin && adminShareOwnGps)),
      ),
    [activeDeliveries, normalizedUserEmail, isAdmin, adminShareOwnGps],
  );

  const broadcastOrderIdsKey = ordersToBroadcastGps.map((o) => o.id).join(',');

  // Real-time GPS broadcasting while courier is actively delivering
  useEffect(() => {
    if (!broadcastOrderIdsKey) {
      setGpsStatus((prev) => (prev === 'unsupported' ? 'unsupported' : 'idle'));
      return;
    }
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setGpsStatus('unsupported');
      return;
    }

    setGpsError('');
    setGpsStatus('watching');

    const targetIds = broadcastOrderIdsKey.split(',').filter(Boolean);

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const nextCoords = {
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        };
        setDeviceCoords(nextCoords);
        setGpsStatus('watching');
        setGpsError('');

        const now = Date.now();
        for (const orderId of targetIds) {
          const prev = lastGpsSentRef.current[orderId];
          const elapsed = prev ? now - prev.time : Infinity;
          const movedMeters = prev ? calculateDistanceMeters(prev, nextCoords) : Infinity;

          if (!prev || elapsed >= 5000 || movedMeters >= 20) {
            lastGpsSentRef.current[orderId] = { ...nextCoords, time: now };
            void updateCourierOrderLocation(orderId, nextCoords.lat, nextCoords.lng).catch(() => {
              // Keep silent and let next watch tick retry naturally
            });
          }
        }
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setGpsStatus('denied');
          setGpsError(
            'Permissão de localização bloqueada. Ative o GPS no navegador para o cliente acompanhar sua chegada no mapa.',
          );
        } else {
          setGpsError('Não foi possível obter sua localização GPS no momento.');
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 4000,
        timeout: 12000,
      },
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [broadcastOrderIdsKey]);

  const captureCurrentCoordsOnce = (): Promise<{ lat: number; lng: number } | null> => {
    return new Promise((resolve) => {
      if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
        resolve(deviceCoords);
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const coords = {
            lat: Number(pos.coords.latitude.toFixed(6)),
            lng: Number(pos.coords.longitude.toFixed(6)),
          };
          setDeviceCoords(coords);
          setGpsError('');
          resolve(coords);
        },
        () => resolve(deviceCoords),
        { enableHighAccuracy: true, timeout: 3500, maximumAge: 5000 },
      );
    });
  };

  const handleRequestNotifications = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const res = await Notification.requestPermission();
      setNotifPermission(res);
      if (res === 'granted') {
        playCourierAlertChime();
      }
    } catch {
      // Ignore permission prompt cancellation
    }
  };

  const handleToggleAvailability = async () => {
    if (!courier) return;
    setBusyAvailability(true);
    try {
      await updateCourierAvailability(courier.id, !courier.available);
      setFeedback(
        !courier.available
          ? 'Você está DISPONÍVEL para receber novas entregas automaticamente.'
          : 'Você está PAUSADO e não receberá novos pedidos.',
      );
      window.setTimeout(() => setFeedback(''), 3500);
    } finally {
      setBusyAvailability(false);
    }
  };

  const handleAdvanceStatus = async (
    order: OrderRecord,
    nextStatus: 'delivering' | 'completed',
  ) => {
    setBusyOrderId(order.id);
    try {
      const initialCoords =
        nextStatus === 'delivering' ? await captureCurrentCoordsOnce() : null;
      await advanceOrderStatusByCourier(order.id, nextStatus, initialCoords);
      if (nextStatus === 'delivering' && initialCoords) {
        lastGpsSentRef.current[order.id] = { ...initialCoords, time: Date.now() };
      } else if (nextStatus === 'completed') {
        delete lastGpsSentRef.current[order.id];
      }
      setFeedback(
        nextStatus === 'delivering'
          ? `Pedido #${order.orderCode} saiu para entrega! Rastreamento ao vivo iniciado.`
          : `Entrega #${order.orderCode} concluída com sucesso!`,
      );
      window.setTimeout(() => setFeedback(''), 3500);
    } finally {
      setBusyOrderId(null);
    }
  };

  // 1. Not signed in
  if (!user) {
    return (
      <div className="max-w-md mx-auto px-4 py-10 pb-28">
        <div className="bg-white border border-[#EFE6F2] rounded-3xl p-6 sm:p-8 shadow-sm space-y-6">
          <div className="text-center space-y-2">
            <div className="w-12 h-12 rounded-2xl bg-[#F4EBF9] text-[#4A0E78] flex items-center justify-center mx-auto">
              <Bike className="w-6 h-6" />
            </div>
            <h1 className="font-display text-2xl font-bold text-[#2E0B46]">
              Área do Entregador
            </h1>
            <p className="text-sm text-[#5C4B68]">
              Entre com o e-mail cadastrado pela loja para visualizar suas rotas, contatos e entregas em tempo real.
            </p>
          </div>

          {authError && (
            <div className="p-3.5 rounded-xl bg-[#FFF1F2] border border-[#FECDD3] text-xs font-medium text-[#BE123C]">
              {authError}
            </div>
          )}
          {authInfo && (
            <div className="p-3.5 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] text-xs font-medium text-[#065F46]">
              {authInfo}
            </div>
          )}

          <button
            type="button"
            disabled={authLoading}
            onClick={async () => {
              setAuthError('');
              setAuthLoading(true);
              try {
                await signInWithGoogle();
              } catch (err: unknown) {
                const code = (err as { code?: string })?.code || '';
                if (code === 'auth/unauthorized-domain') {
                  setAuthError(
                    `O domínio "${window.location.hostname}" não está autorizado no Firebase Authentication.`,
                  );
                } else if (code === 'auth/popup-blocked') {
                  setAuthError('O navegador bloqueou a janela do Google. Permita pop-ups para continuar.');
                } else {
                  setAuthError('Não foi possível entrar com Google.');
                }
              } finally {
                setAuthLoading(false);
              }
            }}
            className="w-full h-11 rounded-xl bg-[#4A0E78] hover:bg-[#5B1491] text-white text-sm font-bold transition-colors disabled:opacity-50"
          >
            Entrar com Google (Entregador)
          </button>

          <div className="relative flex items-center justify-center">
            <span className="border-t border-[#EFE6F2] w-full" />
            <span className="bg-white px-3 text-xs text-[#8D7A9B] shrink-0">ou</span>
            <span className="border-t border-[#EFE6F2] w-full" />
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setAuthError('');
              setAuthLoading(true);
              try {
                await signInWithEmail(emailInput.trim(), passwordInput);
              } catch {
                setAuthError('E-mail ou senha inválidos.');
              } finally {
                setAuthLoading(false);
              }
            }}
            className="space-y-3"
          >
            <input
              type="email"
              required
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              placeholder="E-mail do entregador"
              className="w-full h-11 px-3.5 rounded-xl border border-[#E4D5EC] text-sm focus:outline-none focus:border-[#4A0E78]"
            />
            <input
              type="password"
              required
              value={passwordInput}
              onChange={(e) => setPasswordInput(e.target.value)}
              placeholder="Senha"
              className="w-full h-11 px-3.5 rounded-xl border border-[#E4D5EC] text-sm focus:outline-none focus:border-[#4A0E78]"
            />
            <button
              type="submit"
              disabled={authLoading}
              className="w-full h-11 rounded-xl border border-[#E4D5EC] bg-[#FAF6FC] hover:bg-[#F4EBF9] text-[#2E0B46] text-sm font-bold transition-colors disabled:opacity-50"
            >
              {authLoading ? 'Entrando...' : 'Entrar com E-mail e Senha'}
            </button>
          </form>

          <button
            type="button"
            onClick={onBackToStore}
            className="w-full text-xs font-semibold text-[#6E5B7B] hover:text-[#2E0B46]"
          >
            Voltar para o cardápio
          </button>
        </div>
      </div>
    );
  }

  // 2. Email not verified
  if (!user.emailVerified) {
    return (
      <div className="max-w-md mx-auto px-4 py-12 pb-28">
        <div className="bg-white border border-[#EFE6F2] rounded-3xl p-6 space-y-4">
          <h1 className="font-display text-xl font-bold text-[#2E0B46]">
            Confirme seu e-mail
          </h1>
          <p className="text-xs text-[#5C4B68]">
            Para segurança das entregas, confirme o e-mail <strong>{user.email}</strong> clicando no link enviado para sua caixa de entrada.
          </p>
          {authInfo && (
            <p className="text-xs font-medium text-[#065F46] bg-[#ECFDF5] p-3 rounded-xl">
              {authInfo}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={async () => {
                await sendVerificationEmail(user);
                setAuthInfo(`Link enviado para ${user.email}.`);
              }}
              className="px-4 py-2 rounded-xl bg-[#4A0E78] text-white text-xs font-bold"
            >
              Reenviar e-mail
            </button>
            {onRefreshAccess && (
              <button
                type="button"
                onClick={() => void onRefreshAccess()}
                className="px-4 py-2 rounded-xl border border-[#4A0E78] text-[#4A0E78] text-xs font-bold"
              >
                Já verifiquei
              </button>
            )}
            <button
              type="button"
              onClick={() => void logOut()}
              className="px-4 py-2 rounded-xl text-xs font-bold text-[#E11D48]"
            >
              Sair
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 3. Loading or unauthorized courier
  if (loadingProfile) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center text-sm text-[#6E5B7B]">
        Carregando Área do Entregador...
      </div>
    );
  }

  if (!courier && !isAdmin) {
    return (
      <div className="max-w-md mx-auto px-4 py-12 pb-28">
        <div className="bg-white border border-[#EFE6F2] rounded-3xl p-6 space-y-4 text-center">
          <div className="w-12 h-12 rounded-2xl bg-[#FFF1F2] text-[#E11D48] flex items-center justify-center mx-auto">
            <Bike className="w-6 h-6" />
          </div>
          <h1 className="font-display text-xl font-bold text-[#2E0B46]">
            Entregador não cadastrado
          </h1>
          <p className="text-xs text-[#5C4B68] leading-relaxed">
            A conta <strong>{user.email}</strong> ainda não está vinculada a nenhum entregador ativo no painel da loja. Solicite ao proprietário ou gerente para cadastrar este e-mail na aba <strong>Entregadores</strong>.
          </p>
          <div className="flex items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={onBackToStore}
              className="px-4 py-2 rounded-xl border border-[#E4D5EC] text-xs font-bold text-[#2E0B46]"
            >
              Voltar à Loja
            </button>
            <button
              type="button"
              onClick={() => void logOut()}
              className="px-4 py-2 rounded-xl bg-[#E11D48] text-white text-xs font-bold"
            >
              Trocar Conta
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (courier && !courier.active && !isAdmin) {
    return (
      <div className="max-w-md mx-auto px-4 py-12 pb-28">
        <div className="bg-white border border-[#FECDD3] rounded-3xl p-6 space-y-4 text-center">
          <h1 className="font-display text-xl font-bold text-[#BE123C]">
            Cadastro de Entregador Pausado
          </h1>
          <p className="text-xs text-[#5C4B68]">
            Seu acesso como entregador ({courier.name}) está desativado temporariamente pela loja.
          </p>
          <button
            type="button"
            onClick={() => void logOut()}
            className="px-4 py-2 rounded-xl bg-[#4A0E78] text-white text-xs font-bold"
          >
            Sair
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 pb-28 md:pb-12 space-y-6">
      {/* Header */}
      <div className="bg-white border border-[#EFE6F2] rounded-3xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-[#4A0E78] text-white flex items-center justify-center shrink-0">
            <Bike className="w-6 h-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-xl sm:text-2xl font-bold text-[#2E0B46]">
                Área do Entregador
              </h1>
              {courier ? (
                <span
                  className={`text-[11px] font-bold px-2.5 py-0.5 rounded-md ${
                    courier.available
                      ? 'bg-[#ECFDF5] text-[#065F46]'
                      : 'bg-[#FFF1F2] text-[#BE123C]'
                  }`}
                >
                  {courier.available ? 'Disponível' : 'Indisponível'}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-md bg-[#F4EBF9] text-[#4A0E78]">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Visão de Supervisão (Admin)</span>
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-[#5C4B68] mt-0.5">
              {courier
                ? `${courier.name} · ${courier.vehicle}${courier.plate ? ` (${courier.plate})` : ''} · ${
                    courier.assignedNeighborhoods.length > 0
                      ? `Bairros: ${courier.assignedNeighborhoods.join(', ')}`
                      : 'Todos os bairros'
                  }`
                : `Conectado como ${user.email} · Acompanhando todas as entregas do ${settings.storeName}`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {courier && (
            <button
              type="button"
              disabled={busyAvailability}
              onClick={() => void handleToggleAvailability()}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors ${
                courier.available
                  ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46] hover:bg-[#D1FAE5]'
                  : 'bg-[#FFF1F2] border-[#FECDD3] text-[#BE123C] hover:bg-[#FFE4E6]'
              }`}
            >
              <Power className="w-3.5 h-3.5" />
              <span>{courier.available ? 'Online p/ Entregas' : 'Ficar Disponível'}</span>
            </button>
          )}

          {notifPermission !== 'unsupported' && notifPermission !== 'granted' && (
            <button
              type="button"
              onClick={() => void handleRequestNotifications()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#FAF6FC] border border-[#E4D5EC] text-xs font-bold text-[#4A0E78]"
            >
              <Bell className="w-3.5 h-3.5" />
              <span>Ativar Alertas</span>
            </button>
          )}

          {isAdmin && (
            <button
              type="button"
              onClick={onOpenAdmin}
              className="px-3.5 py-2 rounded-xl border border-[#E4D5EC] text-xs font-bold text-[#4A0E78] hover:bg-[#FAF6FC]"
            >
              Gestor da Loja
            </button>
          )}

          <button
            type="button"
            onClick={() => void logOut()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#FECDD3] text-xs font-semibold text-[#BE123C] hover:bg-[#FFF1F2]"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sair</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div className="p-3.5 rounded-2xl bg-[#ECFDF5] border border-[#A7F3D0] text-xs font-bold text-[#065F46]">
          {feedback}
        </div>
      )}

      {/* GPS Live Broadcast Banner */}
      {ordersToBroadcastGps.length > 0 && (
        <div
          className={`p-3.5 rounded-2xl border flex flex-wrap items-center justify-between gap-2 text-xs ${
            gpsStatus === 'denied' || gpsStatus === 'unsupported'
              ? 'bg-[#FFF1F2] border-[#FECDD3] text-[#BE123C]'
              : 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
          }`}
        >
          <div className="flex items-center gap-2 font-semibold">
            <span
              className={`w-2.5 h-2.5 rounded-full ${
                gpsStatus === 'watching' ? 'bg-[#10B981] animate-pulse' : 'bg-[#E11D48]'
              }`}
            />
            <span>
              {gpsError
                ? gpsError
                : gpsStatus === 'unsupported'
                  ? 'Este navegador não suporta geolocalização GPS.'
                  : `Compartilhando localização ao vivo com o cliente (${ordersToBroadcastGps.length} entrega(s) em rota).`}
            </span>
          </div>
          {gpsStatus === 'denied' && (
            <button
              type="button"
              onClick={() => void captureCurrentCoordsOnce()}
              className="px-3 py-1 rounded-lg bg-white border border-[#FECDD3] text-[#BE123C] font-bold"
            >
              Tentar ativar GPS
            </button>
          )}
        </div>
      )}

      {isAdmin && activeDeliveries.some((o) => o.status === 'delivering' && o.courierEmail !== normalizedUserEmail) && (
        <div className="p-3 rounded-2xl bg-[#FAF6FC] border border-[#E4D5EC] flex flex-wrap items-center justify-between gap-2 text-xs text-[#4A0E78]">
          <span>Supervisão ativa: acompanhando a posição dos entregadores no mapa em tempo real.</span>
          <button
            type="button"
            onClick={() => setAdminShareOwnGps((v) => !v)}
            className={`px-3 py-1 rounded-lg font-bold border ${
              adminShareOwnGps
                ? 'bg-[#4A0E78] text-white border-[#4A0E78]'
                : 'bg-white text-[#4A0E78] border-[#E4D5EC]'
            }`}
          >
            {adminShareOwnGps ? 'Parar meu GPS de teste' : 'Transmitir meu GPS (teste)'}
          </button>
        </div>
      )}

      {/* Courier Portal Sub-Navigation: Entregas vs Meus Ganhos */}
      <div className="flex items-center gap-2 border-b border-[#EFE6F2] pb-2">
        <button
          type="button"
          onClick={() => setCourierTab('deliveries')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors ${
            courierTab === 'deliveries'
              ? 'bg-[#4A0E78] text-white'
              : 'bg-[#FAF6FC] text-[#4A3856] hover:bg-[#F4EBF9]'
          }`}
        >
          <Truck className="w-4 h-4" />
          <span>Minhas Entregas ({activeDeliveries.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setCourierTab('earnings')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors ${
            courierTab === 'earnings'
              ? 'bg-[#4A0E78] text-white'
              : 'bg-[#FAF6FC] text-[#4A3856] hover:bg-[#F4EBF9]'
          }`}
        >
          <Wallet className="w-4 h-4" />
          <span>Meus Ganhos</span>
        </button>
      </div>

      {courierTab === 'earnings' ? (
        courier ? (
          <CourierMyEarnings courier={courier} />
        ) : (
          <div className="bg-white border border-[#EFE6F2] rounded-3xl p-8 text-center space-y-3">
            <Wallet className="w-9 h-9 text-[#4A0E78] mx-auto" />
            <h2 className="font-display text-lg font-bold text-[#2E0B46]">
              Área Exclusiva do Entregador
            </h2>
            <p className="text-xs text-[#5C4B68] max-w-md mx-auto">
              Você está conectado como administrador sem vínculo individual de entregador. Para visualizar o financeiro completo da equipe, acesse a aba <strong>Financeiro dos Entregadores</strong> no Gestor da Loja.
            </p>
            {isAdmin && (
              <button
                type="button"
                onClick={onOpenAdmin}
                className="px-4 py-2 rounded-xl bg-[#4A0E78] text-white text-xs font-bold"
              >
                Abrir Financeiro no Gestor
              </button>
            )}
          </div>
        )
      ) : (
        <>
          {/* Active Deliveries */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-[#2E0B46] flex items-center gap-2">
                <Truck className="w-5 h-5 text-[#E11D48]" />
                <span>Entregas em Andamento ({activeDeliveries.length})</span>
              </h2>
            </div>

        {activeDeliveries.length === 0 ? (
          <div className="bg-white border border-dashed border-[#D8C2E6] rounded-3xl p-10 text-center space-y-2">
            <Package className="w-9 h-9 text-[#4A0E78] mx-auto" />
            <h3 className="font-display text-base font-bold text-[#2E0B46]">
              Nenhuma entrega pendente no momento
            </h3>
            <p className="text-xs text-[#5C4B68] max-w-md mx-auto">
              Assim que um novo pedido for atribuído a você, ele aparecerá aqui com endereço completo, rota automática no mapa e valor a cobrar.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {activeDeliveries.map((order) => {
              const mapsUrl = buildGoogleMapsDirectionsUrl(
                order,
                deviceCoords ||
                  (typeof order.courierLat === 'number' && typeof order.courierLng === 'number'
                    ? { lat: order.courierLat, lng: order.courierLng }
                    : settings.address
                      ? `${settings.address}, ${settings.city || 'Porto Alegre'} - RS`
                      : null),
              );
              const customerWa = normalizePhoneForWhatsApp(order.customerPhone);
              const courierWaHref =
                order.courierPhone
                  ? buildCourierWhatsAppHref(
                      order,
                      order.courierPhone,
                      settings.storeName,
                      order.courierName,
                    )
                  : '';
              const isBusy = busyOrderId === order.id;

              return (
                <div
                  key={order.id}
                  className="bg-white border border-[#EFE6F2] rounded-3xl p-5 space-y-4 shadow-sm flex flex-col justify-between"
                >
                  <div className="space-y-4">
                    {/* Top row */}
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-bold text-[#2E0B46]">
                            #{order.orderCode || order.id.slice(-4).toUpperCase()}
                          </span>
                          <span
                            className={`text-[11px] font-bold px-2.5 py-0.5 rounded-md ${
                              order.status === 'delivering'
                                ? 'bg-[#FAF6FC] text-[#4A0E78] border border-[#E4D5EC]'
                                : order.status === 'preparing'
                                  ? 'bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A]'
                                  : 'bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA]'
                            }`}
                          >
                            {order.status === 'delivering'
                              ? 'Em rota de entrega'
                              : order.status === 'preparing'
                                ? 'Em preparo / Aguardando coleta'
                                : 'Novo pedido designado'}
                          </span>
                        </div>
                        <p className="text-xs text-[#6E5B7B] mt-1 flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" />
                          <span>{formatDateTime(order.createdAt)}</span>
                          {!courier && order.courierName && (
                            <span className="font-semibold text-[#4A0E78]">
                              · Entregador: {order.courierName}
                            </span>
                          )}
                        </p>
                      </div>

                      <div className="text-right">
                        <p className="text-[11px] text-[#6E5B7B]">Total do pedido</p>
                        <p className="font-display text-lg font-bold text-[#2E0B46] tabular-nums">
                          {formatCurrency(order.total)}
                        </p>
                      </div>
                    </div>

                    {/* Customer + Address */}
                    <div className="p-3.5 rounded-2xl bg-[#FAF6FC] border border-[#EFE6F2] space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-bold text-[#2E0B46]">{order.customerName}</p>
                        <div className="flex items-center gap-2">
                          {order.customerPhone && (
                            <a
                              href={`tel:${order.customerPhone}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-[#E4D5EC] text-[11px] font-bold text-[#4A0E78]"
                            >
                              <Phone className="w-3 h-3" />
                              <span>Ligar</span>
                            </a>
                          )}
                          {customerWa && (
                            <a
                              href={`https://wa.me/${customerWa}?text=${encodeURIComponent(
                                `Olá ${order.customerName}, sou o entregador do ${settings.storeName} com seu pedido #${order.orderCode}!`,
                              )}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#16A34A] text-white text-[11px] font-bold"
                            >
                              <MessageCircle className="w-3 h-3" />
                              <span>WhatsApp</span>
                            </a>
                          )}
                        </div>
                      </div>

                      <div className="text-xs text-[#4A3856] space-y-0.5">
                        <p className="font-semibold flex items-start gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-[#E11D48] shrink-0 mt-0.5" />
                          <span>
                            {order.street}, {order.number}
                            {order.complement ? ` — ${order.complement}` : ''}
                          </span>
                        </p>
                        <p className="pl-5">
                          {order.neighborhood} · {order.city} - {order.state}
                          {order.cep ? ` · CEP ${order.cep}` : ''}
                        </p>
                        {order.reference && (
                          <p className="pl-5 italic text-[#5C4B68]">Ref: {order.reference}</p>
                        )}
                      </div>

                      <LiveDeliveryMap
                        mode="courier"
                        order={order}
                        settings={settings}
                        deviceCoords={deviceCoords}
                      />

                      <a
                        href={mapsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full h-9 rounded-xl bg-white border border-[#E4D5EC] hover:bg-[#F4EBF9] text-xs font-bold text-[#4A0E78] flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Navigation className="w-3.5 h-3.5 text-[#E11D48]" />
                        <span>Abrir Navegação no Google Maps</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>

                    {/* Payment & Change */}
                    <div className="p-3 rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] text-xs space-y-1">
                      <div className="flex items-center justify-between font-bold text-[#92400E]">
                        <span className="flex items-center gap-1.5">
                          <CreditCard className="w-3.5 h-3.5" />
                          Pagamento: {PAYMENT_LABELS[order.paymentMethod]}
                        </span>
                        <span className="tabular-nums">
                          Cobrar: {formatCurrency(order.total)}
                        </span>
                      </div>
                      {order.paymentMethod === 'cash' && (
                        <p className="font-semibold text-[#B45309]">
                          {order.needsChange && order.changeFor > 0
                            ? `Troco para ${formatCurrency(order.changeFor)} — LEVAR ${formatCurrency(
                                Math.max(0, order.changeFor - order.total),
                              )} de troco`
                            : 'Não precisa de troco'}
                        </p>
                      )}
                    </div>

                    {/* Items summary */}
                    <div className="space-y-1 text-xs text-[#4A3856]">
                      <p className="font-bold text-[#2E0B46]">Itens:</p>
                      {order.items.map((item, idx) => (
                        <p key={idx}>
                          • {item.quantity}x {item.productName} ({item.sizeLabel})
                          {item.notes ? ` — Obs: ${item.notes}` : ''}
                        </p>
                      ))}
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div className="pt-2 border-t border-[#F4EBF9] flex flex-col sm:flex-row gap-2">
                    {(order.status === 'pending' || order.status === 'preparing') && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleAdvanceStatus(order, 'delivering')}
                        className="flex-1 h-11 px-4 rounded-xl bg-[#4A0E78] hover:bg-[#5B1491] text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50"
                      >
                        <Truck className="w-4 h-4" />
                        <span>{isBusy ? 'Atualizando...' : 'Aceitar e Sair para Entrega'}</span>
                      </button>
                    )}

                    {order.status === 'delivering' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleAdvanceStatus(order, 'completed')}
                        className="flex-1 h-11 px-4 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>{isBusy ? 'Finalizando...' : 'Confirmar Entrega Concluída'}</span>
                      </button>
                    )}

                    {isAdmin && courierWaHref && (
                      <a
                        href={courierWaHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-11 px-4 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold flex items-center justify-center gap-1.5"
                      >
                        <MessageCircle className="w-4 h-4" />
                        <span>WhatsApp Entregador</span>
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Completed history */}
      {completedDeliveries.length > 0 && (
        <div className="space-y-3">
          <h2 className="font-display text-base font-bold text-[#2E0B46]">
            Entregas Finalizadas Recentes ({completedDeliveries.length})
          </h2>
          <div className="bg-white border border-[#EFE6F2] rounded-2xl divide-y divide-[#F4EBF9]">
            {completedDeliveries.map((ord) => (
              <div
                key={ord.id}
                className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div>
                  <span className="font-mono font-bold text-[#2E0B46]">
                    #{ord.orderCode || ord.id.slice(-4)}
                  </span>{' '}
                  <span className="text-[#5C4B68]">
                    · {ord.customerName} · {ord.neighborhood} ({ord.city}/RS)
                  </span>
                </div>
                <div className="flex items-center gap-3 font-semibold text-[#065F46]">
                  <span>Entregue em {formatDateTime(ord.updatedAt || ord.createdAt)}</span>
                  <span className="tabular-nums text-[#2E0B46]">
                    {formatCurrency(ord.total)}
                  </span>
                </div>
              </div>
            ))}
          </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
