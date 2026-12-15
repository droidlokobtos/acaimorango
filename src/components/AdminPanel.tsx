import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bike,
  Check,
  Compass,
  Database,
  Edit2,
  ExternalLink,
  Images,
  Lock,
  LogOut,
  MapPin,
  Minus,
  Package,
  Palette,
  Percent,
  Plus,
  Power,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Tag,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  DEFAULT_RS_CITIES,
  DEFAULT_SIZES,
} from '../data/defaultCatalog.ts';
import {
  logOut,
  resetPasswordByEmail,
  sendVerificationEmail,
  signInWithEmail,
  signInWithGoogle,
} from '../lib/firebase.ts';
import {
  deleteCategory,
  deleteCourier,
  deleteDeliveryZone,
  deleteManager,
  deleteProduct,
  deletePromotion,
  deleteTopping,
  fetchManagers,
  markOrderCourierNotified,
  saveCategory,
  saveCourier,
  saveDeliveryZone,
  saveManager,
  saveProduct,
  savePromotion,
  saveStoreSettings,
  saveTopping,
  seedCatalogToFirestore,
  subscribeCouriersForAdmin,
  type CatalogSnapshotData,
} from '../services/firestoreService.ts';
import type {
  AdminRole,
  Category,
  Courier,
  CourierVehicle,
  DeliveryZone,
  DiscountType,
  ManagerUser,
  OrderRecord,
  PaymentMethod,
  Product,
  ProductSize,
  Promotion,
  StoreSettings,
  Topping,
  ToppingGroup,
} from '../types/index.ts';
import {
  compressImageToDataUrl,
  formatCurrency,
  getEffectiveBasePrice,
  PAYMENT_LABELS,
  sanitizeImageUrl,
  slugify,
} from '../utils/format.ts';
import { SafeImage } from './BrandLogo.tsx';
import { OrderManagerIFood } from './OrderManagerIFood.tsx';

interface AdminPanelProps {
  user: User | null;
  isAdmin: boolean;
  adminRole?: AdminRole;
  catalog: CatalogSnapshotData;
  onRefreshCatalog: () => Promise<void>;
  onRefreshAccess?: () => Promise<void>;
  onBackToStore: () => void;
  onOpenCourierArea?: () => void;
}

type AdminSection =
  | 'gestor'
  | 'couriers'
  | 'city'
  | 'products'
  | 'categories'
  | 'toppings'
  | 'promotions'
  | 'delivery'
  | 'appearance'
  | 'settings'
  | 'managers';

export const AdminPanel: React.FC<AdminPanelProps> = ({
  user,
  isAdmin,
  adminRole,
  catalog,
  onRefreshCatalog,
  onRefreshAccess,
  onBackToStore,
  onOpenCourierArea,
}) => {
  const [section, setSection] = useState<AdminSection>('gestor');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [authError, setAuthError] = useState('');
  const [authInfo, setAuthInfo] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  const [liveOrders, setLiveOrders] = useState<OrderRecord[]>([]);
  const [statusMessage, setStatusMessage] = useState('');
  const [busyAction, setBusyAction] = useState(false);

  // Settings & Appearance draft
  const [settingsDraft, setSettingsDraft] = useState<StoreSettings>(catalog.settings);
  const [citiesInput, setCitiesInput] = useState(
    catalog.settings.allowedCitiesRS.join(', '),
  );

  // Operating City Module state
  const [citySearch, setCitySearch] = useState('');
  const [customOperatingCity, setCustomOperatingCity] = useState('');
  const [extraCityInput, setExtraCityInput] = useState('');
  const [syncZonesToCity, setSyncZonesToCity] = useState(true);
  const [carouselProductSearch, setCarouselProductSearch] = useState('');

  useEffect(() => {
    setSettingsDraft(catalog.settings);
    setCitiesInput(catalog.settings.allowedCitiesRS.join(', '));
  }, [catalog.settings]);

  // Modal editors
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [isNewProduct, setIsNewProduct] = useState(false);
  const [editingProductInCarousel, setEditingProductInCarousel] = useState(false);

  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [isNewCategory, setIsNewCategory] = useState(false);

  const [editingTopping, setEditingTopping] = useState<Topping | null>(null);
  const [isNewTopping, setIsNewTopping] = useState(false);

  const [editingPromo, setEditingPromo] = useState<Promotion | null>(null);
  const [isNewPromo, setIsNewPromo] = useState(false);

  const [editingZone, setEditingZone] = useState<DeliveryZone | null>(null);
  const [isNewZone, setIsNewZone] = useState(false);

  // Managers state
  const [managers, setManagers] = useState<ManagerUser[]>([]);
  const [loadingManagers, setLoadingManagers] = useState(false);
  const [editingManager, setEditingManager] = useState<ManagerUser | null>(null);
  const [isNewManager, setIsNewManager] = useState(false);
  const [managerFormError, setManagerFormError] = useState('');

  // Couriers state
  const [couriers, setCouriers] = useState<Courier[]>([]);
  const [editingCourier, setEditingCourier] = useState<Courier | null>(null);
  const [isNewCourier, setIsNewCourier] = useState(false);
  const [courierExtraNeighborhoods, setCourierExtraNeighborhoods] = useState('');
  const [courierFormError, setCourierFormError] = useState('');
  const [globalDispatchBanner, setGlobalDispatchBanner] = useState<{
    order: OrderRecord;
    courier: Courier;
    waHref: string;
  } | null>(null);

  const loadManagers = async () => {
    if (!isAdmin) return;
    setLoadingManagers(true);
    try {
      const list = await fetchManagers();
      setManagers(list);
    } catch {
      setManagers([]);
    } finally {
      setLoadingManagers(false);
    }
  };

  useEffect(() => {
    if (isAdmin) {
      void loadManagers();
      const unsubCouriers = subscribeCouriersForAdmin((list) => setCouriers(list));
      return unsubCouriers;
    } else {
      setManagers([]);
      setCouriers([]);
    }
    return undefined;
  }, [isAdmin]);

  const notify = (msg: string) => {
    setStatusMessage(msg);
    setTimeout(() => setStatusMessage(''), 4000);
  };

  const handleImageFileUpload = async (
    file: File | undefined,
    onResult: (dataUrl: string) => void,
    maxWidth = 900,
  ) => {
    if (!file) return;
    try {
      const dataUrl = await compressImageToDataUrl(file, maxWidth);
      onResult(dataUrl);
      notify('Imagem carregada e otimizada com sucesso!');
    } catch {
      notify('Não foi possível processar a imagem selecionada.');
    }
  };

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthInfo('');
    setAuthLoading(true);
    try {
      await signInWithEmail(emailInput.trim(), passwordInput);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/operation-not-allowed') {
        setAuthError(
          'O login por E-mail/senha ainda não foi ativado no Firebase Console (Authentication > Sign-in method > E-mail/senha). Ative-o no console e cadastre o usuário em Authentication > Users.',
        );
      } else if (
        code === 'auth/invalid-credential' ||
        code === 'auth/user-not-found' ||
        code === 'auth/wrong-password'
      ) {
        setAuthError(
          'E-mail ou senha inválidos, ou esta conta ainda não possui senha cadastrada no Firebase Console (Authentication > Users).',
        );
      } else if (code === 'auth/unauthorized-domain') {
        setAuthError(
          `O domínio "${window.location.hostname}" ainda não está autorizado em Authentication > Settings > Authorized domains no Firebase Console.`,
        );
      } else if (code === 'auth/too-many-requests') {
        setAuthError('Muitas tentativas seguidas. Aguarde alguns minutos e tente novamente.');
      } else {
        setAuthError('Não foi possível entrar com e-mail e senha.');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handlePasswordReset = async () => {
    const targetEmail = emailInput.trim();
    setAuthError('');
    setAuthInfo('');
    if (!targetEmail || !targetEmail.includes('@')) {
      setAuthError('Digite seu e-mail no campo acima para receber o link de definição/redefinição de senha.');
      return;
    }
    setAuthLoading(true);
    try {
      await resetPasswordByEmail(targetEmail);
      setAuthInfo(
        `Se o provedor E-mail/senha estiver ativo no Firebase, um link para definir ou redefinir a senha foi enviado para ${targetEmail}.`,
      );
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/operation-not-allowed') {
        setAuthError(
          'Ative o provedor "E-mail/senha" no Firebase Console (Authentication > Sign-in method) primeiro.',
        );
      } else {
        setAuthError('Não foi possível enviar o e-mail de redefinição de senha.');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setAuthError('');
    setAuthInfo('');
    setAuthLoading(true);
    try {
      await signInWithGoogle();
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/unauthorized-domain') {
        setAuthError(
          `O domínio "${window.location.hostname}" não está autorizado no Firebase Authentication. Adicione "${window.location.hostname}" em Authentication > Settings > Authorized domains no Firebase Console.`,
        );
      } else if (code === 'auth/popup-blocked') {
        setAuthError(
          'O navegador bloqueou a janela do Google. Permita pop-ups para este site ou entre com e-mail e senha.',
        );
      } else {
        setAuthError('Não foi possível concluir o login com Google.');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSeedCatalog = async () => {
    setBusyAction(true);
    try {
      await seedCatalogToFirestore(catalog);
      await onRefreshCatalog();
      notify('Catálogo completo salvo no banco de dados com sucesso!');
    } catch {
      notify('Erro ao salvar catálogo inicial no Firestore.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleSaveSettingsDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyAction(true);
    try {
      const parsedCities = citiesInput
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);
      const nextSettings: StoreSettings = {
        ...settingsDraft,
        state: 'RS',
        allowedCitiesRS:
          parsedCities.length > 0 ? parsedCities : settingsDraft.allowedCitiesRS,
      };
      await saveStoreSettings(nextSettings);
      await onRefreshCatalog();
      notify('Alterações salvas e aplicadas ao web app!');
    } finally {
      setBusyAction(false);
    }
  };

  const handleSaveOperatingCity = async () => {
    setBusyAction(true);
    try {
      const chosenCity = settingsDraft.city.trim();
      const nextAllowed = chosenCity
        ? Array.from(new Set([chosenCity, ...settingsDraft.allowedCitiesRS.filter(Boolean)]))
        : settingsDraft.allowedCitiesRS.filter(Boolean);

      const nextSettings: StoreSettings = {
        ...settingsDraft,
        city: chosenCity,
        state: 'RS',
        allowedCitiesRS: nextAllowed,
      };
      await saveStoreSettings(nextSettings);

      if (syncZonesToCity && chosenCity) {
        const zonesToUpdate = catalog.deliveryZones.filter((z) => !z.city.trim());
        await Promise.all(
          zonesToUpdate.map((z) =>
            saveDeliveryZone({ ...z, city: chosenCity }, false),
          ),
        );
      }

      await onRefreshCatalog();
      notify(
        chosenCity
          ? `Cidade de atuação definida para ${chosenCity} (RS)!`
          : 'Cidade de atuação removida.',
      );
    } finally {
      setBusyAction(false);
    }
  };

  const toggleProductInHeroCarousel = (productId: string) => {
    const current = settingsDraft.heroCarouselProductIds || [];
    const exists = current.includes(productId);
    const next = exists
      ? current.filter((id) => id !== productId)
      : [...current, productId].slice(0, 20);
    setSettingsDraft({ ...settingsDraft, heroCarouselProductIds: next });
  };

  const moveHeroCarouselProduct = (productId: string, direction: -1 | 1) => {
    const current = [...(settingsDraft.heroCarouselProductIds || [])];
    const index = current.indexOf(productId);
    if (index === -1) return;
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= current.length) return;
    [current[index], current[targetIndex]] = [current[targetIndex], current[index]];
    setSettingsDraft({ ...settingsDraft, heroCarouselProductIds: current });
  };

  const handleSaveHeroCarouselNow = async () => {
    setBusyAction(true);
    try {
      await saveStoreSettings({
        ...settingsDraft,
        state: 'RS',
        heroCarouselProductIds: settingsDraft.heroCarouselProductIds || [],
      });
      await onRefreshCatalog();
      notify('Carrossel da imagem principal atualizado!');
    } finally {
      setBusyAction(false);
    }
  };

  // --- Not signed in or not admin ---
  if (!user || !isAdmin) {
    return (
      <div className="max-w-md mx-auto px-4 py-12 pb-28">
        <div className="bg-white border border-[#EFE6F2] rounded-3xl p-6 sm:p-8 shadow-sm space-y-6">
          <div className="text-center space-y-2">
            <div className="w-12 h-12 rounded-2xl bg-[#F4EBF9] text-[#4A0E78] flex items-center justify-center mx-auto">
              <Lock className="w-6 h-6" />
            </div>
            <h1 className="font-display text-2xl font-bold text-[#2E0B46]">
              Gestor & Painel Admin
            </h1>
            <p className="text-sm text-[#5C4B68]">
              Área restrita ao proprietário e gerentes autorizados do {catalog.settings.storeName}.
            </p>
          </div>

          {user && !isAdmin && (
            <div className="p-4 rounded-2xl bg-[#FFF1F2] border border-[#FECDD3] space-y-2.5">
              <p className="text-xs font-bold text-[#BE123C]">
                {!user.emailVerified
                  ? `Verificação pendente para ${user.email}`
                  : `Acesso negado para ${user.email}`}
              </p>
              <p className="text-xs text-[#881337]">
                {!user.emailVerified
                  ? 'Seu e-mail precisa estar verificado para liberar o acesso administrativo. Envie o link de verificação abaixo e confirme na sua caixa de entrada.'
                  : 'Esta conta não está cadastrada como proprietária ou gerente ativa da loja.'}
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-1">
                {!user.emailVerified && (
                  <>
                    <button
                      type="button"
                      disabled={authLoading}
                      onClick={async () => {
                        setAuthError('');
                        setAuthInfo('');
                        setAuthLoading(true);
                        try {
                          await sendVerificationEmail(user);
                          setAuthInfo(`E-mail de verificação enviado para ${user.email}. Confirme o link e clique em "Já verifiquei".`);
                        } catch {
                          setAuthError('Não foi possível enviar o e-mail de verificação agora.');
                        } finally {
                          setAuthLoading(false);
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#4A0E78] text-white text-xs font-bold"
                    >
                      Enviar verificação
                    </button>
                    {onRefreshAccess && (
                      <button
                        type="button"
                        disabled={authLoading}
                        onClick={() => void onRefreshAccess()}
                        className="px-3 py-1.5 rounded-lg border border-[#4A0E78] text-[#4A0E78] text-xs font-bold bg-white"
                      >
                        Já verifiquei
                      </button>
                    )}
                  </>
                )}
                <button
                  type="button"
                  onClick={() => void logOut()}
                  className="text-xs font-bold text-[#4A0E78] underline"
                >
                  Sair desta conta
                </button>
              </div>
            </div>
          )}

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

          <form onSubmit={handleEmailLogin} className="space-y-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#4A3856] mb-1">
                E-mail do administrador ou gerente
              </label>
              <input
                type="email"
                required
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="email@exemplo.com"
                className="w-full h-11 px-3.5 rounded-xl border border-[#E4D5EC] text-sm focus:outline-none focus:border-[#4A0E78]"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-[#4A3856]">
                  Senha
                </label>
                <button
                  type="button"
                  onClick={() => void handlePasswordReset()}
                  className="text-[11px] font-semibold text-[#4A0E78] hover:underline"
                >
                  Definir / redefinir senha por e-mail
                </button>
              </div>
              <input
                type="password"
                required
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                placeholder="••••••••"
                className="w-full h-11 px-3.5 rounded-xl border border-[#E4D5EC] text-sm focus:outline-none focus:border-[#4A0E78]"
              />
            </div>
            <button
              type="submit"
              disabled={authLoading}
              className="w-full h-11 rounded-xl bg-[#4A0E78] hover:bg-[#5B1491] text-white text-sm font-bold transition-colors disabled:opacity-50"
            >
              {authLoading ? 'Entrando...' : 'Entrar com E-mail e Senha'}
            </button>
          </form>

          <div className="relative flex items-center justify-center">
            <span className="border-t border-[#EFE6F2] w-full" />
            <span className="bg-white px-3 text-xs text-[#8D7A9B] shrink-0">ou</span>
            <span className="border-t border-[#EFE6F2] w-full" />
          </div>

          <button
            type="button"
            onClick={handleGoogleLogin}
            disabled={authLoading}
            className="w-full h-11 rounded-xl border border-[#E4D5EC] bg-[#FAF6FC] hover:bg-[#F4EBF9] text-[#2E0B46] text-sm font-bold transition-colors"
          >
            Entrar com Google (Proprietário / Gerente)
          </button>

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

  // Live metrics (cancelled orders never compute order count or revenue)
  const activeProductsCount = catalog.products.filter((p) => p.active).length;
  const inactiveProductsCount = catalog.products.length - activeProductsCount;
  const validOrders = liveOrders.filter((o) => o.status !== 'cancelled');
  const totalOrdersRevenue = validOrders.reduce((sum, o) => sum + (Number(o.total) || 0), 0);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-28 md:pb-12 space-y-6">
      {/* Top Admin Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#EFE6F2] pb-5">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#2E0B46]">
            Gestor de Pedidos & Administração · {catalog.settings.storeName}
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm text-[#5C4B68] mt-1">
            <span>
              {catalog.settings.city
                ? `Atuando em ${catalog.settings.city} (RS)`
                : 'Cidade de atuação no RS não definida'}{' '}
              · Conectado como {user.email}
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#F4EBF9] text-[#4A0E78] text-[11px] font-bold">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>
                {adminRole === 'manager'
                  ? 'Gerente · Acesso Total'
                  : adminRole === 'owner'
                    ? 'Proprietário'
                    : 'Administrador'}
              </span>
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {!catalog.isSeededInFirestore && (
            <button
              type="button"
              disabled={busyAction}
              onClick={handleSeedCatalog}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#E11D48] text-white text-xs font-bold hover:bg-[#BE123C] transition-colors"
            >
              <Database className="w-4 h-4" />
              <span>Publicar Cardápio Inicial no Banco</span>
            </button>
          )}
          {onOpenCourierArea && (
            <button
              type="button"
              onClick={onOpenCourierArea}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#FAF6FC] border border-[#E4D5EC] text-xs font-bold text-[#4A0E78] hover:bg-[#F4EBF9]"
            >
              <Bike className="w-3.5 h-3.5 text-[#E11D48]" />
              <span>Área do Entregador</span>
            </button>
          )}
          <button
            type="button"
            onClick={onBackToStore}
            className="px-4 py-2 rounded-xl border border-[#E4D5EC] text-xs font-semibold text-[#2E0B46] hover:bg-[#FAF6FC]"
          >
            Ver Web App
          </button>
          <button
            type="button"
            onClick={() => void logOut()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#FECDD3] text-xs font-semibold text-[#BE123C] hover:bg-[#FFF1F2]"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sair</span>
          </button>
        </div>
      </div>

      {/* Metrics Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
        <div className="p-3.5 rounded-2xl bg-white border border-[#EFE6F2]">
          <p className="text-[11px] text-[#6E5B7B]">Pedidos registrados</p>
          <p className="font-display text-xl font-bold text-[#2E0B46] mt-0.5 tabular-nums">
            {validOrders.length}
          </p>
        </div>
        <div className="p-3.5 rounded-2xl bg-white border border-[#EFE6F2]">
          <p className="text-[11px] text-[#6E5B7B]">Valor dos pedidos</p>
          <p className="font-display text-lg font-bold text-[#059669] mt-0.5 tabular-nums">
            {formatCurrency(totalOrdersRevenue)}
          </p>
        </div>
        <div className="p-3.5 rounded-2xl bg-white border border-[#EFE6F2]">
          <p className="text-[11px] text-[#6E5B7B]">Produtos cadastrados</p>
          <p className="font-display text-xl font-bold text-[#2E0B46] mt-0.5 tabular-nums">
            {catalog.products.length}
          </p>
        </div>
        <div className="p-3.5 rounded-2xl bg-white border border-[#EFE6F2]">
          <p className="text-[11px] text-[#6E5B7B]">Produtos ativos</p>
          <p className="font-display text-xl font-bold text-[#4A0E78] mt-0.5 tabular-nums">
            {activeProductsCount}
          </p>
        </div>
        <div className="p-3.5 rounded-2xl bg-white border border-[#EFE6F2]">
          <p className="text-[11px] text-[#6E5B7B]">Indisponíveis</p>
          <p className="font-display text-xl font-bold text-[#E11D48] mt-0.5 tabular-nums">
            {inactiveProductsCount}
          </p>
        </div>
        <div className="p-3.5 rounded-2xl bg-white border border-[#EFE6F2]">
          <p className="text-[11px] text-[#6E5B7B]">Categorias</p>
          <p className="font-display text-xl font-bold text-[#2E0B46] mt-0.5 tabular-nums">
            {catalog.categories.length}
          </p>
        </div>
      </div>

      {statusMessage && (
        <div className="p-3.5 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] text-xs font-semibold text-[#065F46] flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {!catalog.settings.whatsappNumber && (
        <div className="p-4 rounded-2xl bg-[#FFF1F2] border border-[#FECDD3] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-[#BE123C]">
              Configure o WhatsApp da sua loja
            </p>
            <p className="text-xs text-[#881337]">
              Nenhum número foi definido ainda. Cadastre seu WhatsApp em Configurações da Loja para enviar pedidos automaticamente.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSection('settings')}
            className="px-4 py-2 rounded-xl bg-[#E11D48] text-white text-xs font-bold whitespace-nowrap self-start sm:self-auto"
          >
            Configurar agora
          </button>
        </div>
      )}

      {!catalog.settings.city.trim() && (
        <div className="p-4 rounded-2xl bg-[#FAF6FC] border border-[#D8C7E3] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-[#2E0B46]">
              Selecione a cidade de atuação do {catalog.settings.storeName} (RS)
            </p>
            <p className="text-xs text-[#5C4B68]">
              Nenhuma cidade está definida ainda. Escolha no módulo Cidade de Atuação onde o estabelecimento está operando no Rio Grande do Sul.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSection('city')}
            className="px-4 py-2 rounded-xl bg-[#4A0E78] text-white text-xs font-bold whitespace-nowrap self-start sm:self-auto"
          >
            Selecionar Cidade
          </button>
        </div>
      )}

      {globalDispatchBanner && section !== 'gestor' && (
        <div className="p-4 rounded-2xl bg-[#ECFDF5] border border-[#6EE7B7] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-[#065F46]">
            <Bike className="w-4 h-4 shrink-0" />
            <span>
              Novo pedido <strong>#{globalDispatchBanner.order.orderCode}</strong> atribuído ao entregador{' '}
              <strong>{globalDispatchBanner.courier.name}</strong>!
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {globalDispatchBanner.waHref && (
              <a
                href={globalDispatchBanner.waHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => void markOrderCourierNotified(globalDispatchBanner.order.id)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#16A34A] text-white text-xs font-bold"
              >
                <span>Enviar WhatsApp Entregador</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
            <button
              type="button"
              onClick={() => {
                setSection('gestor');
                setGlobalDispatchBanner(null);
              }}
              className="px-3 py-1.5 rounded-xl bg-white border border-[#A7F3D0] text-xs font-bold text-[#065F46]"
            >
              Ver no Gestor
            </button>
            <button
              type="button"
              onClick={() => setGlobalDispatchBanner(null)}
              aria-label="Fechar alerta"
              className="p-1 text-[#065F46]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {(
          [
            { id: 'gestor', label: 'Gestor de Pedidos (iFood)', icon: ShoppingBag },
            { id: 'couriers', label: `Entregadores (${couriers.length})`, icon: Bike },
            { id: 'city', label: 'Cidade de Atuação (RS)', icon: Compass },
            { id: 'products', label: 'Produtos', icon: Package },
            { id: 'categories', label: 'Categorias', icon: Tag },
            { id: 'toppings', label: 'Acompanhamentos', icon: Plus },
            { id: 'promotions', label: 'Promoções', icon: Percent },
            { id: 'delivery', label: 'Taxas & Bairros RS', icon: MapPin },
            { id: 'appearance', label: 'Logo, Cores & Textos', icon: Palette },
            { id: 'settings', label: 'Loja, WhatsApp & RS', icon: Settings },
            { id: 'managers', label: `Gerentes (${managers.length})`, icon: Users },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? 'bg-[#4A0E78] text-white'
                  : 'bg-[#FAF6FC] text-[#4A3856] hover:bg-[#F4EBF9]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* SECTION: IFOOD-STYLE ORDER MANAGER (kept mounted for live courier auto-dispatch) */}
      <div className={section === 'gestor' ? 'block' : 'hidden'}>
        <OrderManagerIFood
          settings={catalog.settings}
          onRefreshCatalog={onRefreshCatalog}
          onOrdersCountChange={setLiveOrders}
          onCourierDispatched={(alert) => setGlobalDispatchBanner(alert)}
        />
      </div>

      {/* SECTION: COURIERS (ENTREGADORES & DISPATCH) */}
      {section === 'couriers' && (
        <div className="space-y-5 max-w-5xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-[#2E0B46]">
                Entregadores & Despacho Automático ({couriers.length})
              </h2>
              <p className="text-xs text-[#5C4B68] mt-0.5">
                Cadastre sua equipe de entregadores. Ao chegar um novo pedido de entrega, o sistema identifica o melhor entregador disponível e gera a notificação completa para o WhatsApp dele.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
              {onOpenCourierArea && (
                <button
                  type="button"
                  onClick={onOpenCourierArea}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-[#E4D5EC] bg-white text-xs font-bold text-[#4A0E78] hover:bg-[#FAF6FC]"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Abrir Área do Entregador</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setCourierFormError('');
                  setIsNewCourier(true);
                  setCourierExtraNeighborhoods('');
                  setEditingCourier({
                    id: `cour_${Date.now()}`,
                    name: '',
                    whatsappNumber: '',
                    email: '',
                    vehicle: 'Moto',
                    plate: '',
                    city: catalog.settings.city || '',
                    assignedNeighborhoods: [],
                    active: true,
                    available: true,
                  });
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#4A0E78] text-white text-xs font-bold hover:bg-[#5B1491]"
              >
                <Plus className="w-4 h-4" />
                <span>Adicionar Entregador</span>
              </button>
            </div>
          </div>

          {/* Dispatch Automation Card */}
          <div className="p-4 rounded-2xl bg-[#FAF6FC] border border-[#E4D5EC] space-y-3">
            <p className="text-xs font-bold text-[#4A0E78]">
              Automação de Identificação & WhatsApp do Entregador
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-white border border-[#EFE6F2] cursor-pointer text-xs text-[#2E0B46]">
                <input
                  type="checkbox"
                  checked={catalog.settings.autoAssignCourier}
                  onChange={async (e) => {
                    await saveStoreSettings({
                      ...catalog.settings,
                      autoAssignCourier: e.target.checked,
                    });
                    await onRefreshCatalog();
                    notify(
                      e.target.checked
                        ? 'Identificação automática de entregador ativada!'
                        : 'Identificação automática desativada.',
                    );
                  }}
                  className="mt-0.5 accent-[#4A0E78]"
                />
                <span>
                  <strong>Definir entregador automaticamente ao receber pedido</strong>
                  <span className="block text-[11px] text-[#5C4B68] mt-0.5">
                    Prioriza entregador disponível que atende o bairro/cidade do cliente e balanceia a fila de entregas.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-white border border-[#EFE6F2] cursor-pointer text-xs text-[#2E0B46]">
                <input
                  type="checkbox"
                  checked={catalog.settings.autoOpenCourierWhatsApp}
                  onChange={async (e) => {
                    await saveStoreSettings({
                      ...catalog.settings,
                      autoOpenCourierWhatsApp: e.target.checked,
                    });
                    await onRefreshCatalog();
                    notify(
                      e.target.checked
                        ? 'Abertura automática do WhatsApp do entregador ativada!'
                        : 'Envio no WhatsApp do entregador configurado para clique no Gestor.',
                    );
                  }}
                  className="mt-0.5 accent-[#16A34A]"
                />
                <span>
                  <strong>Abrir WhatsApp do entregador automaticamente</strong>
                  <span className="block text-[11px] text-[#5C4B68] mt-0.5">
                    Tenta abrir a conversa com todas as informações do pedido assim que o entregador é definido (mantenha pop-ups liberados).
                  </span>
                </span>
              </label>
            </div>
          </div>

          {couriers.length === 0 ? (
            <div className="bg-white border border-dashed border-[#D8C2E6] rounded-2xl p-8 text-center space-y-2">
              <Bike className="w-8 h-8 text-[#4A0E78] mx-auto" />
              <h3 className="font-display text-sm font-bold text-[#2E0B46]">
                Nenhum entregador cadastrado
              </h3>
              <p className="text-xs text-[#5C4B68] max-w-md mx-auto">
                Adicione os entregadores da loja com número de WhatsApp e bairros atendidos para ativar a distribuição automática.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {couriers.map((courier) => (
                <div
                  key={courier.id}
                  className={`p-4 rounded-2xl bg-white border flex flex-col justify-between gap-3 ${
                    courier.active ? 'border-[#EFE6F2]' : 'border-[#FECDD3] opacity-75'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-display text-sm font-bold text-[#2E0B46]">
                            {courier.name}
                          </h3>
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-[#F4EBF9] text-[#4A0E78]">
                            {courier.vehicle}
                            {courier.plate ? ` · ${courier.plate}` : ''}
                          </span>
                        </div>
                        <p className="text-xs text-[#5C4B68] mt-1">
                          WhatsApp: <strong>{courier.whatsappNumber}</strong>
                        </p>
                        {courier.email && (
                          <p className="text-[11px] text-[#6E5B7B] truncate">
                            Login Área do Entregador: {courier.email}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <span
                          className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                            courier.active && courier.available
                              ? 'bg-[#ECFDF5] text-[#065F46]'
                              : !courier.active
                                ? 'bg-[#FFF1F2] text-[#BE123C]'
                                : 'bg-[#FFFBEB] text-[#B45309]'
                          }`}
                        >
                          {!courier.active
                            ? 'Desativado'
                            : courier.available
                              ? 'Disponível'
                              : 'Pausado'}
                        </span>
                      </div>
                    </div>

                    <div className="text-[11px] text-[#5C4B68]">
                      <span>
                        Cidade base: <strong>{courier.city || 'Todas do RS'}</strong>
                      </span>
                      <span className="block mt-0.5">
                        Bairros:{' '}
                        {courier.assignedNeighborhoods.length > 0
                          ? courier.assignedNeighborhoods.join(', ')
                          : 'Todos os bairros'}
                      </span>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-[#F4EBF9] flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await saveCourier({ ...courier, available: !courier.available }, false);
                        notify(
                          !courier.available
                            ? `${courier.name} agora está disponível.`
                            : `${courier.name} pausado para entregas.`,
                        );
                      }}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#4A0E78] hover:underline"
                    >
                      <Power className="w-3.5 h-3.5" />
                      <span>{courier.available ? 'Pausar fila' : 'Colocar disponível'}</span>
                    </button>

                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          setCourierFormError('');
                          setIsNewCourier(false);
                          const knownZones = new Set(
                            catalog.deliveryZones.map((z) => z.neighborhood.toLowerCase()),
                          );
                          const extras = courier.assignedNeighborhoods.filter(
                            (n) => !knownZones.has(n.toLowerCase()),
                          );
                          setCourierExtraNeighborhoods(extras.join(', '));
                          setEditingCourier(courier);
                        }}
                        className="text-xs font-bold text-[#4A0E78] hover:underline"
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await deleteCourier(courier.id);
                          notify(`Entregador ${courier.name} removido.`);
                        }}
                        className="text-xs font-bold text-[#E11D48] hover:underline"
                      >
                        Excluir
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SECTION: OPERATING CITY MODULE (RIO GRANDE DO SUL) */}
      {section === 'city' && (
        <div className="bg-white border border-[#EFE6F2] rounded-2xl p-6 space-y-6 max-w-4xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#F4EBF9] pb-4">
            <div>
              <h2 className="font-display text-lg font-bold text-[#2E0B46]">
                Módulo de Cidade de Atuação (Rio Grande do Sul)
              </h2>
              <p className="text-xs text-[#5C4B68] mt-0.5">
                Escolha em qual município do Rio Grande do Sul o {settingsDraft.storeName} está atuando agora.
              </p>
            </div>

            {settingsDraft.city ? (
              <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] text-xs font-bold text-[#065F46]">
                <MapPin className="w-4 h-4 shrink-0" />
                <span>Atuando em: {settingsDraft.city} - RS</span>
                <button
                  type="button"
                  onClick={() => setSettingsDraft({ ...settingsDraft, city: '' })}
                  title="Remover seleção"
                  className="ml-1 text-[#BE123C] hover:underline"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#FFF1F2] border border-[#FECDD3] text-xs font-bold text-[#BE123C]">
                Nenhuma cidade selecionada
              </span>
            )}
          </div>

          {/* Filter & Select RS City */}
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[#8D7A9B] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={citySearch}
                  onChange={(e) => setCitySearch(e.target.value)}
                  placeholder="Buscar município do Rio Grande do Sul..."
                  className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-[#E4D5EC] text-sm focus:outline-none focus:border-[#4A0E78]"
                />
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={customOperatingCity}
                  onChange={(e) => setCustomOperatingCity(e.target.value)}
                  placeholder="Outra cidade do RS..."
                  className="h-11 px-3.5 rounded-xl border border-[#E4D5EC] text-sm focus:outline-none focus:border-[#4A0E78]"
                />
                <button
                  type="button"
                  onClick={() => {
                    const trimmed = customOperatingCity.trim();
                    if (!trimmed) return;
                    setSettingsDraft({ ...settingsDraft, city: trimmed });
                    setCustomOperatingCity('');
                  }}
                  className="px-4 h-11 rounded-xl bg-[#F4EBF9] text-[#4A0E78] text-xs font-bold hover:bg-[#EBD9F5] whitespace-nowrap"
                >
                  Definir
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 max-h-72 overflow-y-auto p-1">
              {Array.from(
                new Set([
                  ...(settingsDraft.city ? [settingsDraft.city] : []),
                  ...DEFAULT_RS_CITIES,
                ]),
              )
                .filter(
                  (c) =>
                    !citySearch.trim() ||
                    c.toLowerCase().includes(citySearch.trim().toLowerCase()),
                )
                .map((cityName) => {
                  const isSelected =
                    settingsDraft.city.trim().toLowerCase() === cityName.toLowerCase();
                  return (
                    <button
                      key={cityName}
                      type="button"
                      onClick={() => setSettingsDraft({ ...settingsDraft, city: cityName })}
                      className={`px-3 py-2.5 rounded-xl border text-left text-xs font-semibold transition-all flex items-center justify-between gap-2 ${
                        isSelected
                          ? 'bg-[#4A0E78] border-[#4A0E78] text-white shadow-sm'
                          : 'bg-white border-[#EFE6F2] text-[#2E0B46] hover:border-[#C8B2D6] hover:bg-[#FAF6FC]'
                      }`}
                    >
                      <span className="truncate">{cityName}</span>
                      {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  );
                })}
            </div>
          </div>

          {/* Neighboring RS Cities Allowed in Checkout */}
          <div className="p-4 rounded-2xl bg-[#FAF6FC] border border-[#EFE6F2] space-y-3">
            <div>
              <h3 className="font-display text-sm font-bold text-[#2E0B46]">
                Cidades vizinhas atendidas no checkout (opcional)
              </h3>
              <p className="text-xs text-[#5C4B68]">
                A cidade de atuação selecionada acima é exibida automaticamente aos clientes. Se desejar atender municípios próximos no RS, adicione-os abaixo.
              </p>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={extraCityInput}
                onChange={(e) => setExtraCityInput(e.target.value)}
                placeholder="Ex: cidade vizinha no RS"
                className="flex-1 h-10 px-3 rounded-xl border border-[#E4D5EC] bg-white text-sm"
              />
              <button
                type="button"
                onClick={() => {
                  const trimmed = extraCityInput.trim();
                  if (!trimmed) return;
                  if (!settingsDraft.allowedCitiesRS.includes(trimmed)) {
                    setSettingsDraft({
                      ...settingsDraft,
                      allowedCitiesRS: [...settingsDraft.allowedCitiesRS, trimmed],
                    });
                  }
                  setExtraCityInput('');
                }}
                className="px-4 h-10 rounded-xl bg-[#4A0E78] text-white text-xs font-bold whitespace-nowrap"
              >
                Adicionar Cidade
              </button>
            </div>

            {settingsDraft.allowedCitiesRS.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {settingsDraft.allowedCitiesRS.map((c) => (
                  <span
                    key={c}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white border border-[#E4D5EC] text-xs font-semibold text-[#2E0B46]"
                  >
                    <span>{c} - RS</span>
                    <button
                      type="button"
                      onClick={() =>
                        setSettingsDraft({
                          ...settingsDraft,
                          allowedCitiesRS: settingsDraft.allowedCitiesRS.filter(
                            (item) => item !== c,
                          ),
                        })
                      }
                      aria-label={`Remover ${c}`}
                      className="text-[#E11D48] hover:text-[#BE123C]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <label className="flex items-center gap-2.5 text-xs sm:text-sm font-medium text-[#2E0B46] cursor-pointer">
            <input
              type="checkbox"
              checked={syncZonesToCity}
              onChange={(e) => setSyncZonesToCity(e.target.checked)}
              className="w-4 h-4 accent-[#4A0E78]"
            />
            <span>
              Vincular automaticamente os bairros de entrega sem cidade definida à cidade escolhida
            </span>
          </label>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              disabled={busyAction}
              onClick={() => void handleSaveOperatingCity()}
              className="px-6 h-11 rounded-xl bg-[#4A0E78] hover:bg-[#5B1491] text-white text-sm font-bold transition-colors disabled:opacity-50"
            >
              {busyAction ? 'Salvando...' : 'Salvar Cidade de Atuação'}
            </button>
          </div>
        </div>
      )}

      {/* SECTION: PRODUCTS */}
      {section === 'products' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-[#2E0B46]">
              Gerenciar Produtos ({catalog.products.length})
            </h2>
            <button
              type="button"
              onClick={() => {
                setIsNewProduct(true);
                setEditingProductInCarousel(false);
                setEditingProduct({
                  id: `prod_${Date.now()}`,
                  categoryId: catalog.categories[0]?.id || 'cat_tradicional',
                  name: '',
                  description: '',
                  imageUrl: '',
                  basePrice: 0,
                  promoPrice: null,
                  promoTag: null,
                  isBestSeller: false,
                  isFeaturedCombo: false,
                  isSuggestion: false,
                  active: true,
                  allowCustomization: true,
                  freeToppingsLimit: 3,
                  sizes: DEFAULT_SIZES,
                  trackStock: false,
                  stockQuantity: 0,
                  sortOrder: catalog.products.length + 1,
                });
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#4A0E78] text-white text-xs font-bold hover:bg-[#5B1491]"
            >
              <Plus className="w-4 h-4" />
              <span>Novo Produto</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {catalog.products.map((prod) => {
              const catName =
                catalog.categories.find((c) => c.id === prod.categoryId)?.name || 'Categoria';
              const isOutOfStock = prod.trackStock && prod.stockQuantity <= 0;
              return (
                <div
                  key={prod.id}
                  className={`p-4 rounded-2xl border bg-white flex flex-col justify-between gap-3 ${
                    prod.active ? 'border-[#EFE6F2]' : 'border-[#FECDD3] opacity-75'
                  }`}
                >
                  <div className="flex gap-3">
                    <SafeImage
                      src={prod.imageUrl}
                      alt={prod.name}
                      className="w-20 h-20 rounded-xl object-cover shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] font-medium text-[#7A6589] truncate">
                          {catName} · {prod.active ? 'Ativo' : 'Indisponível'}
                        </p>
                        {(catalog.settings.heroCarouselProductIds || []).includes(prod.id) && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-[#F4EBF9] text-[#4A0E78] shrink-0">
                            No carrossel
                          </span>
                        )}
                      </div>
                      <h3 className="font-display text-sm font-bold text-[#2E0B46] truncate">
                        {prod.name}
                      </h3>
                      <p className="text-xs font-bold text-[#4A0E78] mt-1 tabular-nums">
                        Base {formatCurrency(prod.basePrice)}
                        {prod.promoPrice !== null && (
                          <span className="text-[#E11D48] ml-2">
                            Promo {formatCurrency(prod.promoPrice)}
                          </span>
                        )}
                      </p>
                      <div className="mt-1.5 flex items-center justify-between gap-2">
                        {prod.trackStock ? (
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`text-[11px] font-bold px-2 py-0.5 rounded-md tabular-nums ${
                                isOutOfStock
                                  ? 'bg-[#FEF2F2] text-[#B91C1C]'
                                  : prod.stockQuantity <= 5
                                    ? 'bg-[#FFFBEB] text-[#B45309]'
                                    : 'bg-[#ECFDF5] text-[#065F46]'
                              }`}
                            >
                              {isOutOfStock
                                ? 'Esgotado (0 un.)'
                                : `Estoque: ${prod.stockQuantity} un.`}
                            </span>
                            <button
                              type="button"
                              disabled={prod.stockQuantity <= 0}
                              onClick={async () => {
                                await saveProduct(
                                  { ...prod, stockQuantity: Math.max(0, prod.stockQuantity - 1) },
                                  false,
                                );
                                await onRefreshCatalog();
                              }}
                              aria-label={`Diminuir estoque de ${prod.name}`}
                              className="w-6 h-6 rounded-md border border-[#E4D5EC] flex items-center justify-center text-[#4A0E78] hover:bg-[#FAF6FC] disabled:opacity-40"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await saveProduct(
                                  { ...prod, stockQuantity: prod.stockQuantity + 1 },
                                  false,
                                );
                                await onRefreshCatalog();
                              }}
                              aria-label={`Aumentar estoque de ${prod.name}`}
                              className="w-6 h-6 rounded-md border border-[#E4D5EC] flex items-center justify-center text-[#4A0E78] hover:bg-[#FAF6FC]"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-[#7A6589]">
                            Estoque: Ilimitado
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-[#F4EBF9]">
                    <button
                      type="button"
                      onClick={async () => {
                        await saveProduct({ ...prod, active: !prod.active }, false);
                        await onRefreshCatalog();
                        notify(
                          prod.active ? 'Produto desativado.' : 'Produto ativado no cardápio.',
                        );
                      }}
                      className="text-xs font-semibold text-[#5C4B68] hover:text-[#2E0B46]"
                    >
                      {prod.active ? 'Desativar' : 'Ativar'}
                    </button>

                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          setIsNewProduct(false);
                          setEditingProductInCarousel(
                            (catalog.settings.heroCarouselProductIds || []).includes(prod.id),
                          );
                          setEditingProduct(prod);
                        }}
                        className="inline-flex items-center gap-1 text-xs font-bold text-[#4A0E78] hover:underline"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                        <span>Editar</span>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await deleteProduct(prod.id);
                          if ((catalog.settings.heroCarouselProductIds || []).includes(prod.id)) {
                            await saveStoreSettings({
                              ...catalog.settings,
                              heroCarouselProductIds: (
                                catalog.settings.heroCarouselProductIds || []
                              ).filter((id) => id !== prod.id),
                            });
                          }
                          await onRefreshCatalog();
                          notify('Produto excluído.');
                        }}
                        className="inline-flex items-center gap-1 text-xs font-bold text-[#E11D48] hover:underline"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Excluir</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SECTION: CATEGORIES */}
      {section === 'categories' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-[#2E0B46]">
              Gerenciar Categorias ({catalog.categories.length})
            </h2>
            <button
              type="button"
              onClick={() => {
                setIsNewCategory(true);
                setEditingCategory({
                  id: `cat_${Date.now()}`,
                  name: '',
                  slug: '',
                  description: '',
                  imageUrl: '',
                  active: true,
                  sortOrder: catalog.categories.length + 1,
                });
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#4A0E78] text-white text-xs font-bold hover:bg-[#5B1491]"
            >
              <Plus className="w-4 h-4" />
              <span>Nova Categoria</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {catalog.categories.map((cat) => (
              <div
                key={cat.id}
                className="p-4 rounded-2xl bg-white border border-[#EFE6F2] flex items-center justify-between gap-4"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <SafeImage
                    src={cat.imageUrl}
                    alt={cat.name}
                    className="w-16 h-16 rounded-xl object-cover shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-[#7A6589]">
                      Ordem {cat.sortOrder} · {cat.active ? 'Ativa' : 'Inativa'}
                    </p>
                    <h3 className="font-display text-sm font-bold text-[#2E0B46] truncate">
                      {cat.name}
                    </h3>
                    <p className="text-xs text-[#5C4B68] line-clamp-1">{cat.description}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setIsNewCategory(false);
                      setEditingCategory(cat);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[#FAF6FC] text-xs font-bold text-[#4A0E78]"
                  >
                    Editar
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await deleteCategory(cat.id);
                      await onRefreshCatalog();
                      notify('Categoria excluída.');
                    }}
                    className="p-2 rounded-lg text-[#E11D48] hover:bg-[#FFF1F2]"
                    aria-label="Excluir categoria"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SECTION: TOPPINGS */}
      {section === 'toppings' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-[#2E0B46]">
              Acompanhamentos e Adicionais ({catalog.toppings.length})
            </h2>
            <button
              type="button"
              onClick={() => {
                setIsNewTopping(true);
                setEditingTopping({
                  id: `top_${Date.now()}`,
                  name: '',
                  group: 'free_base',
                  extraPrice: 0,
                  active: true,
                  sortOrder: catalog.toppings.length + 1,
                });
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#4A0E78] text-white text-xs font-bold hover:bg-[#5B1491]"
            >
              <Plus className="w-4 h-4" />
              <span>Novo Ingrediente</span>
            </button>
          </div>

          <div className="bg-white border border-[#EFE6F2] rounded-2xl divide-y divide-[#F4EBF9]">
            {catalog.toppings.map((top) => (
              <div
                key={top.id}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm text-[#2E0B46]">{top.name}</span>
                    <span className="text-xs text-[#7A6589]">
                      ·{' '}
                      {top.group === 'free_base'
                        ? 'Acompanhamento (Grátis até o limite)'
                        : top.group === 'fruit'
                          ? 'Fruta fresca (Grátis até o limite)'
                          : 'Adicional Premium (Sempre cobrado)'}
                    </span>
                  </div>
                  <p className="text-xs text-[#5C4B68] mt-0.5 tabular-nums">
                    Valor adicional: {formatCurrency(top.extraPrice)} ·{' '}
                    {top.active ? 'Ativo' : 'Indisponível'}
                  </p>
                </div>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={async () => {
                      await saveTopping({ ...top, active: !top.active }, false);
                      await onRefreshCatalog();
                    }}
                    className="text-xs font-semibold text-[#5C4B68] hover:text-[#2E0B46]"
                  >
                    {top.active ? 'Desativar' : 'Ativar'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsNewTopping(false);
                      setEditingTopping(top);
                    }}
                    className="text-xs font-bold text-[#4A0E78] hover:underline"
                  >
                    Editar
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await deleteTopping(top.id);
                      await onRefreshCatalog();
                      notify('Ingrediente removido.');
                    }}
                    className="text-xs font-bold text-[#E11D48] hover:underline"
                  >
                    Excluir
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SECTION: PROMOTIONS */}
      {section === 'promotions' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-[#2E0B46]">
              Promoções e Cupons ({catalog.promotions.length})
            </h2>
            <button
              type="button"
              onClick={() => {
                setIsNewPromo(true);
                setEditingPromo({
                  id: `promo_${Date.now()}`,
                  title: '',
                  description: '',
                  discountType: 'percentage',
                  discountValue: 0,
                  productId: null,
                  couponCode: null,
                  expiresAt: null,
                  active: true,
                });
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#4A0E78] text-white text-xs font-bold hover:bg-[#5B1491]"
            >
              <Plus className="w-4 h-4" />
              <span>Nova Promoção</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {catalog.promotions.map((promo) => (
              <div
                key={promo.id}
                className="p-4 rounded-2xl bg-white border border-[#EFE6F2] space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-display text-base font-bold text-[#2E0B46]">
                      {promo.title}
                    </h3>
                    <p className="text-xs text-[#5C4B68] mt-0.5">{promo.description}</p>
                  </div>
                  <span className="text-xs font-bold text-[#E11D48] tabular-nums shrink-0">
                    {promo.discountType === 'percentage'
                      ? `${promo.discountValue}% OFF`
                      : formatCurrency(promo.discountValue)}
                  </span>
                </div>
                <div className="text-xs text-[#7A6589] flex flex-wrap gap-3">
                  {promo.couponCode && <span>Cupom: {promo.couponCode}</span>}
                  {promo.expiresAt && <span>Validade: {promo.expiresAt}</span>}
                  <span>Status: {promo.active ? 'Ativa' : 'Inativa'}</span>
                </div>
                <div className="pt-2 border-t border-[#F4EBF9] flex justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setIsNewPromo(false);
                      setEditingPromo(promo);
                    }}
                    className="text-xs font-bold text-[#4A0E78]"
                  >
                    Editar
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await deletePromotion(promo.id);
                      await onRefreshCatalog();
                      notify('Promoção excluída.');
                    }}
                    className="text-xs font-bold text-[#E11D48]"
                  >
                    Excluir
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SECTION: DELIVERY ZONES (RS) */}
      {section === 'delivery' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-[#2E0B46]">
              Taxas de Entrega por Bairro — RS ({catalog.deliveryZones.length})
            </h2>
            <button
              type="button"
              onClick={() => {
                setIsNewZone(true);
                setEditingZone({
                  id: `zone_${Date.now()}`,
                  neighborhood: '',
                  city: settingsDraft.city || '',
                  fee: 0,
                  estimatedTime: '',
                  available: true,
                });
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#4A0E78] text-white text-xs font-bold hover:bg-[#5B1491]"
            >
              <Plus className="w-4 h-4" />
              <span>Novo Bairro (RS)</span>
            </button>
          </div>

          {catalog.deliveryZones.length === 0 ? (
            <div className="bg-white border border-dashed border-[#D8C2E6] rounded-2xl p-8 text-center space-y-2">
              <MapPin className="w-8 h-8 text-[#4A0E78] mx-auto" />
              <h3 className="font-display text-sm font-bold text-[#2E0B46]">
                Nenhum bairro cadastrado
              </h3>
              <p className="text-xs text-[#5C4B68] max-w-md mx-auto">
                Cadastre os bairros atendidos e os respectivos valores de entrega para que os
                clientes visualizem e calculem a taxa automaticamente no checkout.
              </p>
            </div>
          ) : (
            <div className="bg-white border border-[#EFE6F2] rounded-2xl divide-y divide-[#F4EBF9]">
              {catalog.deliveryZones.map((zone) => (
                <div
                  key={zone.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div>
                    <p className="font-bold text-sm text-[#2E0B46]">
                      {zone.neighborhood} ·{' '}
                      {zone.city
                        ? `${zone.city}/RS`
                        : catalog.settings.city
                          ? `${catalog.settings.city}/RS`
                          : 'Cidade de atuação (RS)'}
                    </p>
                    <p className="text-xs text-[#5C4B68] tabular-nums">
                      Taxa: {formatCurrency(zone.fee)} · Prazo: {zone.estimatedTime} ·{' '}
                      {zone.available ? 'Entrega ativa' : 'Indisponível'}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setIsNewZone(false);
                        setEditingZone(zone);
                      }}
                      className="text-xs font-bold text-[#4A0E78]"
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteDeliveryZone(zone.id);
                        await onRefreshCatalog();
                        notify('Bairro removido.');
                      }}
                      className="text-xs font-bold text-[#E11D48]"
                    >
                      Excluir
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SECTION: APPEARANCE, LOGO, COLORS & ALL COPY */}
      {section === 'appearance' && (
        <form
          onSubmit={handleSaveSettingsDraft}
          className="bg-white border border-[#EFE6F2] rounded-2xl p-6 space-y-6 max-w-4xl"
        >
          <div>
            <h2 className="font-display text-lg font-bold text-[#2E0B46]">
              Logo, Cores, Banner e Textos do Web App
            </h2>
            <p className="text-xs text-[#5C4B68] mt-0.5">
              Personalize todos os detalhes visuais, logotipo, paleta de cores e títulos do site.
            </p>
          </div>

          {/* Logo & Name */}
          <div className="p-4 rounded-2xl bg-[#FAF6FC] border border-[#EFE6F2] space-y-4">
            <h3 className="font-display text-sm font-bold text-[#2E0B46]">
              Logotipo e Identidade da Marca
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#5C4B68] mb-1">
                  Nome do Web App / Loja
                </label>
                <input
                  type="text"
                  required
                  value={settingsDraft.storeName}
                  onChange={(e) =>
                    setSettingsDraft({ ...settingsDraft, storeName: e.target.value })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] bg-white text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5C4B68] mb-1">
                  Subtítulo / Tagline
                </label>
                <input
                  type="text"
                  value={settingsDraft.storeTagline}
                  onChange={(e) =>
                    setSettingsDraft({ ...settingsDraft, storeTagline: e.target.value })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] bg-white text-sm"
                />
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-semibold text-[#5C4B68]">
                Logotipo (URL ou envie um arquivo de imagem)
              </label>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  value={settingsDraft.logoUrl}
                  onChange={(e) =>
                    setSettingsDraft({ ...settingsDraft, logoUrl: e.target.value })
                  }
                  placeholder="Cole uma URL ou deixe vazio para usar o emblema vetorial"
                  className="flex-1 h-10 px-3 rounded-xl border border-[#E4D5EC] bg-white text-sm"
                />
                <label className="inline-flex items-center justify-center gap-2 px-4 h-10 rounded-xl bg-[#4A0E78] text-white text-xs font-bold cursor-pointer hover:bg-[#5B1491] shrink-0">
                  <Upload className="w-4 h-4" />
                  <span>Enviar Logo</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) =>
                      void handleImageFileUpload(
                        e.target.files?.[0],
                        (dataUrl) => setSettingsDraft({ ...settingsDraft, logoUrl: dataUrl }),
                        320,
                      )
                    }
                  />
                </label>
                {settingsDraft.logoUrl && (
                  <button
                    type="button"
                    onClick={() => setSettingsDraft({ ...settingsDraft, logoUrl: '' })}
                    className="px-3 h-10 rounded-xl border border-[#FECDD3] text-xs font-bold text-[#BE123C] bg-white"
                  >
                    Usar Padrão
                  </button>
                )}
              </div>
            </div>

            {/* Brand Colors */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
              {(
                [
                  { key: 'primaryColor', label: 'Roxo Principal' },
                  { key: 'darkColor', label: 'Roxo Escuro' },
                  { key: 'accentColor', label: 'Rosa Morango' },
                  { key: 'surfaceColor', label: 'Fundo Suave' },
                ] as const
              ).map((c) => (
                <div key={c.key}>
                  <label className="block text-xs font-semibold text-[#5C4B68] mb-1">
                    {c.label}
                  </label>
                  <div className="flex items-center gap-2 bg-white border border-[#E4D5EC] rounded-xl p-1.5">
                    <input
                      type="color"
                      value={settingsDraft[c.key]}
                      onChange={(e) =>
                        setSettingsDraft({ ...settingsDraft, [c.key]: e.target.value })
                      }
                      className="w-8 h-8 rounded-lg cursor-pointer border-0 bg-transparent"
                    />
                    <input
                      type="text"
                      value={settingsDraft[c.key]}
                      onChange={(e) =>
                        setSettingsDraft({ ...settingsDraft, [c.key]: e.target.value })
                      }
                      className="w-full text-xs font-mono uppercase focus:outline-none"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Hero Banner & Texts */}
          <div className="space-y-4">
            <h3 className="font-display text-sm font-bold text-[#2E0B46]">
              Banner Principal e Textos da Capa
            </h3>
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-[#5C4B68]">
                Foto do Banner Principal (URL ou envio de arquivo)
              </label>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  value={settingsDraft.heroBannerUrl}
                  onChange={(e) =>
                    setSettingsDraft({ ...settingsDraft, heroBannerUrl: e.target.value })
                  }
                  placeholder="Cole a URL da imagem ou clique em Enviar Foto"
                  className="flex-1 h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm"
                />
                <label className="inline-flex items-center justify-center gap-2 px-4 h-10 rounded-xl bg-[#4A0E78] text-white text-xs font-bold cursor-pointer hover:bg-[#5B1491] shrink-0">
                  <Upload className="w-4 h-4" />
                  <span>Enviar Foto</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) =>
                      void handleImageFileUpload(
                        e.target.files?.[0],
                        (dataUrl) =>
                          setSettingsDraft({ ...settingsDraft, heroBannerUrl: dataUrl }),
                        1100,
                      )
                    }
                  />
                </label>
                {settingsDraft.heroBannerUrl && (
                  <button
                    type="button"
                    onClick={() =>
                      setSettingsDraft({ ...settingsDraft, heroBannerUrl: '' })
                    }
                    className="px-3 h-10 rounded-xl border border-[#FECDD3] text-xs font-bold text-[#BE123C] bg-white"
                  >
                    Remover
                  </button>
                )}
              </div>
            </div>

            {/* Hero Carousel Product Selector */}
            <div className="p-4 rounded-2xl bg-[#FAF6FC] border border-[#E4D5EC] space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <Images className="w-4 h-4 text-[#4A0E78]" />
                    <h4 className="font-display text-sm font-bold text-[#2E0B46]">
                      Carrossel da Imagem Principal (Produtos Selecionados)
                    </h4>
                  </div>
                  <p className="text-xs text-[#5C4B68] mt-0.5">
                    Escolha abaixo os produtos cadastrados que vão ficar girando automaticamente na imagem principal da loja. Se nenhum produto estiver selecionado, será exibida a foto estática acima.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="px-2.5 py-1 rounded-lg bg-white border border-[#E4D5EC] text-xs font-bold text-[#4A0E78] tabular-nums">
                    {(settingsDraft.heroCarouselProductIds || []).length} selecionado(s)
                  </span>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void handleSaveHeroCarouselNow()}
                    className="px-3.5 h-9 rounded-xl bg-[#4A0E78] hover:bg-[#5B1491] text-white text-xs font-bold transition-colors disabled:opacity-50"
                  >
                    {busyAction ? 'Salvando...' : 'Salvar Carrossel'}
                  </button>
                </div>
              </div>

              {/* Selected Slides Order */}
              {(settingsDraft.heroCarouselProductIds || []).length > 0 ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold text-[#2E0B46]">
                      Ordem de exibição no carrossel:
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        setSettingsDraft({ ...settingsDraft, heroCarouselProductIds: [] })
                      }
                      className="text-xs font-bold text-[#E11D48] hover:underline"
                    >
                      Limpar seleção
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {(settingsDraft.heroCarouselProductIds || []).map((pid, idx, arr) => {
                      const prod = catalog.products.find((p) => p.id === pid);
                      const hasPhoto = Boolean(prod && sanitizeImageUrl(prod.imageUrl, '') !== '');
                      return (
                        <div
                          key={pid}
                          className="flex items-center justify-between gap-2.5 p-2 rounded-xl bg-white border border-[#E4D5EC]"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="w-6 h-6 rounded-lg bg-[#4A0E78] text-white text-[11px] font-bold flex items-center justify-center shrink-0 tabular-nums">
                              {idx + 1}
                            </span>
                            {prod ? (
                              <SafeImage
                                src={prod.imageUrl}
                                alt={prod.name}
                                className="w-10 h-10 rounded-lg object-cover shrink-0"
                              />
                            ) : (
                              <div className="w-10 h-10 rounded-lg bg-[#FAF6FC] shrink-0" />
                            )}
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-[#2E0B46] truncate">
                                {prod ? prod.name : 'Produto removido'}
                              </p>
                              <p className="text-[11px] text-[#5C4B68]">
                                {!prod
                                  ? 'Será ignorado'
                                  : !prod.active
                                    ? 'Produto inativo (ative para exibir)'
                                    : !hasPhoto
                                      ? 'Sem foto cadastrada'
                                      : formatCurrency(getEffectiveBasePrice(prod))}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveHeroCarouselProduct(pid, -1)}
                              aria-label="Mover para cima"
                              className="w-7 h-7 rounded-lg border border-[#E4D5EC] flex items-center justify-center text-[#4A0E78] hover:bg-[#FAF6FC] disabled:opacity-35"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === arr.length - 1}
                              onClick={() => moveHeroCarouselProduct(pid, 1)}
                              aria-label="Mover para baixo"
                              className="w-7 h-7 rounded-lg border border-[#E4D5EC] flex items-center justify-center text-[#4A0E78] hover:bg-[#FAF6FC] disabled:opacity-35"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleProductInHeroCarousel(pid)}
                              aria-label="Remover do carrossel"
                              className="w-7 h-7 rounded-lg border border-[#FECDD3] flex items-center justify-center text-[#E11D48] hover:bg-[#FFF1F2]"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="p-3 rounded-xl border border-dashed border-[#D8C2E6] bg-white/70 text-xs text-[#5C4B68]">
                  Nenhum produto selecionado no momento. Clique nos produtos abaixo para montar o carrossel da imagem principal.
                </div>
              )}

              {/* Search & Picker Grid of Registered Products */}
              <div className="space-y-2.5 pt-1">
                <div className="relative">
                  <Search className="w-4 h-4 text-[#8D7A9B] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={carouselProductSearch}
                    onChange={(e) => setCarouselProductSearch(e.target.value)}
                    placeholder="Filtrar produtos cadastrados para adicionar ao carrossel..."
                    className="w-full h-9 pl-9 pr-3 rounded-xl border border-[#E4D5EC] bg-white text-xs text-[#2E0B46] focus:outline-none focus:border-[#4A0E78]"
                  />
                </div>

                {catalog.products.length === 0 ? (
                  <p className="text-xs text-[#5C4B68]">
                    Nenhum produto cadastrado ainda. Cadastre produtos na aba Produtos.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-64 overflow-y-auto pr-1">
                    {catalog.products
                      .filter(
                        (p) =>
                          !carouselProductSearch.trim() ||
                          p.name
                            .toLowerCase()
                            .includes(carouselProductSearch.trim().toLowerCase()),
                      )
                      .map((prod) => {
                        const isSelected = (settingsDraft.heroCarouselProductIds || []).includes(
                          prod.id,
                        );
                        const hasPhoto = sanitizeImageUrl(prod.imageUrl, '') !== '';
                        return (
                          <button
                            key={prod.id}
                            type="button"
                            onClick={() => toggleProductInHeroCarousel(prod.id)}
                            className={`p-2 rounded-xl border text-left transition-all flex items-center gap-2.5 ${
                              isSelected
                                ? 'bg-[#F4EBF9] border-[#4A0E78] shadow-sm'
                                : 'bg-white border-[#EFE6F2] hover:border-[#C8B2D6]'
                            }`}
                          >
                            <SafeImage
                              src={prod.imageUrl}
                              alt={prod.name}
                              className="w-11 h-11 rounded-lg object-cover shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-bold text-[#2E0B46] truncate">
                                {prod.name}
                              </p>
                              <p className="text-[11px] text-[#5C4B68] truncate tabular-nums">
                                {formatCurrency(getEffectiveBasePrice(prod))}
                                {!prod.active && ' · Inativo'}
                                {!hasPhoto && ' · Sem foto'}
                              </p>
                            </div>
                            <span
                              className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                                isSelected
                                  ? 'bg-[#4A0E78] border-[#4A0E78] text-white'
                                  : 'bg-white border-[#D8C2E6] text-transparent'
                              }`}
                            >
                              <Check className="w-3.5 h-3.5" />
                            </span>
                          </button>
                        );
                      })}
                  </div>
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#5C4B68] mb-1">
                Título Principal do Banner
              </label>
              <input
                type="text"
                required
                value={settingsDraft.heroTitle}
                onChange={(e) =>
                  setSettingsDraft({ ...settingsDraft, heroTitle: e.target.value })
                }
                className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#5C4B68] mb-1">
                Subtítulo do Banner
              </label>
              <textarea
                rows={2}
                value={settingsDraft.heroSubtitle}
                onChange={(e) =>
                  setSettingsDraft({ ...settingsDraft, heroSubtitle: e.target.value })
                }
                className="w-full p-3 rounded-xl border border-[#E4D5EC] text-sm"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#5C4B68] mb-1">
                  Texto do Botão Principal
                </label>
                <input
                  type="text"
                  value={settingsDraft.heroPrimaryCta}
                  onChange={(e) =>
                    setSettingsDraft({ ...settingsDraft, heroPrimaryCta: e.target.value })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5C4B68] mb-1">
                  Texto do Botão Secundário
                </label>
                <input
                  type="text"
                  value={settingsDraft.heroSecondaryCta}
                  onChange={(e) =>
                    setSettingsDraft({
                      ...settingsDraft,
                      heroSecondaryCta: e.target.value,
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm"
                />
              </div>
            </div>
          </div>

          {/* Section Headings & Footer */}
          <div className="space-y-4">
            <h3 className="font-display text-sm font-bold text-[#2E0B46]">
              Títulos das Seções e Rodapé
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#5C4B68] mb-1">
                  Seção Categorias
                </label>
                <input
                  type="text"
                  value={settingsDraft.sectionCategoriesTitle}
                  onChange={(e) =>
                    setSettingsDraft({
                      ...settingsDraft,
                      sectionCategoriesTitle: e.target.value,
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5C4B68] mb-1">
                  Seção Mais Vendidos
                </label>
                <input
                  type="text"
                  value={settingsDraft.sectionBestSellersTitle}
                  onChange={(e) =>
                    setSettingsDraft({
                      ...settingsDraft,
                      sectionBestSellersTitle: e.target.value,
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5C4B68] mb-1">
                  Seção Combos
                </label>
                <input
                  type="text"
                  value={settingsDraft.sectionCombosTitle}
                  onChange={(e) =>
                    setSettingsDraft({
                      ...settingsDraft,
                      sectionCombosTitle: e.target.value,
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5C4B68] mb-1">
                  Seção Sugestões
                </label>
                <input
                  type="text"
                  value={settingsDraft.sectionSuggestionsTitle}
                  onChange={(e) =>
                    setSettingsDraft({
                      ...settingsDraft,
                      sectionSuggestionsTitle: e.target.value,
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5C4B68] mb-1">
                  Seção Sobre a Loja
                </label>
                <input
                  type="text"
                  value={settingsDraft.sectionAboutTitle}
                  onChange={(e) =>
                    setSettingsDraft({
                      ...settingsDraft,
                      sectionAboutTitle: e.target.value,
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5C4B68] mb-1">
                  Texto do Rodapé
                </label>
                <input
                  type="text"
                  value={settingsDraft.footerText}
                  onChange={(e) =>
                    setSettingsDraft({ ...settingsDraft, footerText: e.target.value })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm"
                />
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={busyAction}
            className="px-6 h-11 rounded-xl bg-[#4A0E78] hover:bg-[#5B1491] text-white text-sm font-bold transition-colors disabled:opacity-50"
          >
            {busyAction ? 'Salvando...' : 'Salvar Identidade e Textos'}
          </button>
        </form>
      )}

      {/* SECTION: STORE SETTINGS, WHATSAPP & RIO GRANDE DO SUL */}
      {section === 'settings' && (
        <form
          onSubmit={handleSaveSettingsDraft}
          className="bg-white border border-[#EFE6F2] rounded-2xl p-6 space-y-5 max-w-3xl"
        >
          <h2 className="font-display text-lg font-bold text-[#2E0B46]">
            Configurações de Operação, WhatsApp e Rio Grande do Sul (RS)
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#5C4B68] mb-1">
                Número do WhatsApp (com DDD, ex: 5551999999999)
              </label>
              <input
                type="text"
                value={settingsDraft.whatsappNumber}
                onChange={(e) =>
                  setSettingsDraft({ ...settingsDraft, whatsappNumber: e.target.value })
                }
                placeholder="5551999999999"
                className="w-full h-11 px-3.5 rounded-xl border border-[#E4D5EC] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5C4B68] mb-1">
                Cidade de atuação (RS)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={settingsDraft.city ? `${settingsDraft.city} - RS` : 'Não definida'}
                  className="flex-1 h-11 px-3.5 rounded-xl border border-[#EFE6F2] bg-[#FAF6FC] text-sm font-semibold text-[#2E0B46]"
                />
                <button
                  type="button"
                  onClick={() => setSection('city')}
                  className="px-3.5 h-11 rounded-xl bg-[#F4EBF9] text-[#4A0E78] text-xs font-bold hover:bg-[#EBD9F5] whitespace-nowrap"
                >
                  Selecionar
                </button>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#5C4B68] mb-1">
              Endereço completo do estabelecimento (RS)
            </label>
            <input
              type="text"
              value={settingsDraft.address}
              onChange={(e) =>
                setSettingsDraft({ ...settingsDraft, address: e.target.value })
              }
              className="w-full h-11 px-3.5 rounded-xl border border-[#E4D5EC] text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#5C4B68] mb-1">
              Cidades atendidas no Rio Grande do Sul (separadas por vírgula)
            </label>
            <textarea
              rows={2}
              value={citiesInput}
              onChange={(e) => setCitiesInput(e.target.value)}
              className="w-full p-3 rounded-xl border border-[#E4D5EC] text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#5C4B68] mb-1">
                Horário de funcionamento
              </label>
              <input
                type="text"
                value={settingsDraft.openingHours}
                onChange={(e) =>
                  setSettingsDraft({ ...settingsDraft, openingHours: e.target.value })
                }
                className="w-full h-11 px-3.5 rounded-xl border border-[#E4D5EC] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5C4B68] mb-1">
                Pedido mínimo (R$)
              </label>
              <input
                type="number"
                step="0.5"
                min={0}
                value={settingsDraft.minOrderValue}
                onChange={(e) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    minOrderValue: Number(e.target.value) || 0,
                  })
                }
                className="w-full h-11 px-3.5 rounded-xl border border-[#E4D5EC] text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5C4B68] mb-1">
                Tempo estimado
              </label>
              <input
                type="text"
                value={settingsDraft.estimatedDeliveryTime}
                onChange={(e) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    estimatedDeliveryTime: e.target.value,
                  })
                }
                className="w-full h-11 px-3.5 rounded-xl border border-[#E4D5EC] text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#5C4B68] mb-1">
              Mensagem de boas-vindas
            </label>
            <textarea
              rows={2}
              value={settingsDraft.welcomeMessage}
              onChange={(e) =>
                setSettingsDraft({ ...settingsDraft, welcomeMessage: e.target.value })
              }
              className="w-full p-3 rounded-xl border border-[#E4D5EC] text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#5C4B68] mb-1">
                Instagram URL
              </label>
              <input
                type="text"
                value={settingsDraft.instagramUrl}
                onChange={(e) =>
                  setSettingsDraft({ ...settingsDraft, instagramUrl: e.target.value })
                }
                placeholder="https://instagram.com/..."
                className="w-full h-11 px-3.5 rounded-xl border border-[#E4D5EC] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5C4B68] mb-1">
                Facebook URL
              </label>
              <input
                type="text"
                value={settingsDraft.facebookUrl}
                onChange={(e) =>
                  setSettingsDraft({ ...settingsDraft, facebookUrl: e.target.value })
                }
                placeholder="https://facebook.com/..."
                className="w-full h-11 px-3.5 rounded-xl border border-[#E4D5EC] text-sm"
              />
            </div>
          </div>

          {/* Payment & Delivery Options */}
          <div className="p-4 rounded-2xl bg-[#FAF6FC] border border-[#EFE6F2] space-y-3">
            <p className="text-xs font-bold text-[#2E0B46]">
              Formas de pagamento aceitas
            </p>
            <div className="flex flex-wrap gap-4">
              {(['pix', 'cash', 'debit', 'credit'] as PaymentMethod[]).map((pm) => {
                const checked = settingsDraft.acceptedPaymentMethods.includes(pm);
                return (
                  <label key={pm} className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        const next = checked
                          ? settingsDraft.acceptedPaymentMethods.filter((x) => x !== pm)
                          : [...settingsDraft.acceptedPaymentMethods, pm];
                        if (next.length > 0) {
                          setSettingsDraft({
                            ...settingsDraft,
                            acceptedPaymentMethods: next,
                          });
                        }
                      }}
                    />
                    <span>{PAYMENT_LABELS[pm]}</span>
                  </label>
                );
              })}
            </div>

            <div className="flex flex-wrap gap-5 pt-2">
              <label className="flex items-center gap-2 text-xs font-semibold text-[#2E0B46] cursor-pointer">
                <input
                  type="checkbox"
                  checked={settingsDraft.allowDelivery}
                  onChange={(e) =>
                    setSettingsDraft({ ...settingsDraft, allowDelivery: e.target.checked })
                  }
                />
                <span>Aceitar Entrega (RS)</span>
              </label>
              <label className="flex items-center gap-2 text-xs font-semibold text-[#2E0B46] cursor-pointer">
                <input
                  type="checkbox"
                  checked={settingsDraft.allowPickup}
                  onChange={(e) =>
                    setSettingsDraft({ ...settingsDraft, allowPickup: e.target.checked })
                  }
                />
                <span>Aceitar Retirada na Loja</span>
              </label>
              <label className="flex items-center gap-2 text-xs font-semibold text-[#2E0B46] cursor-pointer">
                <input
                  type="checkbox"
                  checked={settingsDraft.isOpen}
                  onChange={(e) =>
                    setSettingsDraft({ ...settingsDraft, isOpen: e.target.checked })
                  }
                />
                <span>Loja aberta para pedidos</span>
              </label>
            </div>

            <div className="pt-2 border-t border-[#EFE6F2] space-y-2.5">
              <label className="flex items-start gap-2.5 text-xs font-semibold text-[#2E0B46] cursor-pointer">
                <input
                  type="checkbox"
                  checked={settingsDraft.clearCancelledOrderValues}
                  onChange={(e) =>
                    setSettingsDraft({
                      ...settingsDraft,
                      clearCancelledOrderValues: e.target.checked,
                    })
                  }
                  className="mt-0.5 accent-[#E11D48]"
                />
                <span>
                  Apagar automaticamente os valores dos pedidos quando cancelados pela loja
                  <span className="block font-normal text-[#5C4B68] mt-0.5">
                    Quando marcado, pedidos recusados ou cancelados no Gestor de Pedidos têm subtotal, entrega, desconto e total zerados automaticamente para R$ 0,00.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 text-xs font-semibold text-[#2E0B46] cursor-pointer">
                <input
                  type="checkbox"
                  checked={settingsDraft.autoAssignCourier}
                  onChange={(e) =>
                    setSettingsDraft({
                      ...settingsDraft,
                      autoAssignCourier: e.target.checked,
                    })
                  }
                  className="mt-0.5 accent-[#4A0E78]"
                />
                <span>
                  Identificar e definir entregador automaticamente quando cair pedido de entrega
                </span>
              </label>

              <label className="flex items-start gap-2.5 text-xs font-semibold text-[#2E0B46] cursor-pointer">
                <input
                  type="checkbox"
                  checked={settingsDraft.autoOpenCourierWhatsApp}
                  onChange={(e) =>
                    setSettingsDraft({
                      ...settingsDraft,
                      autoOpenCourierWhatsApp: e.target.checked,
                    })
                  }
                  className="mt-0.5 accent-[#16A34A]"
                />
                <span>
                  Tentar abrir automaticamente o WhatsApp do entregador ao atribuir pedido
                </span>
              </label>
            </div>
          </div>

          <button
            type="submit"
            disabled={busyAction}
            className="px-6 h-11 rounded-xl bg-[#4A0E78] hover:bg-[#5B1491] text-white text-sm font-bold transition-colors disabled:opacity-50"
          >
            {busyAction ? 'Salvando...' : 'Salvar Configurações'}
          </button>
        </form>
      )}

      {/* SECTION: MANAGERS (FULL ACCESS TEAM) */}
      {section === 'managers' && (
        <div className="space-y-5 max-w-4xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-[#2E0B46]">
                Gerentes com Acesso Total ({managers.length})
              </h2>
              <p className="text-xs text-[#5C4B68] mt-0.5">
                Adicione gerentes pelo e-mail da conta Google. Todo gerente ativo tem acesso completo a todas as funções do web app.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setManagerFormError('');
                setIsNewManager(true);
                setEditingManager({
                  id: '',
                  email: '',
                  name: '',
                  roleLabel: 'Gerente',
                  active: true,
                  addedByEmail: user.email || '',
                });
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#4A0E78] text-white text-xs font-bold hover:bg-[#5B1491] self-start sm:self-auto"
            >
              <UserPlus className="w-4 h-4" />
              <span>Adicionar Gerente</span>
            </button>
          </div>

          <div className="p-4 rounded-2xl bg-[#FAF6FC] border border-[#E4D5EC] space-y-1.5">
            <p className="text-xs font-bold text-[#4A0E78]">
              Como o gerente entra no sistema
            </p>
            <p className="text-xs text-[#5C4B68] leading-relaxed">
              Após cadastrar o e-mail abaixo, basta o gerente abrir <strong>Painel Admin & Gestor</strong> e clicar em <strong>Entrar com Google</strong> usando o mesmo e-mail cadastrado. Ele terá acesso imediato ao Gestor de Pedidos, cardápio, cidades/bairros, taxas, promoções, aparência e configurações.
            </p>
          </div>

          {/* Primary Owner Card */}
          <div className="p-4 rounded-2xl bg-white border border-[#EFE6F2] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#4A0E78] text-white flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <p className="text-sm font-bold text-[#2E0B46]">
                  Proprietário Principal
                </p>
                <p className="text-xs text-[#5C4B68]">
                  wesleiwilliamemprego@gmail.com
                </p>
              </div>
            </div>
            <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-[#ECFDF5] text-[#065F46] text-xs font-bold self-start sm:self-auto">
              Acesso permanente
            </span>
          </div>

          {/* Managers List */}
          {loadingManagers ? (
            <div className="p-6 rounded-2xl bg-white border border-[#EFE6F2] text-xs text-[#5C4B68]">
              Carregando equipe de gerentes...
            </div>
          ) : managers.length === 0 ? (
            <div className="bg-white border border-dashed border-[#D8C2E6] rounded-2xl p-8 text-center space-y-2">
              <Users className="w-8 h-8 text-[#4A0E78] mx-auto" />
              <h3 className="font-display text-sm font-bold text-[#2E0B46]">
                Nenhum gerente cadastrado
              </h3>
              <p className="text-xs text-[#5C4B68] max-w-md mx-auto">
                Clique em <strong>Adicionar Gerente</strong> para liberar acesso completo ao painel e ao Gestor de Pedidos para membros da sua equipe.
              </p>
            </div>
          ) : (
            <div className="bg-white border border-[#EFE6F2] rounded-2xl divide-y divide-[#F4EBF9]">
              {managers.map((mgr) => {
                const isSelf =
                  (user.email || '').trim().toLowerCase() === mgr.email.trim().toLowerCase();
                return (
                  <div
                    key={mgr.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-bold text-sm text-[#2E0B46] truncate">
                          {mgr.name}
                        </p>
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-[#F4EBF9] text-[#4A0E78]">
                          {mgr.roleLabel || 'Gerente'}
                        </span>
                        <span
                          className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                            mgr.active
                              ? 'bg-[#ECFDF5] text-[#065F46]'
                              : 'bg-[#FFF1F2] text-[#BE123C]'
                          }`}
                        >
                          {mgr.active ? 'Ativo · Acesso Total' : 'Pausado'}
                        </span>
                        {isSelf && (
                          <span className="text-[11px] font-semibold text-[#7A6589]">
                            (Você)
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#5C4B68] mt-0.5 truncate">{mgr.email}</p>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <button
                        type="button"
                        disabled={isSelf}
                        onClick={async () => {
                          await saveManager({ ...mgr, active: !mgr.active }, false);
                          await loadManagers();
                          notify(
                            mgr.active
                              ? `Acesso de ${mgr.name} pausado.`
                              : `Acesso total de ${mgr.name} reativado.`,
                          );
                        }}
                        className="text-xs font-semibold text-[#5C4B68] hover:text-[#2E0B46] disabled:opacity-40"
                      >
                        {mgr.active ? 'Pausar' : 'Ativar'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setManagerFormError('');
                          setIsNewManager(false);
                          setEditingManager(mgr);
                        }}
                        className="text-xs font-bold text-[#4A0E78] hover:underline"
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        disabled={isSelf}
                        onClick={async () => {
                          await deleteManager(mgr.id);
                          await loadManagers();
                          notify(`Gerente ${mgr.name} removido.`);
                        }}
                        className="text-xs font-bold text-[#E11D48] hover:underline disabled:opacity-40"
                      >
                        Remover
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* MODAL: PRODUCT EDITOR */}
      {editingProduct && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setEditingProduct(null)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              await saveProduct(editingProduct, isNewProduct);
              const currentIds = catalog.settings.heroCarouselProductIds || [];
              const wasInCarousel = currentIds.includes(editingProduct.id);
              if (editingProductInCarousel !== wasInCarousel) {
                const nextIds = editingProductInCarousel
                  ? [...currentIds, editingProduct.id].slice(0, 20)
                  : currentIds.filter((id) => id !== editingProduct.id);
                await saveStoreSettings({
                  ...catalog.settings,
                  heroCarouselProductIds: nextIds,
                });
              }
              await onRefreshCatalog();
              setEditingProduct(null);
              notify('Produto salvo com sucesso!');
            }}
            className="bg-white rounded-3xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
          >
            <div className="px-6 py-4 border-b border-[#EFE6F2] flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-[#2E0B46]">
                {isNewProduct ? 'Novo Produto' : 'Editar Produto'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="p-2 rounded-lg hover:bg-[#FAF6FC]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold mb-1">Nome do produto *</label>
                  <input
                    type="text"
                    required
                    value={editingProduct.name}
                    onChange={(e) =>
                      setEditingProduct({ ...editingProduct, name: e.target.value })
                    }
                    className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Categoria *</label>
                  <select
                    value={editingProduct.categoryId}
                    onChange={(e) =>
                      setEditingProduct({ ...editingProduct, categoryId: e.target.value })
                    }
                    className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] bg-white text-sm"
                  >
                    {catalog.categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">Descrição</label>
                <textarea
                  rows={2}
                  value={editingProduct.description}
                  onChange={(e) =>
                    setEditingProduct({ ...editingProduct, description: e.target.value })
                  }
                  className="w-full p-3 rounded-xl border border-[#E4D5EC] text-sm"
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Preço base (R$)</label>
                  <input
                    type="number"
                    step="0.10"
                    min={0}
                    required
                    value={editingProduct.basePrice}
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        basePrice: Number(e.target.value) || 0,
                      })
                    }
                    className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Preço promo (R$)</label>
                  <input
                    type="number"
                    step="0.10"
                    min={0}
                    value={editingProduct.promoPrice ?? ''}
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        promoPrice: e.target.value ? Number(e.target.value) : null,
                      })
                    }
                    placeholder="Opcional"
                    className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Etiqueta promo</label>
                  <input
                    type="text"
                    value={editingProduct.promoTag ?? ''}
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        promoTag: e.target.value || null,
                      })
                    }
                    placeholder="Ex: 15% OFF"
                    className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Acomp. grátis</label>
                  <input
                    type="number"
                    min={0}
                    max={20}
                    value={editingProduct.freeToppingsLimit}
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        freeToppingsLimit: Number(e.target.value) || 0,
                      })
                    }
                    className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm tabular-nums"
                  />
                </div>
              </div>

              {/* Photo URL + Upload */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold">
                  Fotografia (URL ou envio de arquivo)
                </label>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={editingProduct.imageUrl}
                    onChange={(e) =>
                      setEditingProduct({ ...editingProduct, imageUrl: e.target.value })
                    }
                    placeholder="Cole a URL da imagem ou clique em Upload"
                    className="flex-1 min-w-[180px] h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm"
                  />
                  <label className="inline-flex items-center gap-1.5 px-3.5 h-10 rounded-xl bg-[#4A0E78] text-white text-xs font-bold cursor-pointer shrink-0">
                    <Upload className="w-4 h-4" />
                    <span>Upload</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) =>
                        void handleImageFileUpload(e.target.files?.[0], (dataUrl) =>
                          setEditingProduct({ ...editingProduct, imageUrl: dataUrl }),
                        )
                      }
                    />
                  </label>
                  {editingProduct.imageUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        setEditingProduct({ ...editingProduct, imageUrl: '' })
                      }
                      className="px-3 h-10 rounded-xl border border-[#FECDD3] text-xs font-bold text-[#BE123C] bg-white"
                    >
                      Remover
                    </button>
                  )}
                </div>
              </div>

              {/* Editable Sizes */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold">
                    Tamanhos e acréscimos de preço (R$)
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setEditingProduct({
                        ...editingProduct,
                        sizes: [
                          ...editingProduct.sizes,
                          { id: `sz_${Date.now()}`, label: 'Novo tamanho', priceDelta: 0 },
                        ],
                      })
                    }
                    className="text-xs font-bold text-[#4A0E78] hover:underline"
                  >
                    + Adicionar tamanho
                  </button>
                </div>
                <div className="space-y-2">
                  {editingProduct.sizes.map((sz: ProductSize, idx: number) => (
                    <div key={sz.id} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={sz.label}
                        onChange={(e) => {
                          const updated = [...editingProduct.sizes];
                          updated[idx] = { ...sz, label: e.target.value };
                          setEditingProduct({ ...editingProduct, sizes: updated });
                        }}
                        className="flex-1 h-9 px-3 rounded-lg border border-[#E4D5EC] text-xs"
                      />
                      <input
                        type="number"
                        step="0.5"
                        min={0}
                        value={sz.priceDelta}
                        onChange={(e) => {
                          const updated = [...editingProduct.sizes];
                          updated[idx] = { ...sz, priceDelta: Number(e.target.value) || 0 };
                          setEditingProduct({ ...editingProduct, sizes: updated });
                        }}
                        className="w-24 h-9 px-3 rounded-lg border border-[#E4D5EC] text-xs tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const updated = editingProduct.sizes.filter((_, i) => i !== idx);
                          setEditingProduct({ ...editingProduct, sizes: updated });
                        }}
                        className="p-2 text-[#E11D48]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Stock Control */}
              <div className="p-4 rounded-2xl bg-[#FAF6FC] border border-[#EFE6F2] space-y-3">
                <label className="flex items-center gap-2 text-xs font-bold text-[#2E0B46] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingProduct.trackStock}
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        trackStock: e.target.checked,
                      })
                    }
                    className="w-4 h-4 accent-[#4A0E78]"
                  />
                  <span>Controlar estoque deste produto</span>
                </label>
                {editingProduct.trackStock && (
                  <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                    <div className="sm:w-48">
                      <label className="block text-xs font-semibold text-[#5C4B68] mb-1">
                        Quantidade em estoque *
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={100000}
                        required
                        value={editingProduct.stockQuantity}
                        onChange={(e) =>
                          setEditingProduct({
                            ...editingProduct,
                            stockQuantity: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                          })
                        }
                        className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] bg-white text-sm tabular-nums"
                      />
                    </div>
                    <p className="text-[11px] text-[#5C4B68] flex-1">
                      O estoque diminui automaticamente a cada pedido realizado e retorna se o pedido for cancelado pela loja. Com 0 unidades, o produto fica marcado como Esgotado no cardápio.
                    </p>
                  </div>
                )}
              </div>

              {/* Flags */}
              <div className="flex flex-wrap gap-4 pt-2">
                <label className="flex items-center gap-2 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={editingProduct.active}
                    onChange={(e) =>
                      setEditingProduct({ ...editingProduct, active: e.target.checked })
                    }
                  />
                  Ativo
                </label>
                <label className="flex items-center gap-2 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={editingProduct.allowCustomization}
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        allowCustomization: e.target.checked,
                      })
                    }
                  />
                  Permitir personalização
                </label>
                <label className="flex items-center gap-2 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={editingProduct.isBestSeller}
                    onChange={(e) =>
                      setEditingProduct({ ...editingProduct, isBestSeller: e.target.checked })
                    }
                  />
                  Mais vendido
                </label>
                <label className="flex items-center gap-2 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={editingProduct.isFeaturedCombo}
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        isFeaturedCombo: e.target.checked,
                      })
                    }
                  />
                  Combo promocional
                </label>
                <label className="flex items-center gap-2 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={editingProduct.isSuggestion}
                    onChange={(e) =>
                      setEditingProduct({ ...editingProduct, isSuggestion: e.target.checked })
                    }
                  />
                  Sugestão especial
                </label>
                <label className="flex items-center gap-2 text-xs font-semibold text-[#4A0E78]">
                  <input
                    type="checkbox"
                    checked={editingProductInCarousel}
                    onChange={(e) => setEditingProductInCarousel(e.target.checked)}
                    className="accent-[#4A0E78]"
                  />
                  Exibir no carrossel principal
                </label>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-[#EFE6F2] flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="px-4 h-10 rounded-xl border border-[#E4D5EC] text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-5 h-10 rounded-xl bg-[#4A0E78] text-white text-xs font-bold"
              >
                Salvar Produto
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: CATEGORY EDITOR */}
      {editingCategory && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setEditingCategory(null)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              await saveCategory(
                {
                  ...editingCategory,
                  slug: editingCategory.slug || slugify(editingCategory.name),
                },
                isNewCategory,
              );
              await onRefreshCatalog();
              setEditingCategory(null);
              notify('Categoria salva!');
            }}
            className="bg-white rounded-3xl max-w-lg w-full p-6 space-y-4 shadow-2xl"
          >
            <h3 className="font-display text-lg font-bold text-[#2E0B46]">
              {isNewCategory ? 'Nova Categoria' : 'Editar Categoria'}
            </h3>
            <div>
              <label className="block text-xs font-semibold mb-1">Nome *</label>
              <input
                type="text"
                required
                value={editingCategory.name}
                onChange={(e) =>
                  setEditingCategory({
                    ...editingCategory,
                    name: e.target.value,
                    slug: slugify(e.target.value),
                  })
                }
                className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Descrição</label>
              <textarea
                rows={2}
                value={editingCategory.description}
                onChange={(e) =>
                  setEditingCategory({ ...editingCategory, description: e.target.value })
                }
                className="w-full p-3 rounded-xl border border-[#E4D5EC] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Imagem (URL ou Upload)</label>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={editingCategory.imageUrl}
                  onChange={(e) =>
                    setEditingCategory({ ...editingCategory, imageUrl: e.target.value })
                  }
                  placeholder="Cole a URL da imagem ou clique em Upload"
                  className="flex-1 min-w-[180px] h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm"
                />
                <label className="inline-flex items-center gap-1.5 px-3.5 h-10 rounded-xl bg-[#4A0E78] text-white text-xs font-bold cursor-pointer shrink-0">
                  <Upload className="w-4 h-4" />
                  <span>Upload</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) =>
                      void handleImageFileUpload(e.target.files?.[0], (dataUrl) =>
                        setEditingCategory({ ...editingCategory, imageUrl: dataUrl }),
                      )
                    }
                  />
                </label>
                {editingCategory.imageUrl && (
                  <button
                    type="button"
                    onClick={() =>
                      setEditingCategory({ ...editingCategory, imageUrl: '' })
                    }
                    className="px-3 h-10 rounded-xl border border-[#FECDD3] text-xs font-bold text-[#BE123C] bg-white"
                  >
                    Remover
                  </button>
                )}
              </div>
            </div>
            <div className="flex items-center justify-between gap-4">
              <div>
                <label className="block text-xs font-semibold mb-1">Ordem</label>
                <input
                  type="number"
                  value={editingCategory.sortOrder}
                  onChange={(e) =>
                    setEditingCategory({
                      ...editingCategory,
                      sortOrder: Number(e.target.value) || 0,
                    })
                  }
                  className="w-24 h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm"
                />
              </div>
              <label className="flex items-center gap-2 text-sm font-medium mt-4">
                <input
                  type="checkbox"
                  checked={editingCategory.active}
                  onChange={(e) =>
                    setEditingCategory({ ...editingCategory, active: e.target.checked })
                  }
                />
                Categoria ativa
              </label>
            </div>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setEditingCategory(null)}
                className="px-4 h-10 rounded-xl border border-[#E4D5EC] text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-5 h-10 rounded-xl bg-[#4A0E78] text-white text-xs font-bold"
              >
                Salvar Categoria
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: TOPPING EDITOR */}
      {editingTopping && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setEditingTopping(null)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              await saveTopping(editingTopping, isNewTopping);
              await onRefreshCatalog();
              setEditingTopping(null);
              notify('Acompanhamento salvo!');
            }}
            className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl"
          >
            <h3 className="font-display text-lg font-bold text-[#2E0B46]">
              {isNewTopping ? 'Novo Ingrediente' : 'Editar Ingrediente'}
            </h3>
            <div>
              <label className="block text-xs font-semibold mb-1">Nome *</label>
              <input
                type="text"
                required
                value={editingTopping.name}
                onChange={(e) =>
                  setEditingTopping({ ...editingTopping, name: e.target.value })
                }
                className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Grupo</label>
              <select
                value={editingTopping.group}
                onChange={(e) =>
                  setEditingTopping({
                    ...editingTopping,
                    group: e.target.value as ToppingGroup,
                  })
                }
                className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] bg-white text-sm"
              >
                <option value="free_base">Acompanhamento (incluso até o limite grátis)</option>
                <option value="fruit">Fruta fresca (incluso até o limite grátis)</option>
                <option value="premium">Adicional Especial (sempre cobrado)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Valor adicional (R$)</label>
              <input
                type="number"
                step="0.10"
                min={0}
                required
                value={editingTopping.extraPrice}
                onChange={(e) =>
                  setEditingTopping({
                    ...editingTopping,
                    extraPrice: Number(e.target.value) || 0,
                  })
                }
                className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm tabular-nums"
              />
            </div>
            <label className="flex items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                checked={editingTopping.active}
                onChange={(e) =>
                  setEditingTopping({ ...editingTopping, active: e.target.checked })
                }
              />
              Disponível
            </label>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setEditingTopping(null)}
                className="px-4 h-10 rounded-xl border border-[#E4D5EC] text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-5 h-10 rounded-xl bg-[#4A0E78] text-white text-xs font-bold"
              >
                Salvar
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: PROMOTION EDITOR */}
      {editingPromo && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setEditingPromo(null)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              await savePromotion(editingPromo, isNewPromo);
              await onRefreshCatalog();
              setEditingPromo(null);
              notify('Promoção salva!');
            }}
            className="bg-white rounded-3xl max-w-lg w-full p-6 space-y-4 shadow-2xl"
          >
            <h3 className="font-display text-lg font-bold text-[#2E0B46]">
              {isNewPromo ? 'Nova Promoção' : 'Editar Promoção'}
            </h3>
            <div>
              <label className="block text-xs font-semibold mb-1">Título *</label>
              <input
                type="text"
                required
                value={editingPromo.title}
                onChange={(e) =>
                  setEditingPromo({ ...editingPromo, title: e.target.value })
                }
                className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Descrição</label>
              <textarea
                rows={2}
                value={editingPromo.description}
                onChange={(e) =>
                  setEditingPromo({ ...editingPromo, description: e.target.value })
                }
                className="w-full p-3 rounded-xl border border-[#E4D5EC] text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Tipo</label>
                <select
                  value={editingPromo.discountType}
                  onChange={(e) =>
                    setEditingPromo({
                      ...editingPromo,
                      discountType: e.target.value as DiscountType,
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] bg-white text-sm"
                >
                  <option value="percentage">Desconto percentual (%)</option>
                  <option value="fixed">Desconto em reais (R$)</option>
                  <option value="promo_price">Preço promocional</option>
                  <option value="combo">Combo especial</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Valor</label>
                <input
                  type="number"
                  step="0.10"
                  min={0}
                  value={editingPromo.discountValue}
                  onChange={(e) =>
                    setEditingPromo({
                      ...editingPromo,
                      discountValue: Number(e.target.value) || 0,
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm tabular-nums"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Cupom (opcional)</label>
                <input
                  type="text"
                  value={editingPromo.couponCode ?? ''}
                  onChange={(e) =>
                    setEditingPromo({
                      ...editingPromo,
                      couponCode: e.target.value || null,
                    })
                  }
                  placeholder="Ex: código do cupom"
                  className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm uppercase"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Validade</label>
                <input
                  type="date"
                  value={editingPromo.expiresAt ?? ''}
                  onChange={(e) =>
                    setEditingPromo({
                      ...editingPromo,
                      expiresAt: e.target.value || null,
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                checked={editingPromo.active}
                onChange={(e) =>
                  setEditingPromo({ ...editingPromo, active: e.target.checked })
                }
              />
              Promoção ativa
            </label>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setEditingPromo(null)}
                className="px-4 h-10 rounded-xl border border-[#E4D5EC] text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-5 h-10 rounded-xl bg-[#4A0E78] text-white text-xs font-bold"
              >
                Salvar Promoção
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: DELIVERY ZONE EDITOR (RS) */}
      {editingZone && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setEditingZone(null)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              await saveDeliveryZone(editingZone, isNewZone);
              await onRefreshCatalog();
              setEditingZone(null);
              notify('Bairro salvo!');
            }}
            className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl"
          >
            <h3 className="font-display text-lg font-bold text-[#2E0B46]">
              {isNewZone ? 'Novo Bairro (RS)' : 'Editar Bairro (RS)'}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Nome do bairro *</label>
                <input
                  type="text"
                  required
                  value={editingZone.neighborhood}
                  onChange={(e) =>
                    setEditingZone({ ...editingZone, neighborhood: e.target.value })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Cidade (RS)</label>
                <input
                  type="text"
                  value={editingZone.city}
                  onChange={(e) =>
                    setEditingZone({ ...editingZone, city: e.target.value })
                  }
                  placeholder={settingsDraft.city || 'Cidade de atuação'}
                  className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Taxa (R$)</label>
                <input
                  type="number"
                  step="0.50"
                  min={0}
                  required
                  value={editingZone.fee}
                  onChange={(e) =>
                    setEditingZone({ ...editingZone, fee: Number(e.target.value) || 0 })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Prazo estimado</label>
                <input
                  type="text"
                  required
                  value={editingZone.estimatedTime}
                  onChange={(e) =>
                    setEditingZone({ ...editingZone, estimatedTime: e.target.value })
                  }
                  placeholder="Ex: 30 min"
                  className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                checked={editingZone.available}
                onChange={(e) =>
                  setEditingZone({ ...editingZone, available: e.target.checked })
                }
              />
              Entrega disponível neste bairro
            </label>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setEditingZone(null)}
                className="px-4 h-10 rounded-xl border border-[#E4D5EC] text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-5 h-10 rounded-xl bg-[#4A0E78] text-white text-xs font-bold"
              >
                Salvar Bairro
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: MANAGER EDITOR */}
      {editingManager && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setEditingManager(null)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              setManagerFormError('');
              const normalizedEmail = editingManager.email.trim().toLowerCase();
              if (!normalizedEmail.includes('@') || !normalizedEmail.includes('.')) {
                setManagerFormError('Informe um e-mail válido para o gerente.');
                return;
              }
              if (normalizedEmail === 'wesleiwilliamemprego@gmail.com') {
                setManagerFormError(
                  'Este e-mail já é o proprietário principal com acesso permanente.',
                );
                return;
              }
              setBusyAction(true);
              try {
                await saveManager(
                  {
                    email: normalizedEmail,
                    name: editingManager.name.trim(),
                    roleLabel: editingManager.roleLabel.trim() || 'Gerente',
                    active: editingManager.active,
                    addedByEmail: user.email || '',
                  },
                  isNewManager,
                );
                await loadManagers();
                setEditingManager(null);
                notify('Gerente salvo com acesso total!');
              } catch {
                setManagerFormError('Não foi possível salvar o gerente. Verifique o e-mail e tente novamente.');
              } finally {
                setBusyAction(false);
              }
            }}
            className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl"
          >
            <div>
              <h3 className="font-display text-lg font-bold text-[#2E0B46]">
                {isNewManager ? 'Adicionar Gerente' : 'Editar Gerente'}
              </h3>
              <p className="text-xs text-[#5C4B68] mt-0.5">
                O gerente terá acesso completo a todas as funções do web app ao entrar com este e-mail.
              </p>
            </div>

            {managerFormError && (
              <p className="text-xs font-medium text-[#BE123C] bg-[#FFF1F2] px-3 py-2 rounded-lg">
                {managerFormError}
              </p>
            )}

            <div>
              <label className="block text-xs font-semibold mb-1">Nome do gerente *</label>
              <input
                type="text"
                required
                value={editingManager.name}
                onChange={(e) =>
                  setEditingManager({ ...editingManager, name: e.target.value })
                }
                placeholder="Nome completo"
                className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">
                E-mail (conta Google verificada) *
              </label>
              <input
                type="email"
                required
                disabled={!isNewManager}
                value={editingManager.email}
                onChange={(e) =>
                  setEditingManager({ ...editingManager, email: e.target.value })
                }
                placeholder="gerente@gmail.com"
                className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm disabled:bg-[#FAF6FC] disabled:text-[#6E5B7B]"
              />
              {!isNewManager && (
                <p className="text-[11px] text-[#7A6589] mt-1">
                  Para alterar o e-mail, remova este cadastro e adicione o novo e-mail.
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Cargo / Identificação</label>
              <input
                type="text"
                value={editingManager.roleLabel}
                onChange={(e) =>
                  setEditingManager({ ...editingManager, roleLabel: e.target.value })
                }
                placeholder="Ex: Gerente Geral"
                className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm"
              />
            </div>

            <label className="flex items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                checked={editingManager.active}
                onChange={(e) =>
                  setEditingManager({ ...editingManager, active: e.target.checked })
                }
              />
              Acesso total ativo
            </label>

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setEditingManager(null)}
                className="px-4 h-10 rounded-xl border border-[#E4D5EC] text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busyAction}
                className="px-5 h-10 rounded-xl bg-[#4A0E78] text-white text-xs font-bold disabled:opacity-50"
              >
                {busyAction ? 'Salvando...' : 'Salvar Gerente'}
              </button>
            </div>
          </form>
        </div>
      )}
      {/* MODAL: COURIER EDITOR */}
      {editingCourier && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setEditingCourier(null)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              setCourierFormError('');
              if (!editingCourier.name.trim()) {
                setCourierFormError('Informe o nome do entregador.');
                return;
              }
              if (editingCourier.whatsappNumber.replace(/\D/g, '').length < 8) {
                setCourierFormError('Informe um número de WhatsApp válido com DDD.');
                return;
              }
              const extraList = courierExtraNeighborhoods
                .split(',')
                .map((n) => n.trim())
                .filter(Boolean);
              const mergedNeighborhoods = Array.from(
                new Set([...editingCourier.assignedNeighborhoods, ...extraList]),
              );
              setBusyAction(true);
              try {
                await saveCourier(
                  {
                    ...editingCourier,
                    assignedNeighborhoods: mergedNeighborhoods,
                  },
                  isNewCourier,
                );
                setEditingCourier(null);
                notify('Entregador salvo com sucesso!');
              } catch {
                setCourierFormError('Não foi possível salvar o entregador. Verifique os campos.');
              } finally {
                setBusyAction(false);
              }
            }}
            className="bg-white rounded-3xl max-w-lg w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
          >
            <div className="px-6 py-4 border-b border-[#EFE6F2] flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-[#2E0B46]">
                {isNewCourier ? 'Adicionar Entregador' : 'Editar Entregador'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingCourier(null)}
                className="p-2 rounded-lg hover:bg-[#FAF6FC]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4">
              {courierFormError && (
                <p className="text-xs font-medium text-[#BE123C] bg-[#FFF1F2] px-3 py-2 rounded-lg">
                  {courierFormError}
                </p>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Nome completo *</label>
                  <input
                    type="text"
                    required
                    value={editingCourier.name}
                    onChange={(e) =>
                      setEditingCourier({ ...editingCourier, name: e.target.value })
                    }
                    placeholder="Nome do entregador"
                    className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">
                    WhatsApp com DDD * (ex: 5551999999999)
                  </label>
                  <input
                    type="tel"
                    required
                    value={editingCourier.whatsappNumber}
                    onChange={(e) =>
                      setEditingCourier({
                        ...editingCourier,
                        whatsappNumber: e.target.value,
                      })
                    }
                    placeholder="5551999999999"
                    className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">
                  E-mail para login na Área do Entregador (opcional)
                </label>
                <input
                  type="email"
                  value={editingCourier.email}
                  onChange={(e) =>
                    setEditingCourier({ ...editingCourier, email: e.target.value })
                  }
                  placeholder="entregador@gmail.com"
                  className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm"
                />
                <p className="text-[11px] text-[#6E5B7B] mt-1">
                  Com esse e-mail cadastrado, o entregador consegue acessar a Área do Entregador para ver rotas e confirmar entregas.
                </p>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Veículo</label>
                  <select
                    value={editingCourier.vehicle}
                    onChange={(e) =>
                      setEditingCourier({
                        ...editingCourier,
                        vehicle: e.target.value as CourierVehicle,
                      })
                    }
                    className="w-full h-10 px-2.5 rounded-xl border border-[#E4D5EC] bg-white text-sm"
                  >
                    <option value="Moto">Moto</option>
                    <option value="Bicicleta">Bicicleta</option>
                    <option value="Carro">Carro</option>
                    <option value="Outro">Outro</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Placa</label>
                  <input
                    type="text"
                    value={editingCourier.plate}
                    onChange={(e) =>
                      setEditingCourier({ ...editingCourier, plate: e.target.value })
                    }
                    placeholder="ABC-1234"
                    className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Cidade (RS)</label>
                  <input
                    type="text"
                    value={editingCourier.city}
                    onChange={(e) =>
                      setEditingCourier({ ...editingCourier, city: e.target.value })
                    }
                    placeholder={catalog.settings.city || 'RS'}
                    className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm"
                  />
                </div>
              </div>

              {catalog.deliveryZones.length > 0 && (
                <div className="space-y-2">
                  <label className="block text-xs font-semibold">
                    Bairros prioritários (deixe desmarcado para atender todos)
                  </label>
                  <div className="grid grid-cols-2 gap-1.5 max-h-36 overflow-y-auto p-2.5 rounded-xl border border-[#EFE6F2] bg-[#FAF6FC]">
                    {catalog.deliveryZones.map((z) => {
                      const checked = editingCourier.assignedNeighborhoods.some(
                        (n) => n.toLowerCase() === z.neighborhood.toLowerCase(),
                      );
                      return (
                        <label
                          key={z.id}
                          className="flex items-center gap-2 text-xs text-[#2E0B46] cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              const next = checked
                                ? editingCourier.assignedNeighborhoods.filter(
                                    (n) => n.toLowerCase() !== z.neighborhood.toLowerCase(),
                                  )
                                : [...editingCourier.assignedNeighborhoods, z.neighborhood];
                              setEditingCourier({
                                ...editingCourier,
                                assignedNeighborhoods: next,
                              });
                            }}
                          />
                          <span className="truncate">{z.neighborhood}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold mb-1">
                  Outros bairros atendidos (separados por vírgula, opcional)
                </label>
                <input
                  type="text"
                  value={courierExtraNeighborhoods}
                  onChange={(e) => setCourierExtraNeighborhoods(e.target.value)}
                  placeholder="Ex: Centro, Vila Nova"
                  className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] text-sm"
                />
              </div>

              <div className="flex flex-wrap gap-5 pt-1">
                <label className="flex items-center gap-2 text-xs sm:text-sm font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingCourier.active}
                    onChange={(e) =>
                      setEditingCourier({ ...editingCourier, active: e.target.checked })
                    }
                  />
                  Cadastro ativo
                </label>
                <label className="flex items-center gap-2 text-xs sm:text-sm font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingCourier.available}
                    onChange={(e) =>
                      setEditingCourier({ ...editingCourier, available: e.target.checked })
                    }
                  />
                  Disponível para receber entregas agora
                </label>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-[#EFE6F2] flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setEditingCourier(null)}
                className="px-4 h-10 rounded-xl border border-[#E4D5EC] text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busyAction}
                className="px-5 h-10 rounded-xl bg-[#4A0E78] text-white text-xs font-bold disabled:opacity-50"
              >
                {busyAction ? 'Salvando...' : 'Salvar Entregador'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
