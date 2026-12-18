import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Copy,
  Edit3,
  ExternalLink,
  MapPin,
  Minus,
  Plus,
  ShoppingBag,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CartItem,
  DeliveryType,
  DeliveryZone,
  PaymentMethod,
  Product,
  Promotion,
  StoreSettings,
  UserProfile,
} from '../types/index.ts';
import {
  checkPhoneFirstPurchaseEligibility,
  createOrder,
  type FirstPurchaseEligibilityResult,
} from '../services/firestoreService.ts';
import {
  calculateOrderPricing,
  cartItemsToLineInputs,
  isFirstPurchasePromotion,
  isPromotionExpired,
  normalizeCanonicalPhone,
  resolveFirstPurchaseRule,
} from '../utils/discountEngine.ts';
import {
  buildWhatsAppOrderMessage,
  formatCEP,
  formatCurrency,
  isValidRioGrandeDoSulCEP,
  normalizePhoneForWhatsApp,
  PAYMENT_LABELS,
  sanitizeHexColor,
} from '../utils/format.ts';
import { SafeImage } from './BrandLogo.tsx';

interface CartDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  items: CartItem[];
  products?: Product[];
  settings: StoreSettings;
  deliveryZones: DeliveryZone[];
  promotions: Promotion[];
  selectedNeighborhood: string;
  onChangeNeighborhood: (neighborhood: string) => void;
  onUpdateQuantity: (cartItemId: string, delta: number) => void;
  onRemoveItem: (cartItemId: string) => void;
  onEditItem: (item: CartItem) => void;
  onClearCart: () => void;
  onOrderCreated?: () => Promise<void>;
  currentUserUid: string | null;
  savedProfile: UserProfile | null;
  onGoToAdminSettings: () => void;
  onGoToTrackOrder?: () => void;
}

type CheckoutStep = 'cart' | 'checkout' | 'success';

export const CartDrawer: React.FC<CartDrawerProps> = ({
  isOpen,
  onClose,
  items,
  products = [],
  settings,
  deliveryZones,
  promotions,
  selectedNeighborhood,
  onChangeNeighborhood,
  onUpdateQuantity,
  onRemoveItem,
  onEditItem,
  onClearCart,
  onOrderCreated,
  currentUserUid,
  savedProfile,
  onGoToAdminSettings,
  onGoToTrackOrder,
}) => {
  const [step, setStep] = useState<CheckoutStep>('cart');
  const [couponInput, setCouponInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<Promotion | null>(null);
  const [couponFeedback, setCouponFeedback] = useState('');

  // Checkout fields
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [deliveryType, setDeliveryType] = useState<DeliveryType>(
    settings.allowDelivery ? 'delivery' : 'pickup',
  );
  const [cep, setCep] = useState('');
  const [street, setStreet] = useState('');
  const [number, setNumber] = useState('');
  const [cityRS, setCityRS] = useState(savedProfile?.city || settings.city || '');
  const [customCityRS, setCustomCityRS] = useState('');
  const [customNeighborhood, setCustomNeighborhood] = useState('');
  const [complement, setComplement] = useState('');
  const [reference, setReference] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    settings.acceptedPaymentMethods[0] || 'pix',
  );
  const [needsChange, setNeedsChange] = useState(false);
  const [changeFor, setChangeFor] = useState('');

  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [completedMessage, setCompletedMessage] = useState('');
  const [completedWhatsAppUrl, setCompletedWhatsAppUrl] = useState('');
  const [completedOrderCode, setCompletedOrderCode] = useState('');
  const [copied, setCopied] = useState(false);
  const [phoneEligibility, setPhoneEligibility] = useState<FirstPurchaseEligibilityResult>({
    status: 'unknown',
    phoneKey: '',
    reason: '',
  });
  const [checkingEligibility, setCheckingEligibility] = useState(false);

  const primaryColor = sanitizeHexColor(settings.primaryColor, '#4A0E78');
  const accentColor = sanitizeHexColor(settings.accentColor, '#E11D48');

  const availableCitiesRS = Array.from(
    new Set(
      [settings.city, ...settings.allowedCitiesRS]
        .map((c) => c.trim())
        .filter(Boolean),
    ),
  );

  useEffect(() => {
    if (savedProfile) {
      if (!customerName && savedProfile.name) setCustomerName(savedProfile.name);
      if (!customerPhone && savedProfile.phone) setCustomerPhone(savedProfile.phone);
      if (!cep && savedProfile.cep) setCep(savedProfile.cep);
      if (!street && savedProfile.street) setStreet(savedProfile.street);
      if (!number && savedProfile.number) setNumber(savedProfile.number);
      if (savedProfile.city) setCityRS(savedProfile.city);
      if (!complement && savedProfile.complement) setComplement(savedProfile.complement);
      if (!reference && savedProfile.reference) setReference(savedProfile.reference);
    }
  }, [savedProfile]);

  useEffect(() => {
    if (!cityRS && settings.city) {
      setCityRS(settings.city);
    }
  }, [settings.city, cityRS]);

  useEffect(() => {
    if (!settings.allowDelivery && deliveryType === 'delivery' && settings.allowPickup) {
      setDeliveryType('pickup');
    } else if (!settings.allowPickup && deliveryType === 'pickup' && settings.allowDelivery) {
      setDeliveryType('delivery');
    }
  }, [settings.allowDelivery, settings.allowPickup, deliveryType]);

  useEffect(() => {
    if (
      settings.acceptedPaymentMethods.length > 0 &&
      !settings.acceptedPaymentMethods.includes(paymentMethod)
    ) {
      setPaymentMethod(settings.acceptedPaymentMethods[0]);
    }
  }, [settings.acceptedPaymentMethods, paymentMethod]);

  useEffect(() => {
    if (isOpen && step === 'success' && items.length > 0) {
      setStep('cart');
    }
  }, [isOpen, items.length]);

  useEffect(() => {
    if (!isOpen) return;
    const phoneKey = normalizeCanonicalPhone(customerPhone);
    if (!phoneKey && !currentUserUid) {
      setPhoneEligibility({ status: 'unknown', phoneKey: '', reason: '' });
      setCheckingEligibility(false);
      return;
    }

    let cancelled = false;
    setCheckingEligibility(true);
    const timer = window.setTimeout(async () => {
      const result = await checkPhoneFirstPurchaseEligibility(customerPhone, currentUserUid);
      if (!cancelled) {
        setPhoneEligibility(result);
        setCheckingEligibility(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isOpen, customerPhone, currentUserUid]);

  useEffect(() => {
    if (
      phoneEligibility.status === 'recurrent' &&
      appliedPromo &&
      isFirstPurchasePromotion(appliedPromo)
    ) {
      setAppliedPromo(null);
      setCouponFeedback('Cupom removido: benefício exclusivo para a primeira compra.');
    }
  }, [phoneEligibility.status, appliedPromo]);

  if (!isOpen) return null;

  const activeZones = deliveryZones.filter((z) => z.available);
  const hasConfiguredZones = activeZones.length > 0;
  const matchedZone = activeZones.find(
    (z) => z.neighborhood.toLowerCase() === selectedNeighborhood.toLowerCase(),
  );
  const isOutsideZone =
    deliveryType === 'delivery' &&
    (!hasConfiguredZones ||
      selectedNeighborhood === '__other__' ||
      (!matchedZone && selectedNeighborhood !== ''));

  const effectiveNeighborhood = !hasConfiguredZones
    ? customNeighborhood.trim()
    : selectedNeighborhood === '__other__'
      ? customNeighborhood.trim()
      : selectedNeighborhood;

  const effectiveCityRS =
    cityRS === '__other_rs__' ? customCityRS.trim() : cityRS;

  const firstPurchaseRule = resolveFirstPurchaseRule(settings, promotions);
  const isFirstPurchaseEligible = phoneEligibility.status === 'first_purchase';

  const deliveryFeeBase =
    deliveryType === 'pickup' ? 0 : matchedZone ? matchedZone.fee : 0;

  const pricing = calculateOrderPricing({
    lines: cartItemsToLineInputs(items),
    deliveryType,
    deliveryFeeReais: deliveryFeeBase,
    otherFeesReais: 0,
    settings,
    promotions,
    appliedCouponPromo: appliedPromo,
    isFirstPurchaseEligible,
  });

  const subtotal = pricing.subtotal;
  const deliveryFee = pricing.deliveryFee;
  const discount = pricing.discount;
  const total = pricing.total;

  const belowMinOrder =
    settings.minOrderValue > 0 && subtotal < settings.minOrderValue && deliveryType === 'delivery';

  const cartQtyByProduct = new Map<string, number>();
  for (const cartItem of items) {
    cartQtyByProduct.set(
      cartItem.product.id,
      (cartQtyByProduct.get(cartItem.product.id) ?? 0) + cartItem.quantity,
    );
  }

  const getLiveProduct = (cartItem: CartItem): Product =>
    products.find((p) => p.id === cartItem.product.id) || cartItem.product;

  const stockIssues = items.reduce<string[]>((acc, cartItem) => {
    const liveProd = getLiveProduct(cartItem);
    if (!liveProd.trackStock) return acc;
    const requestedTotal = cartQtyByProduct.get(liveProd.id) ?? cartItem.quantity;
    if (requestedTotal > liveProd.stockQuantity) {
      const msg =
        liveProd.stockQuantity <= 0
          ? `"${liveProd.name}" está esgotado.`
          : `"${liveProd.name}" tem apenas ${liveProd.stockQuantity} unidade(s) em estoque.`;
      if (!acc.includes(msg)) acc.push(msg);
    }
    return acc;
  }, []);
  const hasStockIssue = stockIssues.length > 0;

  const handleApplyCoupon = () => {
    const code = couponInput.trim().toUpperCase();
    if (!code) {
      setAppliedPromo(null);
      setCouponFeedback('');
      return;
    }
    const found = promotions.find(
      (p) => p.active && p.couponCode && p.couponCode.toUpperCase() === code,
    );
    if (!found) {
      setAppliedPromo(null);
      setCouponFeedback('Cupom não encontrado ou expirado.');
      return;
    }
    if (isPromotionExpired(found)) {
      setAppliedPromo(null);
      setCouponFeedback('Este cupom já expirou.');
      return;
    }
    if (isFirstPurchasePromotion(found) && phoneEligibility.status === 'recurrent') {
      setAppliedPromo(null);
      setCouponFeedback('Este cupom é exclusivo para clientes de primeira compra.');
      return;
    }
    setAppliedPromo(found);
    setCouponFeedback(`Cupom ${found.couponCode} aplicado!`);
  };

  const handleRemoveCoupon = () => {
    setCouponInput('');
    setAppliedPromo(null);
    setCouponFeedback('');
  };

  const handleFinishOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (!settings.isOpen) {
      setFormError('A loja está temporariamente pausada para novos pedidos.');
      return;
    }
    if (items.length === 0) {
      setFormError('Seu carrinho está vazio.');
      return;
    }
    if (hasStockIssue) {
      setFormError(stockIssues[0]);
      return;
    }
    if (!customerName.trim()) {
      setFormError('Informe seu nome completo.');
      return;
    }
    if (customerPhone.replace(/\D/g, '').length < 8) {
      setFormError('Informe um telefone/WhatsApp válido.');
      return;
    }

    if (deliveryType === 'delivery') {
      if (!isValidRioGrandeDoSulCEP(cep)) {
        setFormError(
          'Atendemos exclusivamente no Rio Grande do Sul (RS). Informe um CEP válido do RS (90000-000 a 99999-999).',
        );
        return;
      }
      if (!effectiveCityRS) {
        setFormError('Selecione ou informe sua cidade no Rio Grande do Sul.');
        return;
      }
      if (!effectiveNeighborhood) {
        setFormError('Selecione ou informe o bairro de entrega.');
        return;
      }
      if (!street.trim() || !number.trim()) {
        setFormError('Preencha a rua e o número do endereço de entrega.');
        return;
      }
    }

    if (paymentMethod === 'cash' && needsChange) {
      const parsedChange = Number(changeFor.replace(',', '.'));
      if (!parsedChange || parsedChange <= total) {
        setFormError('Informe um valor de troco maior que o total do pedido.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const orderCode = `AM-${String(Date.now()).slice(-4)}`;
      const parsedChangeFor =
        paymentMethod === 'cash' && needsChange
          ? Number(changeFor.replace(',', '.')) || 0
          : 0;

      const finalCity =
        deliveryType === 'pickup'
          ? settings.city || 'Retirada na loja (RS)'
          : effectiveCityRS;

      const orderResult = await createOrder({
        orderCode,
        customerUid: currentUserUid,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        deliveryType,
        cep: deliveryType === 'delivery' ? formatCEP(cep) : '',
        street: deliveryType === 'delivery' ? street.trim() : 'Retirada no balcão',
        number: deliveryType === 'delivery' ? number.trim() : '-',
        neighborhood: deliveryType === 'delivery' ? effectiveNeighborhood : 'Retirada',
        city: finalCity,
        state: 'RS',
        complement: complement.trim(),
        reference: reference.trim(),
        paymentMethod,
        needsChange: paymentMethod === 'cash' ? needsChange : false,
        changeFor: parsedChangeFor,
        cartItems: items,
        matchedZoneId: matchedZone?.id ?? null,
        expectFirstPurchaseDiscount: pricing.appliedFirstPurchase,
        items: items.map((item) => ({
          productId: item.product.id,
          productName: item.product.name,
          sizeLabel: item.selectedSize.label,
          toppings: item.selectedFreeToppings.map((t) => t.name),
          premiumToppings: item.selectedPremiumToppings.map((t) => t.name),
          notes: item.notes,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          lineTotal: Number((item.unitPrice * item.quantity).toFixed(2)),
        })),
        subtotal: pricing.subtotal,
        deliveryFee: pricing.deliveryFee,
        otherFees: pricing.otherFees,
        discount: pricing.discount,
        firstPurchaseDiscount: pricing.firstPurchaseDiscount,
        couponDiscount: pricing.couponDiscount,
        discountTypeLabel: pricing.discountTypeLabel,
        appliedPromoId: pricing.appliedPromoId,
        total: pricing.total,
        promoCode: pricing.promoCode,
        status: 'pending',
        cancelReason: '',
        courierId: '',
        courierName: '',
        courierPhone: '',
        courierEmail: '',
        courierNotifiedAt: '',
        courierLat: null,
        courierLng: null,
        courierLocationUpdatedAt: '',
      });

      const savedPricing = orderResult.pricing;

      const message = buildWhatsAppOrderMessage({
        orderCode,
        storeName: settings.storeName,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        deliveryType,
        cep: formatCEP(cep),
        street: street.trim(),
        number: number.trim(),
        neighborhood: effectiveNeighborhood,
        city: finalCity,
        complement: complement.trim(),
        reference: reference.trim(),
        paymentMethod,
        needsChange,
        changeFor: parsedChangeFor,
        items,
        subtotal: savedPricing.subtotal,
        deliveryFee: savedPricing.deliveryFee,
        otherFees: savedPricing.otherFees,
        discount: savedPricing.discount,
        discountTypeLabel: savedPricing.discountTypeLabel,
        total: savedPricing.total,
        promoCode: savedPricing.promoCode,
        neighborhoodOutsideZone: isOutsideZone,
      });

      const cleanStorePhone = normalizePhoneForWhatsApp(settings.whatsappNumber);
      const waUrl = cleanStorePhone
        ? `https://wa.me/${cleanStorePhone}?text=${encodeURIComponent(message)}`
        : '';

      setCompletedOrderCode(orderCode);
      setCompletedMessage(message);
      setCompletedWhatsAppUrl(waUrl);
      setStep('success');
      onClearCart();
      void onOrderCreated?.();

      if (waUrl) {
        const link = document.createElement('a');
        link.href = waUrl;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('Estoque insuficiente')) {
        setFormError(err.message);
        void onOrderCreated?.();
      } else if (err instanceof Error && err.message.includes('primeira compra')) {
        setFormError(err.message);
        const refreshed = await checkPhoneFirstPurchaseEligibility(customerPhone, currentUserUid);
        setPhoneEligibility(refreshed);
        void onOrderCreated?.();
      } else {
        setFormError(
          err instanceof Error
            ? 'Não foi possível registrar o pedido. Verifique os dados do RS e tente novamente.'
            : 'Erro ao finalizar pedido.',
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyMessage = async () => {
    try {
      await navigator.clipboard.writeText(completedMessage);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const cepDigits = cep.replace(/\D/g, '');
  const cepInvalidOutsideRS = cepDigits.length === 8 && !isValidRioGrandeDoSulCEP(cep);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#1E072E]/55 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Carrinho e finalização de pedido"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-white h-full flex flex-col shadow-2xl"
      >
        {/* Top Bar */}
        <div className="px-5 h-16 border-b border-[#EFE6F2] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            {step === 'checkout' && (
              <button
                type="button"
                onClick={() => setStep('cart')}
                aria-label="Voltar ao carrinho"
                className="w-9 h-9 rounded-xl flex items-center justify-center text-[#4A0E78] hover:bg-[#FAF6FC]"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
            )}
            <h2 className="font-display text-lg font-bold text-[#2E0B46]">
              {step === 'cart'
                ? 'Sua Sacola'
                : step === 'checkout'
                  ? 'Finalizar Pedido (RS)'
                  : `Pedido #${completedOrderCode}`}
            </h2>
          </div>

          <button
            type="button"
            onClick={() => {
              if (step === 'success') setStep('cart');
              onClose();
            }}
            aria-label="Fechar sacola"
            className="w-10 h-10 rounded-xl flex items-center justify-center text-[#4A0E78] hover:bg-[#FAF6FC]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {step === 'success' ? (
            <div className="space-y-5 py-4">
              <div className="text-center space-y-2">
                <div className="w-14 h-14 rounded-2xl bg-[#ECFDF5] text-[#059669] flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-8 h-8" />
                </div>
                <h3 className="font-display text-2xl font-bold text-[#2E0B46]">
                  Pedido #{completedOrderCode} registrado!
                </h3>
                <p className="text-sm text-[#5C4B68]">
                  Confirme o envio da mensagem no WhatsApp para iniciar o preparo do seu açaí.
                </p>
              </div>

              {completedWhatsAppUrl ? (
                <a
                  href={completedWhatsAppUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full h-12 px-5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white font-bold text-sm flex items-center justify-center gap-2 shadow-sm transition-colors"
                >
                  <span>Abrir WhatsApp e Enviar Pedido</span>
                  <ExternalLink className="w-4 h-4" />
                </a>
              ) : (
                <div className="p-4 rounded-2xl bg-[#FFF1F2] border border-[#FECDD3] space-y-2">
                  <p className="text-sm font-semibold text-[#BE123C]">
                    WhatsApp da loja ainda não configurado
                  </p>
                  <p className="text-xs text-[#881337]">
                    O administrador precisa cadastrar o número do WhatsApp nas Configurações da Loja para ativar o envio direto.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setStep('cart');
                      onClose();
                      onGoToAdminSettings();
                    }}
                    className="text-xs font-bold text-[#4A0E78] underline"
                  >
                    Ir para Configurações da Loja
                  </button>
                </div>
              )}

              <div className="bg-[#FAF6FC] border border-[#EFE6F2] rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#4A0E78]">
                    Resumo da mensagem gerada
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyMessage}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#E11D48] hover:underline"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{copied ? 'Copiada!' : 'Copiar texto'}</span>
                  </button>
                </div>
                <pre className="whitespace-pre-wrap font-sans text-xs text-[#2E0B46] leading-relaxed">
                  {completedMessage}
                </pre>
              </div>

              {onGoToTrackOrder && (
                <button
                  type="button"
                  onClick={() => {
                    setStep('cart');
                    onClose();
                    onGoToTrackOrder();
                  }}
                  className="w-full h-11 rounded-xl bg-[#4A0E78] hover:bg-[#5B1491] text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
                >
                  <MapPin className="w-4 h-4" />
                  <span>Acompanhar Entrega no Mapa ao Vivo</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setStep('cart');
                  onClose();
                }}
                className="w-full h-11 rounded-xl border border-[#E4D5EC] text-sm font-semibold text-[#2E0B46] hover:bg-[#FAF6FC]"
              >
                Voltar ao cardápio
              </button>
            </div>
          ) : items.length === 0 ? (
            <div className="py-16 text-center space-y-4">
              <div className="w-16 h-16 rounded-2xl bg-[#FAF6FC] text-[#7320B5] flex items-center justify-center mx-auto">
                <ShoppingBag className="w-8 h-8" />
              </div>
              <div>
                <h3 className="font-display text-lg font-bold text-[#2E0B46]">
                  Sua sacola está vazia
                </h3>
                <p className="text-sm text-[#6E5B7B] mt-1">
                  Escolha um copo, tigela ou barca de açaí e monte do seu jeito.
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                style={{ backgroundColor: primaryColor }}
                className="px-6 py-2.5 rounded-xl text-white text-sm font-semibold"
              >
                Explorar cardápio
              </button>
            </div>
          ) : step === 'cart' ? (
            <>
              {/* Cart Items */}
              <div className="space-y-3">
                {items.map((item) => (
                  <div
                    key={item.cartItemId}
                    className="p-3.5 rounded-2xl border border-[#EFE6F2] bg-white flex gap-3"
                  >
                    <SafeImage
                      src={item.product.imageUrl}
                      alt={item.product.name}
                      className="w-18 h-18 rounded-xl object-cover shrink-0 bg-[#FBF6F0]"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="font-display text-sm font-bold text-[#2E0B46] truncate">
                          {item.product.name}
                        </h4>
                        <span className="text-sm font-bold text-[#2E0B46] tabular-nums shrink-0">
                          {formatCurrency(item.unitPrice * item.quantity)}
                        </span>
                      </div>
                      <p className="text-xs font-medium text-[#7320B5]">
                        {item.selectedSize.label}
                      </p>

                      {(item.selectedFreeToppings.length > 0 ||
                        item.selectedPremiumToppings.length > 0) && (
                        <p className="text-xs text-[#5C4B68] mt-1 leading-relaxed">
                          {[
                            ...item.selectedFreeToppings.map((t) => t.name),
                            ...item.selectedPremiumToppings.map((t) => `${t.name} (+)`),
                          ].join(', ')}
                        </p>
                      )}

                      {item.notes && (
                        <p className="text-xs text-[#8D7A9B] italic mt-1">
                          Obs: {item.notes}
                        </p>
                      )}

                      <div className="mt-3 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1 border border-[#EFE6F2] rounded-lg p-0.5">
                          <button
                            type="button"
                            onClick={() => onUpdateQuantity(item.cartItemId, -1)}
                            aria-label="Diminuir"
                            className="w-7 h-7 rounded-md flex items-center justify-center text-[#4A0E78] hover:bg-[#FAF6FC]"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="w-6 text-center text-xs font-bold tabular-nums">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            disabled={(() => {
                              const liveProd = getLiveProduct(item);
                              if (!liveProd.trackStock) return false;
                              const totalForProd = cartQtyByProduct.get(liveProd.id) ?? item.quantity;
                              return totalForProd >= liveProd.stockQuantity;
                            })()}
                            onClick={() => onUpdateQuantity(item.cartItemId, 1)}
                            aria-label="Aumentar"
                            className="w-7 h-7 rounded-md flex items-center justify-center text-[#4A0E78] hover:bg-[#FAF6FC] disabled:opacity-40"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => onEditItem(item)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#4A0E78] hover:underline"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Editar</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onRemoveItem(item.cartItemId)}
                            aria-label="Remover item"
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#E11D48] hover:underline"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Remover</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Neighborhood Fee Estimator */}
              {hasConfiguredZones ? (
                <div className="p-4 rounded-2xl bg-[#FAF6FC] border border-[#EFE6F2] space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-semibold text-[#2E0B46]">
                      <MapPin className="w-4 h-4 text-[#E11D48]" />
                      <span>Bairro de entrega (RS)</span>
                    </div>
                    <span className="text-[11px] font-semibold text-[#7A6589]">
                      Exclusivo Rio Grande do Sul
                    </span>
                  </div>
                  <select
                    value={selectedNeighborhood}
                    onChange={(e) => onChangeNeighborhood(e.target.value)}
                    className="w-full h-11 rounded-xl border border-[#E4D5EC] bg-white px-3 text-sm text-[#2E0B46] focus:outline-none focus:border-[#4A0E78]"
                  >
                    <option value="">Selecione seu bairro...</option>
                    {activeZones.map((zone) => {
                      const zoneCity = zone.city || settings.city;
                      return (
                        <option key={zone.id} value={zone.neighborhood}>
                          {zone.neighborhood}
                          {zoneCity ? ` (${zoneCity})` : ''} — {formatCurrency(zone.fee)} ·{' '}
                          {zone.estimatedTime}
                        </option>
                      );
                    })}
                    <option value="__other__">Outro bairro no RS (consultar WhatsApp)</option>
                  </select>
                  {selectedNeighborhood === '__other__' && (
                    <p className="text-xs text-[#BE123C] font-medium">
                      Bairro não cadastrado: enviaremos seu endereço do RS no WhatsApp para confirmar disponibilidade e taxa.
                    </p>
                  )}
                </div>
              ) : (
                <div className="p-4 rounded-2xl bg-[#FAF6FC] border border-[#EFE6F2] text-xs text-[#5C4B68]">
                  Bairros e valores de entrega são configurados no painel da loja ou combinados diretamente pelo WhatsApp ao finalizar.
                </div>
              )}

              {/* Coupon */}
              <div className="space-y-2">
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Tag className="w-4 h-4 text-[#8D7A9B] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={couponInput}
                      onChange={(e) => setCouponInput(e.target.value)}
                      placeholder="Código do cupom promocional"
                      className="w-full h-11 pl-9 pr-3 rounded-xl border border-[#E4D5EC] text-sm text-[#2E0B46] uppercase placeholder:normal-case focus:outline-none focus:border-[#4A0E78]"
                    />
                  </div>
                  {appliedPromo ? (
                    <button
                      type="button"
                      onClick={handleRemoveCoupon}
                      className="px-4 h-11 rounded-xl bg-[#FFF1F2] text-[#BE123C] text-sm font-bold hover:bg-[#FFE4E6] transition-colors whitespace-nowrap"
                    >
                      Remover
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleApplyCoupon}
                      className="px-4 h-11 rounded-xl bg-[#F4EBF9] text-[#4A0E78] text-sm font-bold hover:bg-[#EBD9F5] transition-colors whitespace-nowrap"
                    >
                      Aplicar
                    </button>
                  )}
                </div>
                {couponFeedback && (
                  <p
                    className={`text-xs font-medium ${
                      appliedPromo && !pricing.couponRejectedReason
                        ? 'text-[#059669]'
                        : 'text-[#E11D48]'
                    }`}
                  >
                    {pricing.couponRejectedReason || couponFeedback}
                  </p>
                )}
              </div>

              {belowMinOrder && (
                <div className="p-3 rounded-xl bg-[#FFF1F2] text-xs font-medium text-[#BE123C]">
                  Pedido mínimo para entrega: {formatCurrency(settings.minOrderValue)}. Complete o pedido ou selecione retirada na loja.
                </div>
              )}

              {hasStockIssue && (
                <div className="p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs font-semibold text-[#B91C1C]">
                  {stockIssues.join(' ')} Ajuste as quantidades para continuar.
                </div>
              )}

              {!settings.isOpen && (
                <div className="p-3 rounded-xl bg-[#FEF2F2] text-xs font-semibold text-[#B91C1C]">
                  A loja está pausada no momento e não está recebendo novos pedidos.
                </div>
              )}
            </>
          ) : (
            /* Checkout Form */
            <form id="checkout-form" onSubmit={handleFinishOrder} className="space-y-5">
              <div className="p-3.5 rounded-2xl bg-[#FAF6FC] border border-[#E4D5EC] text-xs text-[#4A0E78] font-medium">
                Área de atendimento exclusiva para o estado do <strong>Rio Grande do Sul (RS)</strong> — CEPs de 90000-000 a 99999-999.
              </div>

              {formError && (
                <div className="p-3.5 rounded-xl bg-[#FFF1F2] border border-[#FECDD3] text-xs font-semibold text-[#BE123C]">
                  {formError}
                </div>
              )}

              {/* Customer Info */}
              <div className="space-y-3">
                <h3 className="font-display text-sm font-bold text-[#2E0B46]">
                  Seus dados
                </h3>
                <div>
                  <label className="block text-xs font-medium text-[#5C4B68] mb-1">
                    Nome completo *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Como você quer ser chamado?"
                    className="w-full h-11 px-3.5 rounded-xl border border-[#E4D5EC] text-sm focus:outline-none focus:border-[#4A0E78]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5C4B68] mb-1">
                    Telefone / WhatsApp *
                  </label>
                  <input
                    type="tel"
                    required
                    maxLength={30}
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="(51) 90000-0000"
                    className="w-full h-11 px-3.5 rounded-xl border border-[#E4D5EC] text-sm focus:outline-none focus:border-[#4A0E78]"
                  />
                  {checkingEligibility ? (
                    <p className="text-[11px] text-[#6E5B7B] mt-1.5">
                      Verificando histórico do telefone...
                    </p>
                  ) : phoneEligibility.status === 'first_purchase' ? (
                    <div className="mt-2 px-3 py-2 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] text-xs font-semibold text-[#065F46]">
                      <span>Primeira compra identificada</span>
                      {pricing.appliedFirstPurchase ? (
                        <span className="font-normal">
                          {' '}
                          — Desconto de {formatCurrency(pricing.firstPurchaseDiscount)} aplicado automaticamente!
                        </span>
                      ) : firstPurchaseRule ? null : (
                        <span className="font-normal"> — Seja bem-vindo(a)!</span>
                      )}
                    </div>
                  ) : phoneEligibility.status === 'recurrent' ? (
                    <div className="mt-2 px-3 py-2 rounded-xl bg-[#FAF6FC] border border-[#E4D5EC] text-xs font-semibold text-[#4A0E78]">
                      <span>Cliente recorrente identificado</span>
                      <span className="font-normal text-[#5C4B68]">
                        {' '}
                        — Que bom ter você de volta! (Benefício de 1ª compra já utilizado.)
                      </span>
                    </div>
                  ) : null}
                </div>
              </div>

              {/* Delivery Type */}
              <div className="space-y-2.5">
                <h3 className="font-display text-sm font-bold text-[#2E0B46]">
                  Como deseja receber?
                </h3>
                <div className="grid grid-cols-2 gap-2.5">
                  {settings.allowDelivery && (
                    <button
                      type="button"
                      onClick={() => setDeliveryType('delivery')}
                      className={`h-11 rounded-xl border text-sm font-semibold transition-all ${
                        deliveryType === 'delivery'
                          ? 'border-[#4A0E78] bg-[#FAF6FC] text-[#4A0E78] ring-1 ring-[#4A0E78]'
                          : 'border-[#E4D5EC] text-[#5C4B68]'
                      }`}
                    >
                      Entrega (RS)
                    </button>
                  )}
                  {settings.allowPickup && (
                    <button
                      type="button"
                      onClick={() => setDeliveryType('pickup')}
                      className={`h-11 rounded-xl border text-sm font-semibold transition-all ${
                        deliveryType === 'pickup'
                          ? 'border-[#4A0E78] bg-[#FAF6FC] text-[#4A0E78] ring-1 ring-[#4A0E78]'
                          : 'border-[#E4D5EC] text-[#5C4B68]'
                      }`}
                    >
                      Retirar na loja
                    </button>
                  )}
                </div>
              </div>

              {/* Address (RS ONLY) */}
              {deliveryType === 'delivery' ? (
                <div className="space-y-3">
                  <h3 className="font-display text-sm font-bold text-[#2E0B46]">
                    Endereço de entrega — Rio Grande do Sul (RS)
                  </h3>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-medium text-[#5C4B68] mb-1">
                        Estado
                      </label>
                      <input
                        type="text"
                        readOnly
                        value="Rio Grande do Sul (RS)"
                        className="w-full h-11 px-3 rounded-xl border border-[#EFE6F2] bg-[#FAF6FC] text-xs sm:text-sm font-semibold text-[#4A0E78]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#5C4B68] mb-1">
                        CEP do RS * (90000-000 a 99999-999)
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={9}
                        value={cep}
                        onChange={(e) => setCep(formatCEP(e.target.value))}
                        placeholder="90000-000"
                        className={`w-full h-11 px-3 rounded-xl border text-sm tabular-nums focus:outline-none ${
                          cepInvalidOutsideRS
                            ? 'border-[#E11D48] bg-[#FFF1F2]'
                            : 'border-[#E4D5EC] focus:border-[#4A0E78]'
                        }`}
                      />
                    </div>
                  </div>

                  {cepInvalidOutsideRS && (
                    <p className="text-xs font-semibold text-[#BE123C]">
                      Este CEP não pertence ao Rio Grande do Sul. Pedidos são aceitos somente para CEPs iniciados em 9 (RS).
                    </p>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-[#5C4B68] mb-1">
                      Cidade (RS) *
                    </label>
                    {availableCitiesRS.length > 0 ? (
                      <select
                        value={
                          availableCitiesRS.includes(cityRS) || cityRS === '__other_rs__'
                            ? cityRS
                            : cityRS
                              ? '__other_rs__'
                              : ''
                        }
                        onChange={(e) => setCityRS(e.target.value)}
                        className="w-full h-11 rounded-xl border border-[#E4D5EC] bg-white px-3 text-sm text-[#2E0B46] focus:outline-none focus:border-[#4A0E78]"
                      >
                        <option value="">Selecione a cidade no RS...</option>
                        {availableCitiesRS.map((c) => (
                          <option key={c} value={c}>
                            {c} - RS
                          </option>
                        ))}
                        <option value="__other_rs__">Outra cidade do Rio Grande do Sul</option>
                      </select>
                    ) : (
                      <input
                        type="text"
                        required
                        maxLength={100}
                        value={cityRS}
                        onChange={(e) => setCityRS(e.target.value)}
                        placeholder="Digite sua cidade no Rio Grande do Sul"
                        className="w-full h-11 px-3.5 rounded-xl border border-[#E4D5EC] text-sm focus:outline-none focus:border-[#4A0E78]"
                      />
                    )}
                  </div>

                  {cityRS === '__other_rs__' && (
                    <div>
                      <label className="block text-xs font-medium text-[#5C4B68] mb-1">
                        Nome da cidade no RS *
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={100}
                        value={customCityRS}
                        onChange={(e) => setCustomCityRS(e.target.value)}
                        placeholder="Digite sua cidade no RS"
                        className="w-full h-11 px-3.5 rounded-xl border border-[#E4D5EC] text-sm focus:outline-none focus:border-[#4A0E78]"
                      />
                    </div>
                  )}

                  {hasConfiguredZones ? (
                    <>
                      <div>
                        <label className="block text-xs font-medium text-[#5C4B68] mb-1">
                          Bairro *
                        </label>
                        <select
                          value={selectedNeighborhood}
                          onChange={(e) => onChangeNeighborhood(e.target.value)}
                          className="w-full h-11 rounded-xl border border-[#E4D5EC] bg-white px-3 text-sm text-[#2E0B46] focus:outline-none focus:border-[#4A0E78]"
                        >
                          <option value="">Selecione o bairro...</option>
                          {activeZones.map((zone) => {
                            const zoneCity = zone.city || settings.city;
                            return (
                              <option key={zone.id} value={zone.neighborhood}>
                                {zone.neighborhood}
                                {zoneCity ? ` (${zoneCity})` : ''} — {formatCurrency(zone.fee)} ·{' '}
                                {zone.estimatedTime}
                              </option>
                            );
                          })}
                          <option value="__other__">
                            Outro bairro no RS (consultar pelo WhatsApp)
                          </option>
                        </select>
                      </div>

                      {selectedNeighborhood === '__other__' && (
                        <div>
                          <label className="block text-xs font-medium text-[#5C4B68] mb-1">
                            Nome do seu bairro *
                          </label>
                          <input
                            type="text"
                            required
                            maxLength={120}
                            value={customNeighborhood}
                            onChange={(e) => setCustomNeighborhood(e.target.value)}
                            placeholder="Digite o nome do bairro"
                            className="w-full h-11 px-3.5 rounded-xl border border-[#E4D5EC] text-sm focus:outline-none focus:border-[#4A0E78]"
                          />
                        </div>
                      )}
                    </>
                  ) : (
                    <div>
                      <label className="block text-xs font-medium text-[#5C4B68] mb-1">
                        Bairro *
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={120}
                        value={customNeighborhood}
                        onChange={(e) => setCustomNeighborhood(e.target.value)}
                        placeholder="Digite o nome do seu bairro"
                        className="w-full h-11 px-3.5 rounded-xl border border-[#E4D5EC] text-sm focus:outline-none focus:border-[#4A0E78]"
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="col-span-2">
                      <label className="block text-xs font-medium text-[#5C4B68] mb-1">
                        Rua / Avenida *
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={160}
                        value={street}
                        onChange={(e) => setStreet(e.target.value)}
                        placeholder="Nome da rua"
                        className="w-full h-11 px-3 rounded-xl border border-[#E4D5EC] text-sm focus:outline-none focus:border-[#4A0E78]"
                      />
                    </div>
                    <div className="col-span-1">
                      <label className="block text-xs font-medium text-[#5C4B68] mb-1">
                        Número *
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={30}
                        value={number}
                        onChange={(e) => setNumber(e.target.value)}
                        placeholder="123"
                        className="w-full h-11 px-3 rounded-xl border border-[#E4D5EC] text-sm focus:outline-none focus:border-[#4A0E78]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-medium text-[#5C4B68] mb-1">
                        Complemento
                      </label>
                      <input
                        type="text"
                        maxLength={120}
                        value={complement}
                        onChange={(e) => setComplement(e.target.value)}
                        placeholder="Apto, bloco..."
                        className="w-full h-11 px-3 rounded-xl border border-[#E4D5EC] text-sm focus:outline-none focus:border-[#4A0E78]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#5C4B68] mb-1">
                        Ponto de referência
                      </label>
                      <input
                        type="text"
                        maxLength={160}
                        value={reference}
                        onChange={(e) => setReference(e.target.value)}
                        placeholder="Próximo a..."
                        className="w-full h-11 px-3 rounded-xl border border-[#E4D5EC] text-sm focus:outline-none focus:border-[#4A0E78]"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="p-3.5 rounded-2xl bg-[#FAF6FC] border border-[#EFE6F2] text-xs text-[#4A3856]">
                  <p className="font-bold text-[#2E0B46]">
                    Retirada no estabelecimento{settings.city ? ` (${settings.city}/RS)` : ' (RS)'}
                  </p>
                  {settings.address.trim() && (
                    <p className="mt-1">{settings.address}</p>
                  )}
                </div>
              )}

              {/* Payment Method */}
              <div className="space-y-3">
                <h3 className="font-display text-sm font-bold text-[#2E0B46]">
                  Forma de pagamento (na entrega/retirada)
                </h3>
                <div className="grid grid-cols-2 gap-2.5">
                  {settings.acceptedPaymentMethods.map((pmId) => (
                    <button
                      key={pmId}
                      type="button"
                      onClick={() => setPaymentMethod(pmId)}
                      className={`h-11 rounded-xl border text-xs sm:text-sm font-semibold transition-all ${
                        paymentMethod === pmId
                          ? 'border-[#4A0E78] bg-[#FAF6FC] text-[#4A0E78] ring-1 ring-[#4A0E78]'
                          : 'border-[#E4D5EC] text-[#5C4B68]'
                      }`}
                    >
                      {PAYMENT_LABELS[pmId]}
                    </button>
                  ))}
                </div>

                {paymentMethod === 'cash' && (
                  <div className="p-3.5 rounded-2xl bg-[#FAF6FC] border border-[#EFE6F2] space-y-2.5">
                    <label className="flex items-center gap-2.5 text-sm font-medium text-[#2E0B46] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={needsChange}
                        onChange={(e) => setNeedsChange(e.target.checked)}
                        className="w-4 h-4 accent-[#4A0E78]"
                      />
                      <span>Precisa de troco?</span>
                    </label>
                    {needsChange && (
                      <div>
                        <label className="block text-xs text-[#5C4B68] mb-1">
                          Troco para qual valor? (R$)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min={0}
                          value={changeFor}
                          onChange={(e) => setChangeFor(e.target.value)}
                          placeholder="Ex: 50,00"
                          className="w-full h-10 px-3 rounded-xl border border-[#E4D5EC] bg-white text-sm tabular-nums focus:outline-none focus:border-[#4A0E78]"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            </form>
          )}
        </div>

        {/* Summary & CTA Footer */}
        {step !== 'success' && items.length > 0 && (
          <div className="border-t border-[#EFE6F2] bg-white p-5 pb-safe space-y-3 shrink-0">
            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between text-[#5C4B68]">
                <span>Subtotal dos produtos</span>
                <span className="tabular-nums font-medium">{formatCurrency(subtotal)}</span>
              </div>

              {discount > 0 && (
                <div className="flex justify-between text-[#059669] font-semibold">
                  <span>
                    Desconto ({pricing.discountTypeLabel || appliedPromo?.couponCode || 'Promocional'})
                  </span>
                  <span className="tabular-nums">- {formatCurrency(discount)}</span>
                </div>
              )}

              <div className="flex justify-between text-[#5C4B68]">
                <span>Taxa de entrega (RS)</span>
                <span className="tabular-nums font-medium">
                  {deliveryType === 'pickup'
                    ? 'Grátis (Retirada)'
                    : isOutsideZone
                      ? 'Consultar WhatsApp'
                      : matchedZone
                        ? formatCurrency(deliveryFee)
                        : 'Selecione bairro'}
                </span>
              </div>

              {pricing.otherFees > 0 && (
                <div className="flex justify-between text-[#5C4B68]">
                  <span>Outras taxas</span>
                  <span className="tabular-nums font-medium">{formatCurrency(pricing.otherFees)}</span>
                </div>
              )}

              {discount === 0 &&
                firstPurchaseRule &&
                phoneEligibility.status === 'unknown' && (
                  <p className="text-[11px] text-[#4A0E78] bg-[#FAF6FC] border border-[#E4D5EC] px-2.5 py-1.5 rounded-lg">
                    Tem desconto de 1ª compra ({firstPurchaseRule.label})! Informe seu telefone na finalização para aplicar automaticamente.
                  </p>
                )}

              <div className="pt-2 border-t border-[#F4EBF9] flex justify-between text-base font-bold text-[#2E0B46]">
                <span>Total final</span>
                <span className="tabular-nums">{formatCurrency(total)}</span>
              </div>
            </div>

            {step === 'cart' ? (
              <button
                type="button"
                disabled={belowMinOrder || !settings.isOpen || hasStockIssue}
                onClick={() => setStep('checkout')}
                style={{ backgroundColor: primaryColor }}
                className="w-full h-12 rounded-xl disabled:opacity-50 text-white font-bold text-sm transition-colors"
              >
                Continuar para Finalização
              </button>
            ) : (
              <button
                type="submit"
                form="checkout-form"
                disabled={submitting || !settings.isOpen}
                style={{ backgroundColor: accentColor }}
                className="w-full h-12 rounded-xl disabled:opacity-60 text-white font-bold text-sm transition-colors"
              >
                {submitting ? 'Registrando pedido...' : 'FINALIZAR PEDIDO NO WHATSAPP'}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
