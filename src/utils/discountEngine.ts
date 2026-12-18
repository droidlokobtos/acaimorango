import type {
  CartItem,
  CustomerPurchaseType,
  DeliveryType,
  OrderItemPayload,
  OrderRecord,
  Product,
  Promotion,
  StoreSettings,
  Topping,
} from '../types/index.ts';
import { getBrasiliaDateKey } from './courierFinance.ts';

export function toCents(value: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.round(num * 100));
}

export function fromCents(cents: number): number {
  const safe = Math.round(Number(cents) || 0);
  return Number((safe / 100).toFixed(2));
}

/**
 * Normalizes any Brazilian or international phone input into a deterministic key.
 * Strips spaces, parentheses, hyphens, trunk zero, and leading Brazil country code (55)
 * so "(51) 99999-0000", "+55 51 99999-0000", "051999990000", and "51999990000"
 * all resolve to the exact same canonical key "51999990000".
 */
export function normalizeCanonicalPhone(rawPhone: string | null | undefined): string {
  if (!rawPhone) return '';
  let digits = String(rawPhone).replace(/\D/g, '');
  if (!digits) return '';

  digits = digits.replace(/^0+/, '');
  if (digits.startsWith('55') && digits.length >= 12 && digits.length <= 14) {
    digits = digits.slice(2).replace(/^0+/, '');
  }

  if (digits.length < 8) return '';
  return digits.slice(0, 15);
}

/**
 * Returns an equivalent Brazilian mobile 10-digit / 11-digit alternate key
 * (e.g. 51999990000 <-> 5199990000) when applicable, or null if not applicable.
 */
export function getAlternateBrazilPhoneKey(phoneKey: string): string | null {
  if (!phoneKey) return null;
  if (phoneKey.length === 11 && /^[1-9]{2}9[6-9]\d{7}$/.test(phoneKey)) {
    return `${phoneKey.slice(0, 2)}${phoneKey.slice(3)}`;
  }
  if (phoneKey.length === 10 && /^[1-9]{2}[6-9]\d{7}$/.test(phoneKey)) {
    return `${phoneKey.slice(0, 2)}9${phoneKey.slice(2)}`;
  }
  return null;
}

export function arePhonesEquivalent(a: string | null | undefined, b: string | null | undefined): boolean {
  const keyA = normalizeCanonicalPhone(a);
  const keyB = normalizeCanonicalPhone(b);
  if (!keyA || !keyB) return false;
  if (keyA === keyB) return true;
  const altA = getAlternateBrazilPhoneKey(keyA);
  return altA !== null && altA === keyB;
}

export function isOrderValidPurchase(order: Pick<OrderRecord, 'status'>): boolean {
  return order.status !== 'cancelled';
}

export function isPromotionExpired(promo: Promotion, referenceDateKey?: string): boolean {
  if (!promo.expiresAt || !promo.expiresAt.trim()) return false;
  const todayKey = referenceDateKey || getBrasiliaDateKey();
  return promo.expiresAt.trim().slice(0, 10) < todayKey;
}

const FIRST_PURCHASE_REGEX =
  /primeir[ao]\s*(compra|pedido)|1[ªa°]\s*(compra|pedido)|first\s*purchase|primeira_compra|bem[\s_-]*vindo/i;

export function isFirstPurchasePromotion(promo: Promotion | null | undefined): boolean {
  if (!promo) return false;
  if (promo.isFirstPurchaseOnly === true) return true;
  const hay = `${promo.title || ''} ${promo.description || ''} ${promo.couponCode || ''}`;
  return FIRST_PURCHASE_REGEX.test(hay);
}

export interface ResolvedFirstPurchaseRule {
  source: 'settings' | 'promotion';
  discountType: 'percentage' | 'fixed' | 'promo_price' | 'combo';
  discountValue: number;
  allowStackWithCoupon: boolean;
  label: string;
  promotion: Promotion | null;
}

/**
 * Preserves existing configured first-purchase discount value either from StoreSettings
 * or from an already-configured active promotion without inventing new discount amounts.
 */
export function resolveFirstPurchaseRule(
  settings: StoreSettings,
  promotions: Promotion[],
  referenceDateKey?: string,
): ResolvedFirstPurchaseRule | null {
  const settingsValue = Number(settings.firstPurchaseDiscountValue) || 0;
  if (settings.firstPurchaseDiscountEnabled && settingsValue > 0) {
    const discountType = settings.firstPurchaseDiscountType === 'fixed' ? 'fixed' : 'percentage';
    const clampedValue =
      discountType === 'percentage' ? Math.min(100, Math.max(0, settingsValue)) : Math.max(0, settingsValue);
    if (clampedValue <= 0) return null;
    return {
      source: 'settings',
      discountType,
      discountValue: clampedValue,
      allowStackWithCoupon: Boolean(settings.firstPurchaseAllowStackWithCoupon),
      label:
        discountType === 'percentage'
          ? `1ª Compra (${clampedValue}%)`
          : `1ª Compra`,
      promotion: null,
    };
  }

  const matchingPromo = promotions.find(
    (p) =>
      p.active &&
      !isPromotionExpired(p, referenceDateKey) &&
      Number(p.discountValue) > 0 &&
      isFirstPurchasePromotion(p),
  );
  if (!matchingPromo) return null;

  return {
    source: 'promotion',
    discountType: matchingPromo.discountType,
    discountValue: Number(matchingPromo.discountValue) || 0,
    allowStackWithCoupon: Boolean(settings.firstPurchaseAllowStackWithCoupon),
    label: matchingPromo.title.trim() || 'Desconto 1ª Compra',
    promotion: matchingPromo,
  };
}

export interface LinePricingInput {
  productId: string;
  quantity: number;
  unitPrice: number;
}

export function cartItemsToLineInputs(items: CartItem[]): LinePricingInput[] {
  return items.map((item) => ({
    productId: item.product.id,
    quantity: Math.max(1, Math.floor(Number(item.quantity) || 1)),
    unitPrice: Math.max(0, Number(item.unitPrice) || 0),
  }));
}

export function orderItemsToLineInputs(items: OrderItemPayload[]): LinePricingInput[] {
  return items.map((item) => ({
    productId: item.productId,
    quantity: Math.max(1, Math.floor(Number(item.quantity) || 1)),
    unitPrice: Math.max(0, Number(item.unitPrice) || 0),
  }));
}

export function recalculateAuthoritativeCartItem(
  item: CartItem,
  liveProducts: Product[],
  liveToppings: Topping[],
): { unitPrice: number; lineTotal: number } {
  const product = liveProducts.find((p) => p.id === item.product.id) || item.product;
  const basePrice =
    product.promoPrice !== null &&
    product.promoPrice >= 0 &&
    product.promoPrice < product.basePrice
      ? product.promoPrice
      : product.basePrice;

  const liveSize =
    product.sizes?.find((s) => s.id === item.selectedSize?.id) ||
    product.sizes?.find((s) => s.label === item.selectedSize?.label) ||
    item.selectedSize;
  const sizeDelta = Number(liveSize?.priceDelta) || 0;

  const toppingMap = new Map(liveToppings.map((t) => [t.id, t]));
  const freeLimit = Math.max(0, Math.floor(Number(product.freeToppingsLimit) || 0));

  let extraCents = 0;
  const freeList = item.selectedFreeToppings || [];
  if (freeList.length > freeLimit) {
    for (const t of freeList.slice(freeLimit)) {
      const liveT = toppingMap.get(t.id) || t;
      extraCents += toCents(liveT.extraPrice);
    }
  }
  for (const prem of item.selectedPremiumToppings || []) {
    const liveP = toppingMap.get(prem.id) || prem;
    extraCents += toCents(liveP.extraPrice);
  }

  const unitCents = Math.max(0, toCents(basePrice) + toCents(sizeDelta) + extraCents);
  const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
  return {
    unitPrice: fromCents(unitCents),
    lineTotal: fromCents(unitCents * qty),
  };
}

export function calculatePromotionDiscountCents(
  lines: LinePricingInput[],
  promo: Promotion | null | undefined,
  referenceDateKey?: string,
): { discountCents: number; reason: string } {
  if (!promo || !promo.active) {
    return { discountCents: 0, reason: 'Promoção inativa.' };
  }
  if (isPromotionExpired(promo, referenceDateKey)) {
    return { discountCents: 0, reason: 'Promoção expirada.' };
  }

  const matchingLines = promo.productId
    ? lines.filter((l) => l.productId === promo.productId)
    : lines;

  if (matchingLines.length === 0) {
    return {
      discountCents: 0,
      reason: promo.productId
        ? 'Esta promoção se aplica apenas a um produto específico que não está na sacola.'
        : 'Nenhum item elegível na sacola.',
    };
  }

  const applicableSubtotalCents = matchingLines.reduce(
    (sum, line) => sum + toCents(line.unitPrice) * Math.max(1, Math.floor(line.quantity)),
    0,
  );
  if (applicableSubtotalCents <= 0) {
    return { discountCents: 0, reason: '' };
  }

  const rawValue = Math.max(0, Number(promo.discountValue) || 0);
  if (promo.discountType === 'percentage') {
    const pct = Math.min(100, rawValue);
    return {
      discountCents: Math.min(applicableSubtotalCents, Math.round((applicableSubtotalCents * pct) / 100)),
      reason: '',
    };
  }

  if (promo.discountType === 'fixed' || promo.discountType === 'combo') {
    return {
      discountCents: Math.min(applicableSubtotalCents, toCents(rawValue)),
      reason: '',
    };
  }

  if (promo.discountType === 'promo_price') {
    const targetCents = toCents(rawValue);
    if (promo.productId) {
      let discountCents = 0;
      for (const line of matchingLines) {
        const unitCents = toCents(line.unitPrice);
        if (unitCents > targetCents) {
          discountCents += (unitCents - targetCents) * Math.max(1, Math.floor(line.quantity));
        }
      }
      return {
        discountCents: Math.min(applicableSubtotalCents, discountCents),
        reason: '',
      };
    }
    if (targetCents > 0 && targetCents < applicableSubtotalCents) {
      return {
        discountCents: applicableSubtotalCents - targetCents,
        reason: '',
      };
    }
  }

  return { discountCents: 0, reason: '' };
}

export interface OrderPricingParams {
  lines: LinePricingInput[];
  deliveryType: DeliveryType;
  deliveryFeeReais: number;
  otherFeesReais?: number;
  settings: StoreSettings;
  promotions: Promotion[];
  appliedCouponPromo: Promotion | null;
  isFirstPurchaseEligible: boolean;
  referenceDateKey?: string;
}

export interface OrderPricingBreakdown {
  subtotalCents: number;
  deliveryFeeCents: number;
  otherFeesCents: number;
  firstPurchaseDiscountCents: number;
  couponDiscountCents: number;
  discountCents: number;
  totalCents: number;
  subtotal: number;
  deliveryFee: number;
  otherFees: number;
  firstPurchaseDiscount: number;
  couponDiscount: number;
  discount: number;
  total: number;
  appliedFirstPurchase: boolean;
  appliedPromoId: string | null;
  promoCode: string;
  discountTypeLabel: string;
  couponRejectedReason: string;
}

export function calculateOrderPricing(params: OrderPricingParams): OrderPricingBreakdown {
  const subtotalCents = params.lines.reduce(
    (sum, l) => sum + toCents(l.unitPrice) * Math.max(1, Math.floor(l.quantity)),
    0,
  );
  const deliveryFeeCents =
    params.deliveryType === 'pickup' ? 0 : toCents(params.deliveryFeeReais);
  const otherFeesCents = toCents(params.otherFeesReais ?? 0);

  const firstRule = resolveFirstPurchaseRule(
    params.settings,
    params.promotions,
    params.referenceDateKey,
  );

  // Compute first-purchase discount candidate
  let firstCandidateCents = 0;
  if (params.isFirstPurchaseEligible && firstRule && subtotalCents > 0) {
    if (firstRule.source === 'promotion' && firstRule.promotion) {
      firstCandidateCents = calculatePromotionDiscountCents(
        params.lines,
        firstRule.promotion,
        params.referenceDateKey,
      ).discountCents;
    } else if (firstRule.discountType === 'percentage') {
      firstCandidateCents = Math.min(
        subtotalCents,
        Math.round((subtotalCents * Math.min(100, firstRule.discountValue)) / 100),
      );
    } else {
      firstCandidateCents = Math.min(subtotalCents, toCents(firstRule.discountValue));
    }
  }

  // Compute manual coupon candidate
  let couponCandidateCents = 0;
  let couponRejectedReason = '';
  const couponPromo = params.appliedCouponPromo;

  if (couponPromo) {
    if (!couponPromo.active || isPromotionExpired(couponPromo, params.referenceDateKey)) {
      couponRejectedReason = 'Cupom inativo ou expirado.';
    } else if (isFirstPurchasePromotion(couponPromo) && !params.isFirstPurchaseEligible) {
      couponRejectedReason = 'Este cupom é exclusivo para a primeira compra do cliente.';
    } else {
      const res = calculatePromotionDiscountCents(
        params.lines,
        couponPromo,
        params.referenceDateKey,
      );
      couponCandidateCents = res.discountCents;
      if (couponCandidateCents === 0 && res.reason) {
        couponRejectedReason = res.reason;
      }
    }
  }

  // Resolve stacking vs single-discount rules
  const isCouponSameAsFirstRule =
    Boolean(couponPromo && firstRule?.promotion && couponPromo.id === firstRule.promotion.id);

  let firstPurchaseDiscountCents = 0;
  let couponDiscountCents = 0;
  let appliedPromoId: string | null = null;
  let promoCode = '';
  let discountTypeLabel = '';

  if (isCouponSameAsFirstRule) {
    firstPurchaseDiscountCents = firstCandidateCents;
    couponDiscountCents = 0;
    appliedPromoId = firstRule?.promotion?.id ?? null;
    promoCode = firstRule?.promotion?.couponCode || couponPromo?.couponCode || 'PRIMEIRACOMPRA';
    discountTypeLabel = firstRule?.label || 'Desconto 1ª Compra';
  } else if (firstRule?.allowStackWithCoupon) {
    couponDiscountCents = couponCandidateCents;
    const remainingCents = Math.max(0, subtotalCents - couponDiscountCents);
    firstPurchaseDiscountCents = Math.min(remainingCents, firstCandidateCents);
    if (firstPurchaseDiscountCents > 0 && couponDiscountCents > 0) {
      appliedPromoId = couponPromo?.id ?? firstRule.promotion?.id ?? null;
      promoCode = couponPromo?.couponCode || '';
      discountTypeLabel = `${firstRule.label} + Cupom ${promoCode}`.trim();
    } else if (firstPurchaseDiscountCents > 0) {
      appliedPromoId = firstRule.promotion?.id ?? null;
      promoCode = firstRule.promotion?.couponCode || 'PRIMEIRACOMPRA';
      discountTypeLabel = firstRule.label;
    } else if (couponDiscountCents > 0 && couponPromo) {
      appliedPromoId = couponPromo.id;
      promoCode = couponPromo.couponCode || '';
      discountTypeLabel = couponPromo.couponCode ? `Cupom ${couponPromo.couponCode}` : couponPromo.title;
    }
  } else {
    // Do not stack: pick manual coupon if it beats or equals first-purchase discount (or if first purchase ineligible),
    // otherwise apply automatic first-purchase discount.
    if (couponCandidateCents > firstCandidateCents && couponPromo) {
      couponDiscountCents = couponCandidateCents;
      appliedPromoId = couponPromo.id;
      promoCode = couponPromo.couponCode || '';
      discountTypeLabel = couponPromo.couponCode ? `Cupom ${couponPromo.couponCode}` : couponPromo.title;
    } else if (firstCandidateCents > 0 && firstRule) {
      firstPurchaseDiscountCents = firstCandidateCents;
      appliedPromoId = firstRule.promotion?.id ?? null;
      promoCode = firstRule.promotion?.couponCode || 'PRIMEIRACOMPRA';
      discountTypeLabel = firstRule.label;
    } else if (couponCandidateCents > 0 && couponPromo) {
      couponDiscountCents = couponCandidateCents;
      appliedPromoId = couponPromo.id;
      promoCode = couponPromo.couponCode || '';
      discountTypeLabel = couponPromo.couponCode ? `Cupom ${couponPromo.couponCode}` : couponPromo.title;
    }
  }

  const discountCents = Math.min(
    subtotalCents,
    firstPurchaseDiscountCents + couponDiscountCents,
  );
  const totalCents = Math.max(
    0,
    subtotalCents - discountCents + deliveryFeeCents + otherFeesCents,
  );

  return {
    subtotalCents,
    deliveryFeeCents,
    otherFeesCents,
    firstPurchaseDiscountCents,
    couponDiscountCents,
    discountCents,
    totalCents,
    subtotal: fromCents(subtotalCents),
    deliveryFee: fromCents(deliveryFeeCents),
    otherFees: fromCents(otherFeesCents),
    firstPurchaseDiscount: fromCents(firstPurchaseDiscountCents),
    couponDiscount: fromCents(couponDiscountCents),
    discount: fromCents(discountCents),
    total: fromCents(totalCents),
    appliedFirstPurchase: firstPurchaseDiscountCents > 0,
    appliedPromoId,
    promoCode,
    discountTypeLabel,
    couponRejectedReason,
  };
}

/**
 * Pure historical check against a list of orders (for admin backfill, tests, and account history).
 */
export function evaluateCustomerEligibilityFromOrders(
  rawPhone: string,
  customerUid: string | null,
  orders: OrderRecord[],
): {
  status: CustomerPurchaseType;
  phoneKey: string;
  matchingOrderIds: string[];
} {
  const phoneKey = normalizeCanonicalPhone(rawPhone);
  const matchingOrderIds: string[] = [];

  for (const ord of orders) {
    if (!isOrderValidPurchase(ord)) continue;
    const phoneMatch = phoneKey ? arePhonesEquivalent(phoneKey, ord.normalizedPhone || ord.customerPhone) : false;
    const uidMatch = Boolean(customerUid && ord.customerUid && ord.customerUid === customerUid);
    if (phoneMatch || uidMatch) {
      matchingOrderIds.push(ord.id);
    }
  }

  return {
    status: matchingOrderIds.length === 0 ? 'first_purchase' : 'recurrent',
    phoneKey,
    matchingOrderIds,
  };
}

export interface DiscountHistoryRow {
  orderId: string;
  orderCode: string;
  customerName: string;
  customerPhone: string;
  normalizedPhone: string;
  customerType: CustomerPurchaseType;
  discountTypeLabel: string;
  promoCode: string;
  subtotalCents: number;
  discountCents: number;
  firstPurchaseDiscountCents: number;
  couponDiscountCents: number;
  deliveryFeeCents: number;
  totalCents: number;
  status: OrderRecord['status'];
  createdAtMs: number;
}

export interface AdminDiscountAnalytics {
  firstPurchaseCustomersCount: number;
  recurrentCustomersCount: number;
  totalDiscountsGrantedCount: number;
  totalDiscountValueCents: number;
  totalFirstPurchaseDiscountCents: number;
  totalCouponDiscountCents: number;
  historyRows: DiscountHistoryRow[];
}

function getOrderTimeMs(createdAt: unknown): number {
  if (!createdAt) return 0;
  if (typeof createdAt === 'object' && createdAt !== null && 'seconds' in createdAt) {
    return Number((createdAt as { seconds: number }).seconds) * 1000;
  }
  if (typeof createdAt === 'number') return createdAt;
  if (typeof createdAt === 'string') {
    const t = Date.parse(createdAt);
    return Number.isNaN(t) ? 0 : t;
  }
  return 0;
}

/**
 * Computes admin analytics across non-cancelled orders:
 * - distinct first-purchase vs recurrent customers
 * - total discount count and R$ amount
 * - chronological discount usage history
 */
export function buildDiscountAnalytics(orders: OrderRecord[]): AdminDiscountAnalytics {
  const validOrders = orders
    .filter((o) => o.status !== 'cancelled')
    .slice()
    .sort((a, b) => getOrderTimeMs(a.createdAt) - getOrderTimeMs(b.createdAt));

  const orderCountByPhone = new Map<string, number>();
  const firstOrderIdByPhone = new Map<string, string>();

  for (const ord of validOrders) {
    const phoneKey =
      normalizeCanonicalPhone(ord.normalizedPhone || ord.customerPhone) ||
      (ord.customerUid ? `uid_${ord.customerUid}` : `ord_${ord.id}`);
    orderCountByPhone.set(phoneKey, (orderCountByPhone.get(phoneKey) ?? 0) + 1);
    if (!firstOrderIdByPhone.has(phoneKey)) {
      firstOrderIdByPhone.set(phoneKey, ord.id);
    }
  }

  let firstPurchaseCustomersCount = 0;
  let recurrentCustomersCount = 0;
  for (const count of orderCountByPhone.values()) {
    if (count === 1) firstPurchaseCustomersCount += 1;
    else if (count > 1) recurrentCustomersCount += 1;
  }

  let totalDiscountsGrantedCount = 0;
  let totalDiscountValueCents = 0;
  let totalFirstPurchaseDiscountCents = 0;
  let totalCouponDiscountCents = 0;
  const historyRows: DiscountHistoryRow[] = [];

  for (const ord of validOrders) {
    const phoneKey =
      normalizeCanonicalPhone(ord.normalizedPhone || ord.customerPhone) ||
      (ord.customerUid ? `uid_${ord.customerUid}` : `ord_${ord.id}`);
    const discountCents = toCents(ord.discount);
    const inferredFirstPurchase =
      ord.customerType === 'first_purchase' ||
      (!ord.customerType && firstOrderIdByPhone.get(phoneKey) === ord.id);
    const firstPurchaseDiscountCents =
      typeof ord.firstPurchaseDiscount === 'number'
        ? toCents(ord.firstPurchaseDiscount)
        : ord.promoCode === 'PRIMEIRACOMPRA'
          ? discountCents
          : 0;
    const couponDiscountCents =
      typeof ord.couponDiscount === 'number'
        ? toCents(ord.couponDiscount)
        : Math.max(0, discountCents - firstPurchaseDiscountCents);

    if (discountCents > 0) {
      totalDiscountsGrantedCount += 1;
      totalDiscountValueCents += discountCents;
      totalFirstPurchaseDiscountCents += firstPurchaseDiscountCents;
      totalCouponDiscountCents += couponDiscountCents;

      historyRows.push({
        orderId: ord.id,
        orderCode: ord.orderCode || ord.id.slice(-4).toUpperCase(),
        customerName: ord.customerName,
        customerPhone: ord.customerPhone,
        normalizedPhone: phoneKey,
        customerType: inferredFirstPurchase ? 'first_purchase' : 'recurrent',
        discountTypeLabel:
          ord.discountTypeLabel ||
          (firstPurchaseDiscountCents > 0
            ? 'Desconto 1ª Compra'
            : ord.promoCode
              ? `Cupom ${ord.promoCode}`
              : 'Desconto aplicado'),
        promoCode: ord.promoCode || '',
        subtotalCents: toCents(ord.subtotal),
        discountCents,
        firstPurchaseDiscountCents,
        couponDiscountCents,
        deliveryFeeCents: toCents(ord.deliveryFee),
        totalCents: toCents(ord.total),
        status: ord.status,
        createdAtMs: getOrderTimeMs(ord.createdAt),
      });
    }
  }

  historyRows.sort((a, b) => b.createdAtMs - a.createdAtMs);

  return {
    firstPurchaseCustomersCount,
    recurrentCustomersCount,
    totalDiscountsGrantedCount,
    totalDiscountValueCents,
    totalFirstPurchaseDiscountCents,
    totalCouponDiscountCents,
    historyRows,
  };
}
