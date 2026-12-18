import assert from 'node:assert/strict';
import test from 'node:test';
import { dirtyDozenPayloads } from '../../firestore.rules.test.ts';
import type {
  Courier,
  CourierAcaiBenefit,
  CourierDailyClosing,
  CourierDailyStipend,
  CourierDeliveryLedger,
  CourierPayment,
  OrderRecord,
} from '../types/index.ts';
import {
  ACAI_BENEFIT_ML,
  buildDailyClosingSnapshot,
  computeCourierPeriodBuckets,
  computeStoreFinanceOverview,
  DAILY_STIPEND_CENTS,
  DELIVERY_FEE_CENTS,
  getBrasiliaDateKey,
  reaisInputToCents,
} from './courierFinance.ts';

/**
 * Deterministic in-memory simulator mirroring the Firestore transaction logic
 * in `firestoreService.ts` (`updateOrderStatus` / `advanceOrderStatusByCourier`
 * and `recordCourierPayment`). Used to verify all 10 mandatory business scenarios.
 */
class FinanceLedgerEngine {
  ledgers = new Map<string, CourierDeliveryLedger>();
  stipends = new Map<string, CourierDailyStipend>();
  benefits = new Map<string, CourierAcaiBenefit>();
  payments = new Map<string, CourierPayment>();
  closings = new Map<string, CourierDailyClosing>();

  completeOrder(order: Pick<OrderRecord, 'id' | 'orderCode' | 'status' | 'deliveryType' | 'courierId' | 'courierName' | 'courierEmail' | 'customerName' | 'neighborhood' | 'city'>, dateKey: string) {
    if (order.status !== 'completed') return;
    if (order.deliveryType !== 'delivery') return;
    const courierId = order.courierId || '';
    const courierName = order.courierName || '';
    const courierEmail = (order.courierEmail || '').toLowerCase();
    if (!courierId || !courierEmail) return;

    // 1. Order ledger keyed deterministically by orderId -> never duplicates
    if (!this.ledgers.has(order.id)) {
      this.ledgers.set(order.id, {
        id: order.id,
        orderId: order.id,
        orderCode: order.orderCode,
        courierId,
        courierName,
        courierEmail,
        dateKey,
        amountCents: DELIVERY_FEE_CENTS,
        status: 'active',
        customerName: order.customerName,
        neighborhood: order.neighborhood,
        city: order.city,
        deliveredAt: `${dateKey}T19:00:00Z`,
        createdByEmail: 'admin@loja.com',
      });
    }

    // 2. Daily stipend keyed deterministically by courierId__dateKey -> max 1/day
    const dailyKey = `${courierId}__${dateKey}`;
    if (!this.stipends.has(dailyKey)) {
      this.stipends.set(dailyKey, {
        id: dailyKey,
        courierId,
        courierName,
        courierEmail,
        dateKey,
        amountCents: DAILY_STIPEND_CENTS,
        status: 'active',
        triggerOrderId: order.id,
      });
    }

    // 3. Free 30ml açaí keyed deterministically by courierId__dateKey -> max 1/day
    if (!this.benefits.has(dailyKey)) {
      this.benefits.set(dailyKey, {
        id: dailyKey,
        courierId,
        courierName,
        courierEmail,
        dateKey,
        volumeMl: ACAI_BENEFIT_ML,
        estimatedCostCents: 0,
        status: 'available',
        triggerOrderId: order.id,
        releasedAt: '',
        releasedByEmail: '',
        releasedByName: '',
        notes: '',
      });
    }
  }

  cancelOrder(orderId: string) {
    const existing = this.ledgers.get(orderId);
    if (existing && existing.status === 'active') {
      this.ledgers.set(orderId, { ...existing, status: 'voided' });
    }
  }

  recordPayment(params: {
    courierId: string;
    courierName: string;
    courierEmail: string;
    amountCents: number;
    paymentDate: string;
    paymentMethod: 'pix' | 'cash' | 'bank_transfer' | 'other';
    idempotencyKey: string;
    notes?: string;
  }) {
    const paymentId = `pay_${params.idempotencyKey}`;
    if (this.payments.has(paymentId)) {
      throw new Error('DUPLICATE_PAYMENT');
    }
    this.payments.set(paymentId, {
      id: paymentId,
      courierId: params.courierId,
      courierName: params.courierName,
      courierEmail: params.courierEmail.toLowerCase(),
      amountCents: params.amountCents,
      paymentDate: params.paymentDate,
      paymentMethod: params.paymentMethod,
      notes: params.notes || '',
      closingId: '',
      idempotencyKey: params.idempotencyKey,
      recordedByUid: 'admin_uid',
      recordedByEmail: 'admin@loja.com',
      recordedByName: 'Admin',
      status: 'confirmed',
    });
  }
}

const COURIER_JOAO: Courier = {
  id: 'cour_joao',
  name: 'João Silva',
  whatsappNumber: '51999990001',
  email: 'joao@entregador.com',
  vehicle: 'Moto',
  plate: 'ABC1D23',
  city: 'Porto Alegre',
  assignedNeighborhoods: ['Centro'],
  active: true,
  available: true,
};

const COURIER_MARIA: Courier = {
  id: 'cour_maria',
  name: 'Maria Souza',
  whatsappNumber: '51999990002',
  email: 'maria@entregador.com',
  vehicle: 'Moto',
  plate: 'XYZ9Z99',
  city: 'Porto Alegre',
  assignedNeighborhoods: ['Moinhos de Vento'],
  active: true,
  available: true,
};

test('1. Entregador realiza uma entrega: acrescentar R$ 7,00 + ajuda de custo R$ 30,00 + 1 açaí 30 ml', () => {
  const engine = new FinanceLedgerEngine();
  engine.completeOrder(
    {
      id: 'ord_1',
      orderCode: '1001',
      status: 'completed',
      deliveryType: 'delivery',
      courierId: COURIER_JOAO.id,
      courierName: COURIER_JOAO.name,
      courierEmail: COURIER_JOAO.email,
      customerName: 'Cliente A',
      neighborhood: 'Centro',
      city: 'Porto Alegre',
    },
    '2026-12-17',
  );

  const overview = computeStoreFinanceOverview({
    couriers: [COURIER_JOAO],
    ledgers: Array.from(engine.ledgers.values()),
    stipends: Array.from(engine.stipends.values()),
    benefits: Array.from(engine.benefits.values()),
    payments: [],
    startDateKey: '2026-12-17',
    endDateKey: '2026-12-17',
  });

  assert.equal(overview.rows[0].deliveriesCount, 1);
  assert.equal(overview.rows[0].deliveryPayCents, 700); // R$ 7,00
  assert.equal(overview.rows[0].stipendCents, 3000); // R$ 30,00
  assert.equal(overview.rows[0].periodDueCents, 3700); // R$ 37,00
  assert.equal(overview.rows[0].acaiCount, 1);
});

test('2, 3 e 4. Entregador realiza 10 entregas no dia: R$ 70,00 entregas + R$ 30,00 ajuda de custo (1x) + 1 açaí 30 ml (1x)', () => {
  const engine = new FinanceLedgerEngine();
  for (let i = 1; i <= 10; i += 1) {
    engine.completeOrder(
      {
        id: `ord_day_${i}`,
        orderCode: String(2000 + i),
        status: 'completed',
        deliveryType: 'delivery',
        courierId: COURIER_JOAO.id,
        courierName: COURIER_JOAO.name,
        courierEmail: COURIER_JOAO.email,
        customerName: `Cliente ${i}`,
        neighborhood: 'Centro',
        city: 'Porto Alegre',
      },
      '2026-12-17',
    );
  }

  const overview = computeStoreFinanceOverview({
    couriers: [COURIER_JOAO],
    ledgers: Array.from(engine.ledgers.values()),
    stipends: Array.from(engine.stipends.values()),
    benefits: Array.from(engine.benefits.values()),
    payments: [],
    startDateKey: '2026-12-17',
    endDateKey: '2026-12-17',
  });

  assert.equal(overview.rows[0].deliveriesCount, 10);
  assert.equal(overview.rows[0].deliveryPayCents, 7000); // R$ 70,00
  assert.equal(overview.rows[0].stipendDaysCount, 1);
  assert.equal(overview.rows[0].stipendCents, 3000); // R$ 30,00 apenas 1x
  assert.equal(overview.rows[0].periodDueCents, 10000); // R$ 100,00 total dinheiro
  assert.equal(overview.rows[0].acaiCount, 1); // apenas 1 açaí de 30 ml no dia
});

test('5. Alterar repetidamente o status de pedido entregue, cancelar ou pedido sem entregador não duplica nem remunera indevidamente', () => {
  const engine = new FinanceLedgerEngine();
  const order = {
    id: 'ord_repeat',
    orderCode: '3001',
    status: 'completed' as const,
    deliveryType: 'delivery' as const,
    courierId: COURIER_JOAO.id,
    courierName: COURIER_JOAO.name,
    courierEmail: COURIER_JOAO.email,
    customerName: 'Cliente Repeat',
    neighborhood: 'Centro',
    city: 'Porto Alegre',
  };

  // Repeated completion flips for same orderId
  engine.completeOrder(order, '2026-12-17');
  engine.completeOrder(order, '2026-12-17');
  engine.completeOrder(order, '2026-12-17');

  // Unassigned order & pickup order & cancelled order
  engine.completeOrder(
    { ...order, id: 'ord_no_courier', courierId: '', courierName: '', courierEmail: '' },
    '2026-12-17',
  );
  engine.completeOrder(
    { ...order, id: 'ord_pickup', deliveryType: 'pickup' },
    '2026-12-17',
  );
  engine.completeOrder({ ...order, id: 'ord_to_cancel' }, '2026-12-17');
  engine.cancelOrder('ord_to_cancel');

  const overview = computeStoreFinanceOverview({
    couriers: [COURIER_JOAO],
    ledgers: Array.from(engine.ledgers.values()),
    stipends: Array.from(engine.stipends.values()),
    benefits: Array.from(engine.benefits.values()),
    payments: [],
    startDateKey: '2026-12-17',
    endDateKey: '2026-12-17',
  });

  assert.equal(overview.rows[0].deliveriesCount, 1);
  assert.equal(overview.rows[0].deliveryPayCents, 700);
});

test('6 e 7. Pagamento parcial atualiza saldo corretamente e pagamento integral marca como pago (com proteção contra duplicidade)', () => {
  const engine = new FinanceLedgerEngine();
  for (let i = 1; i <= 10; i += 1) {
    engine.completeOrder(
      {
        id: `ord_p_${i}`,
        orderCode: String(4000 + i),
        status: 'completed',
        deliveryType: 'delivery',
        courierId: COURIER_JOAO.id,
        courierName: COURIER_JOAO.name,
        courierEmail: COURIER_JOAO.email,
        customerName: `Cliente ${i}`,
        neighborhood: 'Centro',
        city: 'Porto Alegre',
      },
      '2026-12-17',
    );
  }

  // Partial payment R$ 40,00
  engine.recordPayment({
    courierId: COURIER_JOAO.id,
    courierName: COURIER_JOAO.name,
    courierEmail: COURIER_JOAO.email,
    amountCents: reaisInputToCents('40,00'),
    paymentDate: '2026-12-17',
    paymentMethod: 'pix',
    idempotencyKey: 'pay_partial_1',
  });

  // Duplicate retry with same idempotencyKey must fail
  assert.throws(
    () =>
      engine.recordPayment({
        courierId: COURIER_JOAO.id,
        courierName: COURIER_JOAO.name,
        courierEmail: COURIER_JOAO.email,
        amountCents: 4000,
        paymentDate: '2026-12-17',
        paymentMethod: 'pix',
        idempotencyKey: 'pay_partial_1',
      }),
    /DUPLICATE_PAYMENT/,
  );

  const afterPartial = computeStoreFinanceOverview({
    couriers: [COURIER_JOAO],
    ledgers: Array.from(engine.ledgers.values()),
    stipends: Array.from(engine.stipends.values()),
    benefits: Array.from(engine.benefits.values()),
    payments: Array.from(engine.payments.values()),
    startDateKey: '2026-12-17',
    endDateKey: '2026-12-17',
  });

  assert.equal(afterPartial.rows[0].lifetimeDueCents, 10000);
  assert.equal(afterPartial.rows[0].lifetimePaidCents, 4000);
  assert.equal(afterPartial.rows[0].lifetimePendingCents, 6000);
  assert.equal(afterPartial.rows[0].paymentStatus, 'partial');

  // Full remaining payment R$ 60,00
  engine.recordPayment({
    courierId: COURIER_JOAO.id,
    courierName: COURIER_JOAO.name,
    courierEmail: COURIER_JOAO.email,
    amountCents: 6000,
    paymentDate: '2026-12-17',
    paymentMethod: 'cash',
    idempotencyKey: 'pay_full_2',
  });

  const afterFull = computeStoreFinanceOverview({
    couriers: [COURIER_JOAO],
    ledgers: Array.from(engine.ledgers.values()),
    stipends: Array.from(engine.stipends.values()),
    benefits: Array.from(engine.benefits.values()),
    payments: Array.from(engine.payments.values()),
    startDateKey: '2026-12-17',
    endDateKey: '2026-12-17',
  });

  assert.equal(afterFull.rows[0].lifetimePaidCents, 10000);
  assert.equal(afterFull.rows[0].lifetimePendingCents, 0);
  assert.equal(afterFull.rows[0].paymentStatus, 'paid');
});

test('8 e 9. Isolamento por entregador, totais administrativos e custo de produto separado do saldo financeiro', () => {
  const engine = new FinanceLedgerEngine();
  engine.completeOrder(
    {
      id: 'ord_j1',
      orderCode: '5001',
      status: 'completed',
      deliveryType: 'delivery',
      courierId: COURIER_JOAO.id,
      courierName: COURIER_JOAO.name,
      courierEmail: COURIER_JOAO.email,
      customerName: 'Cli 1',
      neighborhood: 'Centro',
      city: 'Porto Alegre',
    },
    '2026-12-17',
  );
  engine.completeOrder(
    {
      id: 'ord_m1',
      orderCode: '5002',
      status: 'completed',
      deliveryType: 'delivery',
      courierId: COURIER_MARIA.id,
      courierName: COURIER_MARIA.name,
      courierEmail: COURIER_MARIA.email,
      customerName: 'Cli 2',
      neighborhood: 'Moinhos',
      city: 'Porto Alegre',
    },
    '2026-12-17',
  );
  engine.completeOrder(
    {
      id: 'ord_m2',
      orderCode: '5003',
      status: 'completed',
      deliveryType: 'delivery',
      courierId: COURIER_MARIA.id,
      courierName: COURIER_MARIA.name,
      courierEmail: COURIER_MARIA.email,
      customerName: 'Cli 3',
      neighborhood: 'Moinhos',
      city: 'Porto Alegre',
    },
    '2026-12-17',
  );

  // Set store product cost on Joao's açaí benefit (R$ 4,50) — must NOT add to money owed to Joao
  const joaoBen = engine.benefits.get(`${COURIER_JOAO.id}__2026-12-17`)!;
  engine.benefits.set(joaoBen.id, { ...joaoBen, estimatedCostCents: 450, status: 'delivered' });

  const allLedgers = Array.from(engine.ledgers.values());
  const allStipends = Array.from(engine.stipends.values());
  const allBenefits = Array.from(engine.benefits.values());

  // Courier Joao scoped data (what Firestore query filters to joao@entregador.com)
  const joaoBuckets = computeCourierPeriodBuckets({
    ledgers: allLedgers.filter((l) => l.courierEmail === COURIER_JOAO.email),
    stipends: allStipends.filter((s) => s.courierEmail === COURIER_JOAO.email),
    benefits: allBenefits.filter((b) => b.courierEmail === COURIER_JOAO.email),
    payments: [],
    granularity: 'day',
  });
  assert.equal(joaoBuckets.length, 1);
  assert.equal(joaoBuckets[0].deliveriesCount, 1);
  assert.equal(joaoBuckets[0].totalEarnedCents, 3700); // R$ 7 + R$ 30 only (no R$ 4,50!)

  // Admin overview sees both individuals + storewide totals + separate product cost
  const adminOverview = computeStoreFinanceOverview({
    couriers: [COURIER_JOAO, COURIER_MARIA],
    ledgers: allLedgers,
    stipends: allStipends,
    benefits: allBenefits,
    payments: [],
    startDateKey: '2026-12-17',
    endDateKey: '2026-12-17',
  });
  assert.equal(adminOverview.totalDeliveries, 3);
  assert.equal(adminOverview.totalDeliveryPayCents, 2100);
  assert.equal(adminOverview.totalStipendCents, 6000);
  assert.equal(adminOverview.totalGeneralExpensesCents, 8100); // R$ 81,00 money due
  assert.equal(adminOverview.totalAcaiBenefits, 2);
  assert.equal(adminOverview.totalAcaiStoreCostCents, 450); // R$ 4,50 tracked separately

  // Security rule matrix includes cross-courier scraping & financial tampering checks
  assert.ok(dirtyDozenPayloads.some((p) => p.name === 'Cross-Courier Financial Scraping'));
  assert.ok(dirtyDozenPayloads.some((p) => p.name === 'Courier Self-Recorded Payment'));
  assert.ok(dirtyDozenPayloads.some((p) => p.name === 'Audit Log Deletion Attempt'));
});

test('10. Fechamentos diários anteriores permanecem disponíveis e fuso horário de Brasília é respeitado', () => {
  // 2026-12-18T01:30:00Z is 2026-12-17 22:30 in Brasilia (-03:00)!
  const dateKeyBrasilia = getBrasiliaDateKey('2026-12-18T01:30:00Z');
  assert.equal(dateKeyBrasilia, '2026-12-17');

  const engine = new FinanceLedgerEngine();
  engine.completeOrder(
    {
      id: 'ord_day1',
      orderCode: '6001',
      status: 'completed',
      deliveryType: 'delivery',
      courierId: COURIER_JOAO.id,
      courierName: COURIER_JOAO.name,
      courierEmail: COURIER_JOAO.email,
      customerName: 'Cli Day 1',
      neighborhood: 'Centro',
      city: 'Porto Alegre',
    },
    '2026-12-16',
  );
  engine.completeOrder(
    {
      id: 'ord_day2',
      orderCode: '6002',
      status: 'completed',
      deliveryType: 'delivery',
      courierId: COURIER_JOAO.id,
      courierName: COURIER_JOAO.name,
      courierEmail: COURIER_JOAO.email,
      customerName: 'Cli Day 2',
      neighborhood: 'Centro',
      city: 'Porto Alegre',
    },
    '2026-12-17',
  );

  const closingDec16 = buildDailyClosingSnapshot({
    dateKey: '2026-12-16',
    couriers: [COURIER_JOAO],
    ledgers: Array.from(engine.ledgers.values()),
    stipends: Array.from(engine.stipends.values()),
    benefits: Array.from(engine.benefits.values()),
    payments: [],
    closedByUid: 'admin_1',
    closedByEmail: 'admin@loja.com',
    closedByName: 'Admin',
  });
  engine.closings.set(closingDec16.dateKey, closingDec16);

  const closingDec17 = buildDailyClosingSnapshot({
    dateKey: '2026-12-17',
    couriers: [COURIER_JOAO],
    ledgers: Array.from(engine.ledgers.values()),
    stipends: Array.from(engine.stipends.values()),
    benefits: Array.from(engine.benefits.values()),
    payments: [],
    closedByUid: 'admin_1',
    closedByEmail: 'admin@loja.com',
    closedByName: 'Admin',
  });
  engine.closings.set(closingDec17.dateKey, closingDec17);

  assert.equal(engine.closings.size, 2);
  assert.equal(engine.closings.get('2026-12-16')?.totalDueCents, 3700);
  assert.equal(engine.closings.get('2026-12-17')?.totalDueCents, 3700);
  assert.equal(engine.closings.get('2026-12-16')?.courierSummaries[0].deliveriesCount, 1);
});
