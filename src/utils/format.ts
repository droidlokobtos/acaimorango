import type {
  CartItem,
  DeliveryType,
  OrderRecord,
  PaymentMethod,
  Product,
  ProductSize,
  Promotion,
  Topping,
} from '../types/index.ts';
import {
  calculatePromotionDiscountCents,
  fromCents,
  isPromotionExpired,
  toCents,
} from './discountEngine.ts';

export function formatCurrency(value: number): string {
  return value.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

export function sanitizeImageUrl(url: string | null | undefined, fallback: string): string {
  if (!url) return fallback;
  const trimmed = url.trim();
  if (trimmed.startsWith('/src/assets/')) return trimmed;
  if (/^data:image\/(jpeg|jpg|png|webp);base64,[a-zA-Z0-9+/=]+$/.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return trimmed;
    }
  } catch {
    return fallback;
  }
  return fallback;
}

export function sanitizeHexColor(color: string | null | undefined, fallback: string): string {
  if (!color) return fallback;
  const trimmed = color.trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed : fallback;
}

export function isValidRioGrandeDoSulCEP(cep: string): boolean {
  const digits = cep.replace(/\D/g, '');
  // Rio Grande do Sul CEPs range strictly from 90000-000 to 99999-999
  return /^9\d{7}$/.test(digits);
}

export function formatCEP(cep: string): string {
  const digits = cep.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 5) return digits;
  return `${digits.slice(0, 5)}-${digits.slice(5)}`;
}

export async function compressImageToDataUrl(
  file: File,
  maxWidth = 900,
  quality = 0.78,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Falha ao ler imagem.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Arquivo de imagem inválido.'));
      img.onload = () => {
        const scale = Math.min(1, maxWidth / img.width);
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas não disponível.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        if (dataUrl.length > 140000) {
          resolve(canvas.toDataURL('image/jpeg', 0.55));
        } else {
          resolve(dataUrl);
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function getEffectiveBasePrice(product: Product): number {
  if (product.promoPrice !== null && product.promoPrice >= 0 && product.promoPrice < product.basePrice) {
    return product.promoPrice;
  }
  return product.basePrice;
}

export function calculateExtraToppingsCost(
  freeToppings: Topping[],
  premiumToppings: Topping[],
  freeLimit: number,
): number {
  let extraCost = 0;

  if (freeToppings.length > freeLimit) {
    const paidOverflow = freeToppings.slice(freeLimit);
    for (const topping of paidOverflow) {
      extraCost += topping.extraPrice;
    }
  }

  for (const prem of premiumToppings) {
    extraCost += prem.extraPrice;
  }

  return Number(extraCost.toFixed(2));
}

export function calculateCustomizedUnitPrice(
  product: Product,
  size: ProductSize,
  freeToppings: Topping[],
  premiumToppings: Topping[],
): number {
  const base = getEffectiveBasePrice(product);
  const sizeDelta = size?.priceDelta ?? 0;
  const toppingsExtra = calculateExtraToppingsCost(
    freeToppings,
    premiumToppings,
    product.freeToppingsLimit,
  );
  return Number((base + sizeDelta + toppingsExtra).toFixed(2));
}

export function calculatePromoDiscount(
  subtotal: number,
  appliedPromotion: Promotion | null,
): number {
  if (!appliedPromotion || !appliedPromotion.active) return 0;
  if (isPromotionExpired(appliedPromotion)) return 0;
  if (subtotal <= 0) return 0;
  const { discountCents } = calculatePromotionDiscountCents(
    [{ productId: appliedPromotion.productId || 'cart', quantity: 1, unitPrice: subtotal }],
    appliedPromotion,
  );
  return fromCents(Math.min(toCents(subtotal), discountCents));
}

export function normalizePhoneForWhatsApp(rawPhone: string): string {
  const digits = rawPhone.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('55') && digits.length >= 12) return digits;
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

export const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  pix: 'PIX',
  cash: 'Dinheiro',
  debit: 'Cartão de débito',
  credit: 'Cartão de crédito',
};

export interface WhatsAppMessageParams {
  orderCode: string;
  storeName: string;
  customerName: string;
  customerPhone: string;
  deliveryType: DeliveryType;
  cep: string;
  street: string;
  number: string;
  neighborhood: string;
  city: string;
  complement: string;
  reference: string;
  paymentMethod: PaymentMethod;
  needsChange: boolean;
  changeFor: number;
  items: CartItem[];
  subtotal: number;
  deliveryFee: number;
  otherFees?: number;
  discount: number;
  discountTypeLabel?: string;
  total: number;
  promoCode: string;
  neighborhoodOutsideZone: boolean;
}

export function buildWhatsAppOrderMessage(params: WhatsAppMessageParams): string {
  const lines: string[] = [];
  const titleName = (params.storeName || 'AÇAÍ DA MORANGO').toUpperCase();

  lines.push(`🥤 NOVO PEDIDO #${params.orderCode} — ${titleName}`);
  lines.push('');
  lines.push(`👤 Cliente: ${params.customerName}`);
  lines.push(`📞 Telefone: ${params.customerPhone}`);
  lines.push('');
  lines.push('📦 ITENS DO PEDIDO');
  lines.push('');

  for (const item of params.items) {
    const lineTotal = item.unitPrice * item.quantity;
    lines.push(
      `${item.quantity}x ${item.product.name} (${item.selectedSize.label}) — ${formatCurrency(lineTotal)}`,
    );
    for (const t of item.selectedFreeToppings) {
      lines.push(`- ${t.name}`);
    }
    for (const p of item.selectedPremiumToppings) {
      lines.push(`- ${p.name} (Adicional)`);
    }
    if (item.notes.trim()) {
      lines.push(`Obs: ${item.notes.trim()}`);
    }
    lines.push('');
  }

  if (params.deliveryType === 'pickup') {
    lines.push('🏪 MODALIDADE: RETIRADA NO ESTABELECIMENTO (RS)');
  } else {
    lines.push('📍 ENDEREÇO DE ENTREGA (RIO GRANDE DO SUL)');
    lines.push(`Rua: ${params.street}`);
    lines.push(`Número: ${params.number}`);
    lines.push(`Bairro: ${params.neighborhood}`);
    lines.push(`Cidade/UF: ${params.city} - RS`);
    if (params.cep.trim()) lines.push(`CEP: ${params.cep}`);
    if (params.complement.trim()) lines.push(`Complemento: ${params.complement}`);
    if (params.reference.trim()) lines.push(`Referência: ${params.reference}`);
  }

  lines.push('');
  lines.push('💳 PAGAMENTO');
  lines.push(`Forma de pagamento: ${PAYMENT_LABELS[params.paymentMethod]}`);
  if (params.paymentMethod === 'cash') {
    lines.push(
      params.needsChange && params.changeFor > 0
        ? `Troco: Para ${formatCurrency(params.changeFor)}`
        : 'Troco: Não precisa',
    );
  }

  lines.push('');
  lines.push('---');
  lines.push(`Subtotal dos produtos: ${formatCurrency(params.subtotal)}`);
  if (params.discount > 0) {
    const label = params.discountTypeLabel || (params.promoCode ? `Cupom ${params.promoCode}` : 'Desconto aplicado');
    lines.push(`Desconto (${label}): -${formatCurrency(params.discount)}`);
  }
  if (params.deliveryType === 'pickup') {
    lines.push('Taxa de entrega: Retirada (R$ 0,00)');
  } else if (params.neighborhoodOutsideZone) {
    lines.push('Taxa de entrega: A consultar disponibilidade/taxa pelo WhatsApp');
  } else {
    lines.push(`Taxa de entrega: ${formatCurrency(params.deliveryFee)}`);
  }
  if ((params.otherFees ?? 0) > 0) {
    lines.push(`Outras taxas: ${formatCurrency(params.otherFees || 0)}`);
  }
  lines.push(`TOTAL FINAL: ${formatCurrency(params.total)}`);
  lines.push('');
  lines.push(`Obrigado por escolher o ${titleName}! 💜`);

  return lines.join('\n');
}

export function buildFormattedOrderAddress(
  order: Pick<OrderRecord, 'street' | 'number' | 'neighborhood' | 'city' | 'state' | 'cep'>,
): string {
  const parts = [
    order.street && order.number ? `${order.street}, ${order.number}` : order.street,
    order.neighborhood,
    order.city ? `${order.city} - ${order.state || 'RS'}` : 'Rio Grande do Sul - RS',
    order.cep,
    'Brasil',
  ]
    .map((p) => (p || '').trim())
    .filter(Boolean);
  return parts.join(', ');
}

export function buildGoogleMapsAddressUrl(
  order: Pick<OrderRecord, 'street' | 'number' | 'neighborhood' | 'city' | 'state' | 'cep'>,
): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    buildFormattedOrderAddress(order),
  )}`;
}

export function buildGoogleMapsDirectionsUrl(
  order: Pick<OrderRecord, 'street' | 'number' | 'neighborhood' | 'city' | 'state' | 'cep'>,
  originCoords?: { lat: number; lng: number } | string | null,
): string {
  const destination = encodeURIComponent(buildFormattedOrderAddress(order));
  let originParam = '';
  if (typeof originCoords === 'string' && originCoords.trim()) {
    originParam = `&origin=${encodeURIComponent(originCoords.trim())}`;
  } else if (
    originCoords &&
    typeof originCoords === 'object' &&
    typeof originCoords.lat === 'number' &&
    typeof originCoords.lng === 'number'
  ) {
    originParam = `&origin=${originCoords.lat},${originCoords.lng}`;
  }
  return `https://www.google.com/maps/dir/?api=1${originParam}&destination=${destination}&travelmode=driving`;
}

export function calculateDistanceMeters(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function buildCourierWhatsAppMessage(
  order: OrderRecord,
  storeName: string,
  courierName?: string,
): string {
  const lines: string[] = [];
  const titleName = (storeName || 'AÇAÍ DA MORANGO').toUpperCase();
  const orderCode = order.orderCode || order.id.slice(-4).toUpperCase();

  lines.push(`🛵 *NOVA ENTREGA #${orderCode} — ${titleName}*`);
  if (courierName?.trim()) {
    lines.push(`Entregador: ${courierName.trim()}`);
  }
  lines.push('');
  lines.push(`👤 *Cliente:* ${order.customerName}`);
  lines.push(`📞 *Telefone/WhatsApp:* ${order.customerPhone}`);
  lines.push('');

  if (order.deliveryType === 'pickup') {
    lines.push('🏪 *MODALIDADE:* RETIRADA NA LOJA');
  } else {
    lines.push('📍 *ENDEREÇO COMPLETO (RS)*');
    lines.push(`Rua: ${order.street}, ${order.number}`);
    if (order.complement?.trim()) lines.push(`Complemento: ${order.complement.trim()}`);
    lines.push(`Bairro: ${order.neighborhood}`);
    lines.push(`Cidade/UF: ${order.city} - ${order.state || 'RS'}`);
    if (order.cep?.trim()) lines.push(`CEP: ${order.cep.trim()}`);
    if (order.reference?.trim()) lines.push(`Referência: ${order.reference.trim()}`);
    lines.push(`🗺️ Rota no Mapa: ${buildGoogleMapsAddressUrl(order)}`);
  }

  lines.push('');
  lines.push('📦 *ITENS DO PEDIDO*');
  for (const item of order.items || []) {
    lines.push(`• ${item.quantity}x ${item.productName} (${item.sizeLabel})`);
    if (item.toppings?.length) {
      lines.push(`  Acomp: ${item.toppings.join(', ')}`);
    }
    if (item.premiumToppings?.length) {
      lines.push(`  Adicionais: ${item.premiumToppings.join(', ')}`);
    }
    if (item.notes?.trim()) {
      lines.push(`  Obs: ${item.notes.trim()}`);
    }
  }

  lines.push('');
  lines.push('💳 *PAGAMENTO / COBRANÇA*');
  lines.push(`Forma: ${PAYMENT_LABELS[order.paymentMethod]}`);
  if (order.paymentMethod === 'cash') {
    if (order.needsChange && order.changeFor > 0) {
      const changeReturn = Math.max(0, order.changeFor - order.total);
      lines.push(
        `Troco para: ${formatCurrency(order.changeFor)} (LEVAR ${formatCurrency(changeReturn)} DE TROCO)`,
      );
    } else {
      lines.push('Troco: Não precisa');
    }
  }
  if (order.discount > 0) {
    const discLabel = order.discountTypeLabel || (order.promoCode ? `Cupom ${order.promoCode}` : 'Desconto');
    lines.push(`Desconto (${discLabel}): -${formatCurrency(order.discount)}`);
  }
  lines.push(`Taxa de entrega: ${formatCurrency(order.deliveryFee)}`);
  if ((order.otherFees ?? 0) > 0) {
    lines.push(`Outras taxas: ${formatCurrency(order.otherFees || 0)}`);
  }
  lines.push(`*TOTAL A RECEBER: ${formatCurrency(order.total)}*`);
  lines.push('');
  lines.push('Bom trabalho e boa entrega! 💜');

  return lines.join('\n');
}

export function buildCourierWhatsAppHref(
  order: OrderRecord,
  courierPhone: string,
  storeName: string,
  courierName?: string,
): string {
  const cleanPhone = normalizePhoneForWhatsApp(courierPhone);
  if (!cleanPhone) return '';
  const text = buildCourierWhatsAppMessage(order, storeName, courierName);
  return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`;
}

export function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 75) || 'categoria'
  );
}
