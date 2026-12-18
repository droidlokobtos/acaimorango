import React, { useEffect, useState } from 'react';
import { Bike, LogOut, MapPin, Package, ShieldCheck, Truck, User as UserIcon } from 'lucide-react';
import type { User } from 'firebase/auth';
import { logOut, signInWithGoogle } from '../lib/firebase.ts';
import { saveUserProfile, subscribeOrdersForCustomer } from '../services/firestoreService.ts';
import type {
  AdminRole,
  DeliveryZone,
  OrderRecord,
  StoreSettings,
  UserProfile,
} from '../types/index.ts';
import { formatCEP, formatCurrency, isValidRioGrandeDoSulCEP } from '../utils/format.ts';
import { LiveDeliveryMap } from './LiveDeliveryMap.tsx';

interface AccountViewProps {
  user: User | null;
  isAdmin: boolean;
  adminRole?: AdminRole;
  settings: StoreSettings;
  savedProfile: UserProfile | null;
  deliveryZones: DeliveryZone[];
  onProfileSaved: (profile: UserProfile) => void;
  onOpenAdmin: () => void;
  onOpenCourierArea: () => void;
}

const STATUS_LABELS: Record<string, string> = {
  pending: 'Aguardando confirmação',
  preparing: 'Em preparo',
  delivering: 'Saiu para entrega',
  completed: 'Entregue',
  cancelled: 'Cancelado',
};

export const AccountView: React.FC<AccountViewProps> = ({
  user,
  isAdmin,
  adminRole,
  settings,
  savedProfile,
  deliveryZones,
  onProfileSaved,
  onOpenAdmin,
  onOpenCourierArea,
}) => {
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [loginError, setLoginError] = useState('');

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [cep, setCep] = useState('');
  const [street, setStreet] = useState('');
  const [number, setNumber] = useState('');
  const [neighborhood, setNeighborhood] = useState('');
  const [city, setCity] = useState(settings.city || '');
  const [complement, setComplement] = useState('');
  const [reference, setReference] = useState('');

  const availableCitiesRS = Array.from(
    new Set(
      [settings.city, ...settings.allowedCitiesRS]
        .map((c) => c.trim())
        .filter(Boolean),
    ),
  );

  useEffect(() => {
    if (savedProfile) {
      setName(savedProfile.name || user?.displayName || '');
      setPhone(savedProfile.phone || '');
      setCep(savedProfile.cep || '');
      setStreet(savedProfile.street || '');
      setNumber(savedProfile.number || '');
      setNeighborhood(savedProfile.neighborhood || '');
      setCity(savedProfile.city || settings.city || '');
      setComplement(savedProfile.complement || '');
      setReference(savedProfile.reference || '');
    } else if (user) {
      setName(user.displayName || '');
    }
  }, [savedProfile, user, settings.city]);

  useEffect(() => {
    if (!user) {
      setOrders([]);
      return;
    }
    setLoadingOrders(true);
    const unsub = subscribeOrdersForCustomer(
      user.uid,
      (data) => {
        setOrders(data);
        setLoadingOrders(false);
      },
      () => {
        setOrders([]);
        setLoadingOrders(false);
      },
    );
    return unsub;
  }, [user]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setErrorMsg('');
    setFeedback('');

    if (cep.trim() && !isValidRioGrandeDoSulCEP(cep)) {
      setErrorMsg('Informe um CEP válido do Rio Grande do Sul (90000-000 a 99999-999).');
      return;
    }

    setSaving(true);
    try {
      const profile: UserProfile = {
        uid: user.uid,
        name: name.trim(),
        phone: phone.trim(),
        cep: formatCEP(cep),
        street: street.trim(),
        number: number.trim(),
        neighborhood: neighborhood.trim(),
        city: city.trim(),
        state: 'RS',
        complement: complement.trim(),
        reference: reference.trim(),
      };
      await saveUserProfile(profile);
      onProfileSaved(profile);
      setFeedback('Dados salvos com sucesso para seus próximos pedidos no RS.');
    } catch {
      setErrorMsg('Não foi possível salvar seus dados.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-8 pb-28 md:pb-12">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#EFE6F2] pb-5">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#2E0B46]">
            Minha Conta
          </h1>
          <p className="text-sm text-[#5C4B68] mt-1">
            Salve seu endereço no Rio Grande do Sul para pedir mais rápido e acompanhe seus pedidos.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start">
          <button
            type="button"
            onClick={onOpenCourierArea}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#E4D5EC] bg-white text-sm font-semibold text-[#4A0E78] hover:bg-[#FAF6FC] transition-colors"
          >
            <Bike className="w-4 h-4 text-[#E11D48]" />
            <span>Área do Entregador</span>
          </button>
          <button
            type="button"
            onClick={onOpenAdmin}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#E4D5EC] bg-white text-sm font-semibold text-[#4A0E78] hover:bg-[#FAF6FC] transition-colors"
          >
            <ShieldCheck className="w-4 h-4 text-[#E11D48]" />
            <span>Painel Admin & Gestor</span>
          </button>
        </div>
      </div>

      {!user ? (
        <div className="bg-[#FAF6FC] border border-[#EFE6F2] rounded-3xl p-8 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-white border border-[#EFE6F2] text-[#4A0E78] flex items-center justify-center mx-auto">
            <UserIcon className="w-7 h-7" />
          </div>
          <div className="max-w-md mx-auto">
            <h2 className="font-display text-xl font-bold text-[#2E0B46]">
              Entre para salvar seu endereço
            </h2>
            <p className="text-sm text-[#5C4B68] mt-1.5">
              Você pode fazer pedidos mesmo sem cadastro, mas entrando com sua conta Google seu endereço no RS e histórico ficam salvos automaticamente.
            </p>
          </div>
          <button
            type="button"
            onClick={async () => {
              setLoginError('');
              try {
                await signInWithGoogle();
              } catch (err: unknown) {
                const code = (err as { code?: string })?.code || '';
                if (code === 'auth/unauthorized-domain') {
                  setLoginError(
                    `O domínio "${window.location.hostname}" ainda não está autorizado no Firebase Authentication (Authentication > Settings > Authorized domains).`,
                  );
                } else if (code === 'auth/popup-blocked') {
                  setLoginError(
                    'O navegador bloqueou a janela do Google. Permita pop-ups para este site e tente novamente.',
                  );
                } else {
                  setLoginError('Não foi possível concluir o login com Google.');
                }
              }
            }}
            className="px-6 py-3 rounded-xl bg-[#4A0E78] text-white text-sm font-bold hover:bg-[#5B1491] transition-colors"
          >
            Entrar com Google
          </button>
          {loginError && (
            <p className="text-xs font-medium text-[#BE123C] bg-[#FFF1F2] border border-[#FECDD3] px-3 py-2 rounded-xl max-w-md mx-auto">
              {loginError}
            </p>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Profile Form */}
          <div className="lg:col-span-7 bg-white border border-[#EFE6F2] rounded-2xl p-6 space-y-5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#F4EBF9] text-[#4A0E78] flex items-center justify-center font-bold shrink-0">
                  {(user.displayName || user.email || 'U').charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#2E0B46] truncate">
                    {user.displayName || 'Cliente'}
                  </p>
                  <p className="text-xs text-[#6E5B7B] truncate">{user.email}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void logOut()}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#E11D48] hover:underline shrink-0"
              >
                <LogOut className="w-4 h-4" />
                <span>Sair</span>
              </button>
            </div>

            {isAdmin && (
              <div className="p-3.5 rounded-xl bg-[#FAF6FC] border border-[#E4D5EC] flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-[#4A0E78]">
                  {adminRole === 'manager'
                    ? 'Acesso de Gerente ativo (todas as funções do web app e Gestor de Pedidos).'
                    : 'Você tem acesso total ao Painel Admin e Gestor de Pedidos.'}
                </span>
                <button
                  type="button"
                  onClick={onOpenAdmin}
                  className="text-xs font-bold text-[#E11D48] hover:underline whitespace-nowrap"
                >
                  Abrir Painel
                </button>
              </div>
            )}

            <form onSubmit={handleSaveProfile} className="space-y-3.5">
              <div className="flex items-center gap-2 text-sm font-bold text-[#2E0B46]">
                <MapPin className="w-4 h-4 text-[#E11D48]" />
                <span>Endereço padrão no Rio Grande do Sul (RS)</span>
              </div>

              {errorMsg && (
                <p className="text-xs font-medium text-[#BE123C] bg-[#FFF1F2] px-3 py-2 rounded-lg">
                  {errorMsg}
                </p>
              )}
              {feedback && (
                <p className="text-xs font-medium text-[#059669] bg-[#ECFDF5] px-3 py-2 rounded-lg">
                  {feedback}
                </p>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Nome completo"
                  className="h-11 px-3.5 rounded-xl border border-[#E4D5EC] text-sm"
                />
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Telefone / WhatsApp"
                  className="h-11 px-3.5 rounded-xl border border-[#E4D5EC] text-sm"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <input
                  type="text"
                  maxLength={9}
                  value={cep}
                  onChange={(e) => setCep(formatCEP(e.target.value))}
                  placeholder="CEP RS (9xxxx-xxx)"
                  className="col-span-1 h-11 px-3 rounded-xl border border-[#E4D5EC] text-sm tabular-nums"
                />
                {availableCitiesRS.length > 0 ? (
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="col-span-2 h-11 px-3 rounded-xl border border-[#E4D5EC] bg-white text-sm"
                  >
                    <option value="">Selecione a cidade (RS)...</option>
                    {availableCitiesRS.map((c) => (
                      <option key={c} value={c}>
                        {c} - RS
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="Sua cidade no RS"
                    className="col-span-2 h-11 px-3 rounded-xl border border-[#E4D5EC] text-sm"
                  />
                )}
              </div>

              <div className="grid grid-cols-3 gap-3">
                <input
                  type="text"
                  value={street}
                  onChange={(e) => setStreet(e.target.value)}
                  placeholder="Rua / Avenida"
                  className="col-span-2 h-11 px-3 rounded-xl border border-[#E4D5EC] text-sm"
                />
                <input
                  type="text"
                  value={number}
                  onChange={(e) => setNumber(e.target.value)}
                  placeholder="Número"
                  className="col-span-1 h-11 px-3 rounded-xl border border-[#E4D5EC] text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {deliveryZones.length > 0 ? (
                  <select
                    value={neighborhood}
                    onChange={(e) => setNeighborhood(e.target.value)}
                    className="h-11 px-3 rounded-xl border border-[#E4D5EC] bg-white text-sm"
                  >
                    <option value="">Bairro...</option>
                    {deliveryZones.map((z) => (
                      <option key={z.id} value={z.neighborhood}>
                        {z.neighborhood}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={neighborhood}
                    onChange={(e) => setNeighborhood(e.target.value)}
                    placeholder="Bairro"
                    className="h-11 px-3 rounded-xl border border-[#E4D5EC] text-sm"
                  />
                )}
                <input
                  type="text"
                  value={complement}
                  onChange={(e) => setComplement(e.target.value)}
                  placeholder="Complemento"
                  className="h-11 px-3 rounded-xl border border-[#E4D5EC] text-sm"
                />
              </div>

              <input
                type="text"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="Ponto de referência"
                className="w-full h-11 px-3.5 rounded-xl border border-[#E4D5EC] text-sm"
              />

              <button
                type="submit"
                disabled={saving}
                className="px-5 h-11 rounded-xl bg-[#4A0E78] text-white text-sm font-bold hover:bg-[#5B1491] disabled:opacity-50"
              >
                {saving ? 'Salvando...' : 'Salvar Endereço'}
              </button>
            </form>
          </div>

          {/* Order History */}
          <div className="lg:col-span-5 space-y-4">
            <div className="flex items-center gap-2">
              <Package className="w-5 h-5 text-[#4A0E78]" />
              <h2 className="font-display text-lg font-bold text-[#2E0B46]">
                Meus Pedidos
              </h2>
            </div>

            {loadingOrders ? (
              <p className="text-sm text-[#6E5B7B]">Carregando histórico...</p>
            ) : orders.length === 0 ? (
              <div className="p-6 rounded-2xl bg-[#FAF6FC] border border-[#EFE6F2] text-sm text-[#6E5B7B]">
                Nenhum pedido registrado nesta conta ainda.
              </div>
            ) : (
              <div className="space-y-3">
                {orders.map((ord) => {
                  const isActiveDelivery =
                    ord.deliveryType === 'delivery' &&
                    (ord.status === 'pending' || ord.status === 'preparing' || ord.status === 'delivering');

                  return (
                    <div
                      key={ord.id}
                      className="p-4 rounded-2xl bg-white border border-[#EFE6F2] space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={`text-xs font-bold px-2.5 py-0.5 rounded-md ${
                              ord.status === 'delivering'
                                ? 'bg-[#ECFDF5] text-[#065F46]'
                                : ord.status === 'completed'
                                  ? 'bg-[#F4EBF9] text-[#4A0E78]'
                                  : 'bg-[#FAF6FC] text-[#7320B5]'
                            }`}
                          >
                            #{ord.orderCode || ord.id.slice(-4)} ·{' '}
                            {STATUS_LABELS[ord.status] || ord.status}
                          </span>
                          {ord.customerType === 'first_purchase' && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-[#ECFDF5] text-[#065F46]">
                              1ª Compra
                            </span>
                          )}
                        </div>
                        <span className="text-sm font-bold text-[#2E0B46] tabular-nums">
                          {formatCurrency(ord.total)}
                        </span>
                      </div>

                      <div className="text-xs text-[#5C4B68] space-y-0.5">
                        {ord.items.map((it, i) => (
                          <p key={i}>
                            {it.quantity}x {it.productName} ({it.sizeLabel})
                          </p>
                        ))}
                        {ord.status !== 'cancelled' && (
                          <div className="pt-2 mt-2 border-t border-[#F4EBF9] text-[11px] space-y-0.5">
                            <div className="flex justify-between">
                              <span>Subtotal dos produtos</span>
                              <span className="tabular-nums">{formatCurrency(ord.subtotal)}</span>
                            </div>
                            {ord.discount > 0 && (
                              <div className="flex justify-between text-[#059669] font-semibold">
                                <span>
                                  Desconto ({ord.discountTypeLabel || ord.promoCode || 'Aplicado'})
                                </span>
                                <span className="tabular-nums">- {formatCurrency(ord.discount)}</span>
                              </div>
                            )}
                            <div className="flex justify-between">
                              <span>Taxa de entrega</span>
                              <span className="tabular-nums">
                                {ord.deliveryType === 'pickup'
                                  ? 'Grátis (retirada)'
                                  : formatCurrency(ord.deliveryFee)}
                              </span>
                            </div>
                            {(ord.otherFees ?? 0) > 0 && (
                              <div className="flex justify-between">
                                <span>Outras taxas</span>
                                <span className="tabular-nums">
                                  {formatCurrency(ord.otherFees ?? 0)}
                                </span>
                              </div>
                            )}
                          </div>
                        )}
                        {ord.status === 'cancelled' && ord.total === 0 && (
                          <p className="text-[11px] font-medium text-[#7A6589] pt-1">
                            Valores zerados após cancelamento pela loja.
                          </p>
                        )}
                      </div>

                      {isActiveDelivery && (
                        <div className="pt-2 border-t border-[#F4EBF9] space-y-2.5">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="inline-flex items-center gap-1.5 font-bold text-[#4A0E78]">
                              <Truck className="w-3.5 h-3.5 text-[#E11D48]" />
                              <span>
                                {ord.status === 'delivering'
                                  ? 'Entregador saiu da loja — acompanhe ao vivo'
                                  : ord.courierName
                                    ? `Entregador designado: ${ord.courierName}`
                                    : 'Acompanhamento de entrega'}
                              </span>
                            </span>
                            {ord.courierName && ord.status === 'delivering' && (
                              <span className="font-semibold text-[#5C4B68]">
                                {ord.courierName}
                              </span>
                            )}
                          </div>

                          {ord.status === 'delivering' ? (
                            <LiveDeliveryMap
                              mode="customer"
                              order={ord}
                              settings={settings}
                            />
                          ) : (
                            <p className="text-[11px] text-[#6E5B7B] bg-[#FAF6FC] px-3 py-2 rounded-xl border border-[#EFE6F2]">
                              Assim que o entregador sair da loja com seu pedido, o mapa ao vivo aparecerá aqui automaticamente.
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
