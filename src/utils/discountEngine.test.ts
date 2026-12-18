import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_STORE_SETTINGS } from '../data/defaultCatalog.ts';
import type { FirstPurchaseClaim, OrderRecord, Promotion, StoreSettings } from '../types/index.ts';
import {
  arePhonesEquivalent,
  buildDiscountAnalytics,
  calculateOrderPricing,
  calculatePromotionDiscountCents,
  evaluateCustomerEligibilityFromOrders,
  getAlternateBrazilPhoneKey,
  normalizeCanonicalPhone,
  resolveFirstPurchaseRule,
} from './discountEngine.ts';

/**
 * In-memory atomic checkout simulator mirroring `createOrder`, `updateOrderStatus`
 * (cancel claim release), and `checkPhoneFirstPurchaseEligibility` from firestoreService.ts.
 */
class FirstPurchaseTransactionSimulator {
  orders = new Map<string, OrderRecord>();
  claims = new Map<string, FirstPurchaseClaim>();

  createOrderTx(params: {
    orderId: string;
    orderCode: string;
    customerUid: string | null;
    customerName: string;
    customerPhone: string;
    lines: Array<{ productId: string; quantity: number; unitPrice: number }>;
    deliveryType: 'delivery' | 'pickup';
    deliveryFeeReais: number;
    otherFeesReais?: number;
    settings: StoreSettings;
    promotions: Promotion[];
    appliedCouponPromo: Promotion | null;
    expectFirstPurchaseDiscount?: boolean;
  }): OrderRecord {
    const phoneKey = normalizeCanonicalPhone(params.customerPhone);
    if (!phoneKey) throw new Error('Telefone inválido');

    const altPhoneKey = getAlternateBrazilPhoneKey(phoneKey);
    const phoneClaim = this.claims.get(phoneKey);
    const altClaim = altPhoneKey ? this.claims.get(altPhoneKey) : undefined;
    const uidClaim = params.customerUid ? this.claims.get(`uid_${params.customerUid}`) : undefined;

    const uidHasValidHistory = params.customerUid
      ? Array.from(this.orders.values()).some(
          (o) => o.customerUid === params.customerUid && o.status !== 'cancelled',
        )
      : false;

    const isEligible =
      phoneClaim?.status !== 'active' &&
      altClaim?.status !== 'active' &&
      uidClaim?.status !== 'active' &&
      !uidHasValidHistory;

    if (params.expectFirstPurchaseDiscount && !isEligible) {
      throw new Error('FIRST_PURCHASE_CONFLICT');
    }

    const pricing = calculateOrderPricing({
      lines: params.lines,
      deliveryType: params.deliveryType,
      deliveryFeeReais: params.deliveryFeeReais,
      otherFeesReais: params.otherFeesReais ?? 0,
      settings: params.settings,
      promotions: params.promotions,
      appliedCouponPromo: params.appliedCouponPromo,
      isFirstPurchaseEligible: isEligible,
    });

    const record: OrderRecord = {
      id: params.orderId,
      orderCode: params.orderCode,
      customerUid: params.customerUid,
      customerName: params.customerName,
      customerPhone: params.customerPhone,
      normalizedPhone: phoneKey,
      customerType: isEligible ? 'first_purchase' : 'recurrent',
      deliveryType: params.deliveryType,
      cep: '90010000',
      street: 'Rua da Praia',
      number: '100',
      neighborhood: 'Centro',
      city: 'Porto Alegre',
      state: 'RS',
      complement: '',
      reference: '',
      paymentMethod: 'pix',
      needsChange: false,
      changeFor: 0,
      items: params.lines.map((l, idx) => ({
        productId: l.productId,
        productName: `Item ${idx + 1}`,
        sizeLabel: '500ml',
        toppings: [],
        premiumToppings: [],
        notes: '',
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        lineTotal: Number((l.quantity * l.unitPrice).toFixed(2)),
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
      createdAt: { seconds: 1766000000 + this.orders.size * 60 },
    };

    this.orders.set(params.orderId, record);

    if (phoneClaim?.status !== 'active') {
      this.claims.set(phoneKey, {
        id: phoneKey,
        claimType: 'phone',
        phoneKey,
        customerUid: params.customerUid,
        orderId: params.orderId,
        orderCode: params.orderCode,
        discountAppliedCents: pricing.firstPurchaseDiscountCents,
        status: 'active',
      });
    }

    if (params.customerUid && uidClaim?.status !== 'active') {
      this.claims.set(`uid_${params.customerUid}`, {
        id: `uid_${params.customerUid}`,
        claimType: 'uid',
        phoneKey,
        customerUid: params.customerUid,
        orderId: params.orderId,
        orderCode: params.orderCode,
        discountAppliedCents: pricing.firstPurchaseDiscountCents,
        status: 'active',
      });
    }

    return record;
  }

  cancelOrderTx(orderId: string) {
    const existing = this.orders.get(orderId);
    if (!existing) return;
    this.orders.set(orderId, { ...existing, status: 'cancelled' });

    const pClaim = this.claims.get(existing.normalizedPhone || '');
    if (pClaim && pClaim.orderId === orderId) {
      this.claims.set(pClaim.id, { ...pClaim, status: 'released' });
    }
    if (existing.customerUid) {
      const uClaim = this.claims.get(`uid_${existing.customerUid}`);
      if (uClaim && uClaim.orderId === orderId) {
        this.claims.set(uClaim.id, { ...uClaim, status: 'released' });
      }
    }
  }
}

const SETTINGS_10_PCT: StoreSettings = {
  ...DEFAULT_STORE_SETTINGS,
  firstPurchaseDiscountEnabled: true,
  firstPurchaseDiscountType: 'percentage',
  firstPurchaseDiscountValue: 10,
  firstPurchaseAllowStackWithCoupon: false,
};

test('1. Primeira compra elegível aplica desconto real no subtotal, entrega e total gravado no banco', () => {
  const sim = new FirstPurchaseTransactionSimulator();
  const order = sim.createOrderTx({
    orderId: 'ord_1',
    orderCode: 'AM-1001',
    customerUid: null,
    customerName: 'Ana Clara',
    customerPhone: '(51) 99999-1111',
    lines: [{ productId: 'prod_1', quantity: 2, unitPrice: 25 }],
    deliveryType: 'delivery',
    deliveryFeeReais: 6,
    settings: SETTINGS_10_PCT,
    promotions: [],
    appliedCouponPromo: null,
    expectFirstPurchaseDiscount: true,
  });

  // Subtotal 50,00 - Desconto 5,00 + Entrega 6,00 = 51,00
  assert.equal(order.customerType, 'first_purchase');
  assert.equal(order.subtotal, 50);
  assert.equal(order.discount, 5);
  assert.equal(order.firstPurchaseDiscount, 5);
  assert.equal(order.deliveryFee, 6);
  assert.equal(order.total, 51);
});

test('2. Cliente recorrente é bloqueado de reutilizar benefício de primeira compra', () => {
  const sim = new FirstPurchaseTransactionSimulator();
  sim.createOrderTx({
    orderId: 'ord_1',
    orderCode: 'AM-1001',
    customerUid: null,
    customerName: 'Bruno',
    customerPhone: '51999992222',
    lines: [{ productId: 'prod_1', quantity: 1, unitPrice: 50 }],
    deliveryType: 'delivery',
    deliveryFeeReais: 6,
    settings: SETTINGS_10_PCT,
    promotions: [],
    appliedCouponPromo: null,
  });

  const firstOnlyCoupon: Promotion = {
    id: 'promo_fp',
    title: 'Primeira Compra 15%',
    description: 'Exclusivo primeira compra',
    discountType: 'percentage',
    discountValue: 15,
    productId: null,
    couponCode: 'BEMVINDO15',
    expiresAt: null,
    isFirstPurchaseOnly: true,
    active: true,
  };

  // Tentativa forjada esperando desconto de primeira compra deve falhar
  assert.throws(
    () =>
      sim.createOrderTx({
        orderId: 'ord_2_forged',
        orderCode: 'AM-1002',
        customerUid: null,
        customerName: 'Bruno',
        customerPhone: '51999992222',
        lines: [{ productId: 'prod_1', quantity: 1, unitPrice: 50 }],
        deliveryType: 'delivery',
        deliveryFeeReais: 6,
        settings: SETTINGS_10_PCT,
        promotions: [firstOnlyCoupon],
        appliedCouponPromo: firstOnlyCoupon,
        expectFirstPurchaseDiscount: true,
      }),
    /FIRST_PURCHASE_CONFLICT/,
  );

  // Novo pedido como recorrente segue sem desconto de 1ª compra e bloqueia cupom exclusivo
  const secondOrder = sim.createOrderTx({
    orderId: 'ord_2',
    orderCode: 'AM-1003',
    customerUid: null,
    customerName: 'Bruno',
    customerPhone: '51999992222',
    lines: [{ productId: 'prod_1', quantity: 1, unitPrice: 50 }],
    deliveryType: 'delivery',
    deliveryFeeReais: 6,
    settings: SETTINGS_10_PCT,
    promotions: [firstOnlyCoupon],
    appliedCouponPromo: firstOnlyCoupon,
    expectFirstPurchaseDiscount: false,
  });

  assert.equal(secondOrder.customerType, 'recurrent');
  assert.equal(secondOrder.discount, 0);
  assert.equal(secondOrder.total, 56);
});

test('3. Normalização de telefone trata formatos equivalentes (com/sem +55, máscara, zero inicial e 8/9 dígitos)', () => {
  assert.equal(normalizeCanonicalPhone('(51) 99888-7766'), '51998887766');
  assert.equal(normalizeCanonicalPhone('+55 51 99888-7766'), '51998887766');
  assert.equal(normalizeCanonicalPhone('051 998887766'), '51998887766');
  assert.equal(arePhonesEquivalent('+55 (51) 99888-7766', '5198887766'), true);

  const sim = new FirstPurchaseTransactionSimulator();
  sim.createOrderTx({
    orderId: 'ord_fmt1',
    orderCode: 'AM-2001',
    customerUid: null,
    customerName: 'Carla',
    customerPhone: '+55 (51) 99888-7766',
    lines: [{ productId: 'prod_1', quantity: 1, unitPrice: 40 }],
    deliveryType: 'delivery',
    deliveryFeeReais: 5,
    settings: SETTINGS_10_PCT,
    promotions: [],
    appliedCouponPromo: null,
  });

  // Segunda tentativa usando formato alternativo sem +55 e sem o dígito 9
  const retry = sim.createOrderTx({
    orderId: 'ord_fmt2',
    orderCode: 'AM-2002',
    customerUid: null,
    customerName: 'Carla',
    customerPhone: '5198887766',
    lines: [{ productId: 'prod_1', quantity: 1, unitPrice: 40 }],
    deliveryType: 'delivery',
    deliveryFeeReais: 5,
    settings: SETTINGS_10_PCT,
    promotions: [],
    appliedCouponPromo: null,
  });

  assert.equal(retry.customerType, 'recurrent');
  assert.equal(retry.discount, 0);
  assert.equal(retry.total, 45);
});

test('4. Pedido cancelado NÃO consome direito à primeira compra e libera trava', () => {
  const sim = new FirstPurchaseTransactionSimulator();
  sim.createOrderTx({
    orderId: 'ord_cancel_1',
    orderCode: 'AM-3001',
    customerUid: 'uid_diego',
    customerName: 'Diego',
    customerPhone: '51991112233',
    lines: [{ productId: 'prod_1', quantity: 1, unitPrice: 50 }],
    deliveryType: 'delivery',
    deliveryFeeReais: 6,
    settings: SETTINGS_10_PCT,
    promotions: [],
    appliedCouponPromo: null,
  });

  // Cancela pedido antes de nova tentativa
  sim.cancelOrderTx('ord_cancel_1');

  const hist = evaluateCustomerEligibilityFromOrders(
    '51991112233',
    'uid_diego',
    Array.from(sim.orders.values()),
  );
  assert.equal(hist.status, 'first_purchase');

  const validOrder = sim.createOrderTx({
    orderId: 'ord_valid_2',
    orderCode: 'AM-3002',
    customerUid: 'uid_diego',
    customerName: 'Diego',
    customerPhone: '51991112233',
    lines: [{ productId: 'prod_1', quantity: 1, unitPrice: 50 }],
    deliveryType: 'delivery',
    deliveryFeeReais: 6,
    settings: SETTINGS_10_PCT,
    promotions: [],
    appliedCouponPromo: null,
    expectFirstPurchaseDiscount: true,
  });

  assert.equal(validOrder.customerType, 'first_purchase');
  assert.equal(validOrder.firstPurchaseDiscount, 5);
  assert.equal(validOrder.total, 51);
});

test('5. Pedidos simultâneos com o mesmo telefone concedem benefício apenas uma vez', () => {
  const sim = new FirstPurchaseTransactionSimulator();
  const payload = {
    customerUid: null,
    customerName: 'Eduarda',
    customerPhone: '(51) 99777-6655',
    lines: [{ productId: 'prod_1', quantity: 1, unitPrice: 50 }],
    deliveryType: 'delivery' as const,
    deliveryFeeReais: 6,
    settings: SETTINGS_10_PCT,
    promotions: [],
    appliedCouponPromo: null,
    expectFirstPurchaseDiscount: true,
  };

  const first = sim.createOrderTx({ ...payload, orderId: 'sim_1', orderCode: 'AM-4001' });
  assert.equal(first.firstPurchaseDiscount, 5);

  // Segundo envio simultâneo acreditando que ainda é 1ª compra é bloqueado pela transação
  assert.throws(
    () => sim.createOrderTx({ ...payload, orderId: 'sim_2', orderCode: 'AM-4002' }),
    /FIRST_PURCHASE_CONFLICT/,
  );
});

test('6. Alteração de produtos e quantidades recalcula subtotal, desconto e total sem erro de centavos', () => {
  const ruleFixed5: StoreSettings = {
    ...DEFAULT_STORE_SETTINGS,
    firstPurchaseDiscountEnabled: true,
    firstPurchaseDiscountType: 'fixed',
    firstPurchaseDiscountValue: 5,
  };

  const step1 = calculateOrderPricing({
    lines: [{ productId: 'p1', quantity: 1, unitPrice: 19.9 }],
    deliveryType: 'delivery',
    deliveryFeeReais: 6,
    settings: ruleFixed5,
    promotions: [],
    appliedCouponPromo: null,
    isFirstPurchaseEligible: true,
  });
  assert.equal(step1.subtotal, 19.9);
  assert.equal(step1.discount, 5);
  assert.equal(step1.total, 20.9);

  // Adiciona mais um item de 12,35 -> Subtotal 32,25 - 5,00 + 6,00 = 33,25
  const step2 = calculateOrderPricing({
    lines: [
      { productId: 'p1', quantity: 1, unitPrice: 19.9 },
      { productId: 'p2', quantity: 1, unitPrice: 12.35 },
    ],
    deliveryType: 'delivery',
    deliveryFeeReais: 6,
    settings: ruleFixed5,
    promotions: [],
    appliedCouponPromo: null,
    isFirstPurchaseEligible: true,
  });
  assert.equal(step2.subtotal, 32.25);
  assert.equal(step2.discount, 5);
  assert.equal(step2.total, 33.25);
});

test('7. Cupons promocionais (percentual, fixo, promo_price, combo e produto específico) e remoção calculam corretamente', () => {
  const promoPriceRule: Promotion = {
    id: 'p_price',
    title: 'Copo Promo',
    description: 'Preço promocional de R$ 18,00 por unidade',
    discountType: 'promo_price',
    discountValue: 18,
    productId: 'prod_copo',
    couponCode: 'COPO18',
    expiresAt: '2099-12-31',
    active: true,
  };

  const res = calculatePromotionDiscountCents(
    [
      { productId: 'prod_copo', quantity: 2, unitPrice: 24 },
      { productId: 'prod_other', quantity: 1, unitPrice: 15 },
    ],
    promoPriceRule,
    '2026-12-17',
  );
  // 2 unidades de 24,00 -> 18,00 cada => economia de 12,00 (1200 centavos)
  assert.equal(res.discountCents, 1200);

  // Cupom expirado no horário de Brasília (validade ontem) retorna 0
  const expiredRes = calculatePromotionDiscountCents(
    [{ productId: 'prod_copo', quantity: 1, unitPrice: 24 }],
    { ...promoPriceRule, expiresAt: '2026-12-16' },
    '2026-12-17',
  );
  assert.equal(expiredRes.discountCents, 0);

  // Remover cupom zera desconto quando cliente é recorrente
  const withoutCoupon = calculateOrderPricing({
    lines: [{ productId: 'prod_copo', quantity: 2, unitPrice: 24 }],
    deliveryType: 'delivery',
    deliveryFeeReais: 6,
    settings: SETTINGS_10_PCT,
    promotions: [promoPriceRule],
    appliedCouponPromo: null,
    isFirstPurchaseEligible: false,
  });
  assert.equal(withoutCoupon.discount, 0);
  assert.equal(withoutCoupon.total, 54);
});

test('8. Troca entre entrega e retirada zera taxa de entrega mantendo o desconto real e outras taxas', () => {
  const deliveryPricing = calculateOrderPricing({
    lines: [{ productId: 'p1', quantity: 1, unitPrice: 50 }],
    deliveryType: 'delivery',
    deliveryFeeReais: 6,
    otherFeesReais: 2,
    settings: SETTINGS_10_PCT,
    promotions: [],
    appliedCouponPromo: null,
    isFirstPurchaseEligible: true,
  });
  assert.equal(deliveryPricing.total, 53); // 50 - 5 + 6 + 2

  const pickupPricing = calculateOrderPricing({
    lines: [{ productId: 'p1', quantity: 1, unitPrice: 50 }],
    deliveryType: 'pickup',
    deliveryFeeReais: 6,
    otherFeesReais: 2,
    settings: SETTINGS_10_PCT,
    promotions: [],
    appliedCouponPromo: null,
    isFirstPurchaseEligible: true,
  });
  assert.equal(pickupPricing.deliveryFee, 0);
  assert.equal(pickupPricing.discount, 5);
  assert.equal(pickupPricing.total, 47); // 50 - 5 + 0 + 2
});

test('9. Cliente autenticado que altera o telefone continua bloqueado pelo histórico da conta (UID)', () => {
  const sim = new FirstPurchaseTransactionSimulator();
  sim.createOrderTx({
    orderId: 'ord_uid_1',
    orderCode: 'AM-5001',
    customerUid: 'uid_marcos',
    customerName: 'Marcos',
    customerPhone: '51995550001',
    lines: [{ productId: 'p1', quantity: 1, unitPrice: 50 }],
    deliveryType: 'delivery',
    deliveryFeeReais: 5,
    settings: SETTINGS_10_PCT,
    promotions: [],
    appliedCouponPromo: null,
  });

  // Mesmo usuário tenta outro número de telefone
  const secondWithDifferentPhone = sim.createOrderTx({
    orderId: 'ord_uid_2',
    orderCode: 'AM-5002',
    customerUid: 'uid_marcos',
    customerName: 'Marcos',
    customerPhone: '51995559999',
    lines: [{ productId: 'p1', quantity: 1, unitPrice: 50 }],
    deliveryType: 'delivery',
    deliveryFeeReais: 5,
    settings: SETTINGS_10_PCT,
    promotions: [],
    appliedCouponPromo: null,
  });

  assert.equal(secondWithDifferentPhone.customerType, 'recurrent');
  assert.equal(secondWithDifferentPhone.firstPurchaseDiscount, 0);
  assert.equal(secondWithDifferentPhone.total, 55);
});

test('10. Preservação da regra existente e analytics administrativos consistentes', () => {
  // Sem desconto inventado quando nada está configurado
  assert.equal(resolveFirstPurchaseRule(DEFAULT_STORE_SETTINGS, []), null);

  // Preserva promoção existente configurada pelo lojista sem sobrescrever valor
  const existingPromo: Promotion = {
    id: 'promo_legacy_fp',
    title: 'Desconto 1ª Compra 7%',
    description: 'Boas-vindas',
    discountType: 'percentage',
    discountValue: 7,
    productId: null,
    couponCode: null,
    expiresAt: null,
    active: true,
  };
  const resolved = resolveFirstPurchaseRule(DEFAULT_STORE_SETTINGS, [existingPromo], '2026-12-17');
  assert.equal(resolved?.discountType, 'percentage');
  assert.equal(resolved?.discountValue, 7);

  const sim = new FirstPurchaseTransactionSimulator();
  sim.createOrderTx({
    orderId: 'a1',
    orderCode: 'AM-6001',
    customerUid: null,
    customerName: 'Cli 1',
    customerPhone: '51991000001',
    lines: [{ productId: 'p1', quantity: 1, unitPrice: 50 }],
    deliveryType: 'delivery',
    deliveryFeeReais: 6,
    settings: SETTINGS_10_PCT,
    promotions: [],
    appliedCouponPromo: null,
  });
  sim.createOrderTx({
    orderId: 'a2',
    orderCode: 'AM-6002',
    customerUid: null,
    customerName: 'Cli 2',
    customerPhone: '51991000002',
    lines: [{ productId: 'p1', quantity: 1, unitPrice: 40 }],
    deliveryType: 'delivery',
    deliveryFeeReais: 6,
    settings: SETTINGS_10_PCT,
    promotions: [],
    appliedCouponPromo: null,
  });
  sim.createOrderTx({
    orderId: 'a3',
    orderCode: 'AM-6003',
    customerUid: null,
    customerName: 'Cli 2',
    customerPhone: '51991000002',
    lines: [{ productId: 'p1', quantity: 1, unitPrice: 40 }],
    deliveryType: 'delivery',
    deliveryFeeReais: 6,
    settings: SETTINGS_10_PCT,
    promotions: [],
    appliedCouponPromo: null,
  });
  sim.createOrderTx({
    orderId: 'a4_cancel',
    orderCode: 'AM-6004',
    customerUid: null,
    customerName: 'Cli Cancel',
    customerPhone: '51991000003',
    lines: [{ productId: 'p1', quantity: 1, unitPrice: 50 }],
    deliveryType: 'delivery',
    deliveryFeeReais: 6,
    settings: SETTINGS_10_PCT,
    promotions: [],
    appliedCouponPromo: null,
  });
  sim.cancelOrderTx('a4_cancel');

  const analytics = buildDiscountAnalytics(Array.from(sim.orders.values()));
  assert.equal(analytics.firstPurchaseCustomersCount, 1); // Cli 1
  assert.equal(analytics.recurrentCustomersCount, 1); // Cli 2 (2 pedidos válidos)
  assert.equal(analytics.totalDiscountsGrantedCount, 2); // a1 (R$5) + a2 (R$4)
  assert.equal(analytics.totalDiscountValueCents, 900); // R$ 9,00 (cancelado excluído)
  assert.equal(analytics.historyRows.length, 2);
});
