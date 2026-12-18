import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  DEFAULT_CATEGORIES,
  DEFAULT_DELIVERY_ZONES,
  DEFAULT_PRODUCTS,
  DEFAULT_PROMOTIONS,
  DEFAULT_STORE_SETTINGS,
  DEFAULT_TOPPINGS,
} from '../data/defaultCatalog.ts';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import type {
  AcaiBenefitStatus,
  AdminAccessInfo,
  CartItem,
  Category,
  Courier,
  CourierAcaiBenefit,
  CourierDailyClosing,
  CourierDailyStipend,
  CourierDeliveryLedger,
  CourierFinanceAudit,
  CourierPayment,
  CourierPaymentMethod,
  CourierVehicle,
  CustomerPurchaseType,
  DeliveryZone,
  FirstPurchaseClaim,
  LedgerStatus,
  ManagerUser,
  OrderRecord,
  OrderStatus,
  Product,
  Promotion,
  StoreSettings,
  Topping,
  UserProfile,
} from '../types/index.ts';
import {
  ACAI_BENEFIT_ML,
  DAILY_STIPEND_CENTS,
  DELIVERY_FEE_CENTS,
  formatCents,
  getBrasiliaDateKey,
} from '../utils/courierFinance.ts';
import {
  calculateOrderPricing,
  getAlternateBrazilPhoneKey,
  normalizeCanonicalPhone,
  orderItemsToLineInputs,
  recalculateAuthoritativeCartItem,
  type OrderPricingBreakdown,
} from '../utils/discountEngine.ts';
import { normalizePhoneForWhatsApp, slugify } from '../utils/format.ts';

export interface CatalogSnapshotData {
  settings: StoreSettings;
  categories: Category[];
  products: Product[];
  toppings: Topping[];
  promotions: Promotion[];
  deliveryZones: DeliveryZone[];
  isSeededInFirestore: boolean;
}

function mergeSettingsWithDefaults(raw: Partial<StoreSettings> | undefined): StoreSettings {
  if (!raw) return DEFAULT_STORE_SETTINGS;
  return {
    ...DEFAULT_STORE_SETTINGS,
    ...raw,
    city: typeof raw.city === 'string' ? raw.city : '',
    state: 'RS',
    allowedCitiesRS: Array.isArray(raw.allowedCitiesRS) ? raw.allowedCitiesRS : [],
    acceptedPaymentMethods:
      Array.isArray(raw.acceptedPaymentMethods) && raw.acceptedPaymentMethods.length > 0
        ? raw.acceptedPaymentMethods
        : DEFAULT_STORE_SETTINGS.acceptedPaymentMethods,
    clearCancelledOrderValues: Boolean(raw.clearCancelledOrderValues ?? false),
    autoAssignCourier: raw.autoAssignCourier !== undefined ? Boolean(raw.autoAssignCourier) : true,
    autoOpenCourierWhatsApp: Boolean(raw.autoOpenCourierWhatsApp ?? false),
    firstPurchaseDiscountEnabled: Boolean(raw.firstPurchaseDiscountEnabled ?? false),
    firstPurchaseDiscountType:
      raw.firstPurchaseDiscountType === 'fixed' ? 'fixed' : 'percentage',
    firstPurchaseDiscountValue: Math.max(0, Number(raw.firstPurchaseDiscountValue) || 0),
    firstPurchaseAllowStackWithCoupon: Boolean(raw.firstPurchaseAllowStackWithCoupon ?? false),
  };
}

export async function fetchStorefrontData(): Promise<CatalogSnapshotData> {
  try {
    const [settingsSnap, catsSnap, prodsSnap, topsSnap, promosSnap, zonesSnap] = await Promise.all([
      getDoc(doc(db, 'storeSettings', 'main')),
      getDocs(query(collection(db, 'categories'), orderBy('sortOrder', 'asc'), limit(50))),
      getDocs(query(collection(db, 'products'), orderBy('sortOrder', 'asc'), limit(100))),
      getDocs(query(collection(db, 'toppings'), orderBy('sortOrder', 'asc'), limit(100))),
      getDocs(query(collection(db, 'promotions'), limit(50))),
      getDocs(query(collection(db, 'deliveryZones'), limit(100))),
    ]);

    const isSeeded =
      settingsSnap.exists() || !catsSnap.empty || !prodsSnap.empty || !topsSnap.empty;

    const settings: StoreSettings = settingsSnap.exists()
      ? mergeSettingsWithDefaults(settingsSnap.data() as Partial<StoreSettings>)
      : DEFAULT_STORE_SETTINGS;

    const categories: Category[] = !catsSnap.empty
      ? catsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Category, 'id'>) }))
      : isSeeded
        ? []
        : DEFAULT_CATEGORIES;

    const products: Product[] = !prodsSnap.empty
      ? prodsSnap.docs.map((d) => {
          const data = d.data() as Partial<Omit<Product, 'id'>>;
          return {
            id: d.id,
            ...(data as Omit<Product, 'id'>),
            trackStock: Boolean(data.trackStock ?? false),
            stockQuantity: Math.max(0, Math.floor(Number(data.stockQuantity) || 0)),
          };
        })
      : isSeeded
        ? []
        : DEFAULT_PRODUCTS;

    const toppings: Topping[] = !topsSnap.empty
      ? topsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Topping, 'id'>) }))
      : isSeeded
        ? []
        : DEFAULT_TOPPINGS;

    const promotions: Promotion[] = !promosSnap.empty
      ? promosSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Promotion, 'id'>) }))
      : DEFAULT_PROMOTIONS;

    const deliveryZones: DeliveryZone[] = !zonesSnap.empty
      ? zonesSnap.docs.map((d) => {
          const data = d.data() as Partial<DeliveryZone>;
          return {
            id: d.id,
            neighborhood: data.neighborhood || '',
            city: data.city || settings.city || '',
            fee: Number(data.fee) || 0,
            estimatedTime: data.estimatedTime || '30 min',
            available: Boolean(data.available ?? true),
          };
        })
      : DEFAULT_DELIVERY_ZONES;

    return {
      settings,
      categories,
      products,
      toppings,
      promotions,
      deliveryZones,
      isSeededInFirestore: isSeeded,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'storeSettings/catalog');
  }
}

function serializeStoreSettings(settings: StoreSettings) {
  return {
    storeName: settings.storeName.trim().slice(0, 100) || 'Açaí da Morango',
    storeTagline: settings.storeTagline.trim().slice(0, 160),
    logoUrl: settings.logoUrl.trim().slice(0, 150000),
    heroBannerUrl: settings.heroBannerUrl.trim().slice(0, 150000),
    heroTitle: settings.heroTitle.trim().slice(0, 160) || DEFAULT_STORE_SETTINGS.heroTitle,
    heroSubtitle: settings.heroSubtitle.trim().slice(0, 400),
    heroPrimaryCta: settings.heroPrimaryCta.trim().slice(0, 60) || 'Montar Meu Açaí',
    heroSecondaryCta: settings.heroSecondaryCta.trim().slice(0, 60) || 'Ver Cardápio',
    primaryColor:
      settings.primaryColor.trim().length >= 4
        ? settings.primaryColor.trim().slice(0, 20)
        : '#4A0E78',
    darkColor:
      settings.darkColor.trim().length >= 4
        ? settings.darkColor.trim().slice(0, 20)
        : '#2E0B46',
    accentColor:
      settings.accentColor.trim().length >= 4
        ? settings.accentColor.trim().slice(0, 20)
        : '#E11D48',
    surfaceColor:
      settings.surfaceColor.trim().length >= 4
        ? settings.surfaceColor.trim().slice(0, 20)
        : '#FAF6FC',
    sectionCategoriesTitle: settings.sectionCategoriesTitle.trim().slice(0, 80),
    sectionBestSellersTitle: settings.sectionBestSellersTitle.trim().slice(0, 80),
    sectionCombosTitle: settings.sectionCombosTitle.trim().slice(0, 80),
    sectionSuggestionsTitle: settings.sectionSuggestionsTitle.trim().slice(0, 80),
    sectionAboutTitle: settings.sectionAboutTitle.trim().slice(0, 80),
    footerText: settings.footerText.trim().slice(0, 200),
    whatsappNumber: settings.whatsappNumber.trim().slice(0, 30),
    address: settings.address.trim().slice(0, 240),
    city: settings.city.trim().slice(0, 100),
    state: 'RS' as const,
    allowedCitiesRS: (settings.allowedCitiesRS || []).slice(0, 100).map((c) => c.trim().slice(0, 100)).filter(Boolean),
    openingHours: settings.openingHours.trim().slice(0, 140),
    minOrderValue: Math.max(0, Math.min(10000, Number(settings.minOrderValue) || 0)),
    estimatedDeliveryTime: settings.estimatedDeliveryTime.trim().slice(0, 80),
    welcomeMessage: settings.welcomeMessage.trim().slice(0, 400),
    instagramUrl: settings.instagramUrl.trim().slice(0, 300),
    facebookUrl: settings.facebookUrl.trim().slice(0, 300),
    acceptedPaymentMethods:
      settings.acceptedPaymentMethods && settings.acceptedPaymentMethods.length > 0
        ? settings.acceptedPaymentMethods.slice(0, 4)
        : ['pix'],
    allowDelivery: Boolean(settings.allowDelivery),
    allowPickup: Boolean(settings.allowPickup),
    isOpen: Boolean(settings.isOpen),
    clearCancelledOrderValues: Boolean(settings.clearCancelledOrderValues),
    autoAssignCourier: Boolean(settings.autoAssignCourier),
    autoOpenCourierWhatsApp: Boolean(settings.autoOpenCourierWhatsApp),
    firstPurchaseDiscountEnabled: Boolean(settings.firstPurchaseDiscountEnabled),
    firstPurchaseDiscountType:
      settings.firstPurchaseDiscountType === 'fixed' ? 'fixed' : 'percentage',
    firstPurchaseDiscountValue: Math.max(
      0,
      Math.min(10000, Number(settings.firstPurchaseDiscountValue) || 0),
    ),
    firstPurchaseAllowStackWithCoupon: Boolean(settings.firstPurchaseAllowStackWithCoupon),
    updatedAt: serverTimestamp(),
  };
}

export async function seedCatalogToFirestore(
  currentData: CatalogSnapshotData,
): Promise<void> {
  const batch = writeBatch(db);

  batch.set(doc(db, 'storeSettings', 'main'), serializeStoreSettings(currentData.settings));

  for (const cat of currentData.categories) {
    batch.set(doc(db, 'categories', cat.id), {
      name: cat.name.slice(0, 80),
      slug: cat.slug.slice(0, 80),
      description: cat.description.slice(0, 250),
      imageUrl: cat.imageUrl.slice(0, 150000),
      active: Boolean(cat.active),
      sortOrder: Number(cat.sortOrder) || 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  for (const prod of currentData.products) {
    batch.set(doc(db, 'products', prod.id), {
      categoryId: prod.categoryId.slice(0, 128),
      name: prod.name.slice(0, 120),
      description: prod.description.slice(0, 400),
      imageUrl: prod.imageUrl.slice(0, 150000),
      basePrice: Number(prod.basePrice) || 0,
      promoPrice: prod.promoPrice !== null ? Number(prod.promoPrice) : null,
      promoTag: prod.promoTag ? prod.promoTag.slice(0, 40) : null,
      isBestSeller: Boolean(prod.isBestSeller),
      isFeaturedCombo: Boolean(prod.isFeaturedCombo),
      isSuggestion: Boolean(prod.isSuggestion),
      active: Boolean(prod.active),
      allowCustomization: Boolean(prod.allowCustomization),
      freeToppingsLimit: Number(prod.freeToppingsLimit) || 0,
      sizes: prod.sizes.slice(0, 10),
      trackStock: Boolean(prod.trackStock),
      stockQuantity: Math.max(0, Math.min(100000, Math.floor(Number(prod.stockQuantity) || 0))),
      sortOrder: Number(prod.sortOrder) || 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  for (const top of currentData.toppings) {
    batch.set(doc(db, 'toppings', top.id), {
      name: top.name.slice(0, 80),
      group: top.group,
      extraPrice: Number(top.extraPrice) || 0,
      active: Boolean(top.active),
      sortOrder: Number(top.sortOrder) || 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  for (const promo of currentData.promotions) {
    batch.set(doc(db, 'promotions', promo.id), {
      title: promo.title.slice(0, 120),
      description: promo.description.slice(0, 300),
      discountType: promo.discountType,
      discountValue: Number(promo.discountValue) || 0,
      productId: promo.productId ? promo.productId.slice(0, 128) : null,
      couponCode: promo.couponCode ? promo.couponCode.slice(0, 40) : null,
      expiresAt: promo.expiresAt ? promo.expiresAt.slice(0, 30) : null,
      active: Boolean(promo.active),
      isFirstPurchaseOnly: Boolean(promo.isFirstPurchaseOnly),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  for (const zone of currentData.deliveryZones) {
    batch.set(doc(db, 'deliveryZones', zone.id), {
      neighborhood: zone.neighborhood.slice(0, 120),
      city: (zone.city || currentData.settings.city || '').slice(0, 100),
      fee: Number(zone.fee) || 0,
      estimatedTime: zone.estimatedTime.slice(0, 60),
      available: Boolean(zone.available),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'batchSeedCatalog');
  }
}

export async function saveStoreSettings(settings: StoreSettings): Promise<void> {
  const path = 'storeSettings/main';
  try {
    await setDoc(doc(db, 'storeSettings', 'main'), serializeStoreSettings(settings));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveCategory(cat: Category, isNew: boolean): Promise<void> {
  const path = `categories/${cat.id}`;
  try {
    const docRef = doc(db, 'categories', cat.id);
    let createdAt: unknown = serverTimestamp();
    if (!isNew) {
      const existingSnap = await getDoc(docRef);
      if (existingSnap.exists() && existingSnap.data().createdAt) {
        createdAt = existingSnap.data().createdAt;
      }
    }
    await setDoc(docRef, {
      name: cat.name.trim().slice(0, 80) || 'Categoria',
      slug: slugify(cat.slug || cat.name).slice(0, 80) || 'categoria',
      description: cat.description.trim().slice(0, 250),
      imageUrl: cat.imageUrl.trim().slice(0, 150000),
      active: Boolean(cat.active),
      sortOrder: Math.max(0, Math.min(1000, Math.floor(Number(cat.sortOrder) || 0))),
      createdAt,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteCategory(id: string): Promise<void> {
  const path = `categories/${id}`;
  try {
    await deleteDoc(doc(db, 'categories', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveProduct(prod: Product, isNew: boolean): Promise<void> {
  const path = `products/${prod.id}`;
  try {
    const docRef = doc(db, 'products', prod.id);
    let createdAt: unknown = serverTimestamp();
    if (!isNew) {
      const existingSnap = await getDoc(docRef);
      if (existingSnap.exists() && existingSnap.data().createdAt) {
        createdAt = existingSnap.data().createdAt;
      }
    }
    await setDoc(docRef, {
      categoryId: prod.categoryId.trim().slice(0, 128) || 'cat_tradicional',
      name: prod.name.trim().slice(0, 120) || 'Produto',
      description: prod.description.trim().slice(0, 400),
      imageUrl: prod.imageUrl.trim().slice(0, 150000),
      basePrice: Math.max(0, Math.min(10000, Number(prod.basePrice) || 0)),
      promoPrice:
        prod.promoPrice !== null && prod.promoPrice !== undefined
          ? Math.max(0, Math.min(10000, Number(prod.promoPrice) || 0))
          : null,
      promoTag: prod.promoTag && prod.promoTag.trim() ? prod.promoTag.trim().slice(0, 40) : null,
      isBestSeller: Boolean(prod.isBestSeller),
      isFeaturedCombo: Boolean(prod.isFeaturedCombo),
      isSuggestion: Boolean(prod.isSuggestion),
      active: Boolean(prod.active),
      allowCustomization: Boolean(prod.allowCustomization),
      freeToppingsLimit: Math.max(0, Math.min(20, Math.floor(Number(prod.freeToppingsLimit) || 0))),
      sizes: prod.sizes.slice(0, 10).map((s, idx) => ({
        id: (s.id || `sz_${idx}`).slice(0, 40),
        label: s.label.trim().slice(0, 40) || 'Padrão',
        priceDelta: Math.max(0, Math.min(10000, Number(s.priceDelta) || 0)),
      })),
      trackStock: Boolean(prod.trackStock),
      stockQuantity: Math.max(0, Math.min(100000, Math.floor(Number(prod.stockQuantity) || 0))),
      sortOrder: Math.max(0, Math.min(1000, Math.floor(Number(prod.sortOrder) || 0))),
      createdAt,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteProduct(id: string): Promise<void> {
  const path = `products/${id}`;
  try {
    await deleteDoc(doc(db, 'products', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveTopping(topping: Topping, isNew: boolean): Promise<void> {
  const path = `toppings/${topping.id}`;
  try {
    const docRef = doc(db, 'toppings', topping.id);
    let createdAt: unknown = serverTimestamp();
    if (!isNew) {
      const existingSnap = await getDoc(docRef);
      if (existingSnap.exists() && existingSnap.data().createdAt) {
        createdAt = existingSnap.data().createdAt;
      }
    }
    await setDoc(docRef, {
      name: topping.name.trim().slice(0, 80) || 'Adicional',
      group: topping.group,
      extraPrice: Math.max(0, Math.min(1000, Number(topping.extraPrice) || 0)),
      active: Boolean(topping.active),
      sortOrder: Math.max(0, Math.min(1000, Math.floor(Number(topping.sortOrder) || 0))),
      createdAt,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteTopping(id: string): Promise<void> {
  const path = `toppings/${id}`;
  try {
    await deleteDoc(doc(db, 'toppings', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function savePromotion(promo: Promotion, isNew: boolean): Promise<void> {
  const path = `promotions/${promo.id}`;
  try {
    const docRef = doc(db, 'promotions', promo.id);
    let createdAt: unknown = serverTimestamp();
    if (!isNew) {
      const existingSnap = await getDoc(docRef);
      if (existingSnap.exists() && existingSnap.data().createdAt) {
        createdAt = existingSnap.data().createdAt;
      }
    }
    await setDoc(docRef, {
      title: promo.title.trim().slice(0, 120) || 'Promoção',
      description: promo.description.trim().slice(0, 300),
      discountType: promo.discountType,
      discountValue: Math.max(0, Math.min(10000, Number(promo.discountValue) || 0)),
      productId: promo.productId ? promo.productId.slice(0, 128) : null,
      couponCode: promo.couponCode && promo.couponCode.trim()
        ? promo.couponCode.trim().toUpperCase().slice(0, 40)
        : null,
      expiresAt: promo.expiresAt && promo.expiresAt.trim() ? promo.expiresAt.trim().slice(0, 30) : null,
      active: Boolean(promo.active),
      isFirstPurchaseOnly: Boolean(promo.isFirstPurchaseOnly),
      createdAt,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deletePromotion(id: string): Promise<void> {
  const path = `promotions/${id}`;
  try {
    await deleteDoc(doc(db, 'promotions', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveDeliveryZone(zone: DeliveryZone, isNew: boolean): Promise<void> {
  const path = `deliveryZones/${zone.id}`;
  try {
    const docRef = doc(db, 'deliveryZones', zone.id);
    let createdAt: unknown = serverTimestamp();
    if (!isNew) {
      const existingSnap = await getDoc(docRef);
      if (existingSnap.exists() && existingSnap.data().createdAt) {
        createdAt = existingSnap.data().createdAt;
      }
    }
    await setDoc(docRef, {
      neighborhood: zone.neighborhood.trim().slice(0, 120) || 'Bairro',
      city: (zone.city || '').trim().slice(0, 100),
      fee: Math.max(0, Math.min(1000, Number(zone.fee) || 0)),
      estimatedTime: zone.estimatedTime.trim().slice(0, 60) || '30 min',
      available: Boolean(zone.available),
      createdAt,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteDeliveryZone(id: string): Promise<void> {
  const path = `deliveryZones/${id}`;
  try {
    await deleteDoc(doc(db, 'deliveryZones', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface FirstPurchaseEligibilityResult {
  status: CustomerPurchaseType | 'unknown';
  phoneKey: string;
  reason: string;
}

export async function checkPhoneFirstPurchaseEligibility(
  rawPhone: string,
  customerUid: string | null,
): Promise<FirstPurchaseEligibilityResult> {
  const phoneKey = normalizeCanonicalPhone(rawPhone);
  const altKey = getAlternateBrazilPhoneKey(phoneKey);

  try {
    const reads: Promise<unknown>[] = [];
    if (phoneKey) reads.push(getDoc(doc(db, 'firstPurchaseClaims', phoneKey)));
    if (altKey) reads.push(getDoc(doc(db, 'firstPurchaseClaims', altKey)));
    if (customerUid) {
      reads.push(getDoc(doc(db, 'firstPurchaseClaims', `uid_${customerUid}`)));
      reads.push(fetchOrdersForCustomer(customerUid).catch(() => []));
    }

    if (!phoneKey && !customerUid) {
      return { status: 'unknown', phoneKey: '', reason: '' };
    }

    const results = await Promise.all(reads);
    let idx = 0;

    if (phoneKey) {
      const claimSnap = results[idx++] as Awaited<ReturnType<typeof getDoc>>;
      if (claimSnap.exists() && (claimSnap.data() as FirstPurchaseClaim).status === 'active') {
        return {
          status: 'recurrent',
          phoneKey,
          reason: 'Telefone já utilizado em pedido anterior válido.',
        };
      }
    }

    if (altKey) {
      const altSnap = results[idx++] as Awaited<ReturnType<typeof getDoc>>;
      if (altSnap.exists() && (altSnap.data() as FirstPurchaseClaim).status === 'active') {
        return {
          status: 'recurrent',
          phoneKey,
          reason: 'Telefone equivalente já utilizado em pedido anterior válido.',
        };
      }
    }

    if (customerUid) {
      const uidSnap = results[idx++] as Awaited<ReturnType<typeof getDoc>>;
      if (uidSnap.exists() && (uidSnap.data() as FirstPurchaseClaim).status === 'active') {
        return {
          status: 'recurrent',
          phoneKey,
          reason: 'Conta já possui pedido anterior válido.',
        };
      }
      const customerOrders = results[idx++] as OrderRecord[];
      if (customerOrders.some((o) => o.status !== 'cancelled')) {
        return {
          status: 'recurrent',
          phoneKey,
          reason: 'Histórico da conta já possui compra anterior válida.',
        };
      }
    }

    if (!phoneKey) {
      return { status: 'unknown', phoneKey: '', reason: '' };
    }

    return {
      status: 'first_purchase',
      phoneKey,
      reason: 'Nenhuma compra anterior encontrada para este telefone.',
    };
  } catch {
    return {
      status: phoneKey ? 'unknown' : 'unknown',
      phoneKey,
      reason: '',
    };
  }
}

export interface CreateOrderInput extends Omit<OrderRecord, 'id' | 'createdAt' | 'updatedAt'> {
  cartItems?: CartItem[];
  matchedZoneId?: string | null;
  expectFirstPurchaseDiscount?: boolean;
}

export interface CreateOrderResult {
  orderId: string;
  pricing: OrderPricingBreakdown;
  customerType: CustomerPurchaseType;
  normalizedPhone: string;
}

export async function createOrder(order: CreateOrderInput): Promise<CreateOrderResult> {
  const orderId = `ord_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const path = `orders/${orderId}`;
  const phoneKey = normalizeCanonicalPhone(order.customerPhone);
  if (!phoneKey) {
    throw new Error('ORDER_VALIDATION:Informe um número de telefone válido com DDD.');
  }
  const altPhoneKey = getAlternateBrazilPhoneKey(phoneKey);

  // Preload catalog collections outside tx for fallback/topping lookups;
  // referenced products, settings, zone, promo & claims are re-read inside tx atomically.
  const [promosSnap, topsSnap, zonesSnap, customerOrders] = await Promise.all([
    getDocs(query(collection(db, 'promotions'), limit(50))).catch(() => null),
    getDocs(query(collection(db, 'toppings'), limit(100))).catch(() => null),
    getDocs(query(collection(db, 'deliveryZones'), limit(100))).catch(() => null),
    order.customerUid ? fetchOrdersForCustomer(order.customerUid).catch(() => []) : Promise.resolve([]),
  ]);

  const basePromotions: Promotion[] =
    promosSnap && !promosSnap.empty
      ? promosSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Promotion, 'id'>) }))
      : DEFAULT_PROMOTIONS;
  const liveToppings: Topping[] =
    topsSnap && !topsSnap.empty
      ? topsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Topping, 'id'>) }))
      : DEFAULT_TOPPINGS;
  const liveZones: DeliveryZone[] =
    zonesSnap && !zonesSnap.empty
      ? zonesSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DeliveryZone, 'id'>) }))
      : DEFAULT_DELIVERY_ZONES;

  const qtyByProduct = new Map<string, { name: string; qty: number }>();
  for (const item of order.items) {
    if (!item.productId) continue;
    const prev = qtyByProduct.get(item.productId);
    qtyByProduct.set(item.productId, {
      name: item.productName,
      qty: (prev?.qty ?? 0) + Math.max(1, Math.floor(Number(item.quantity) || 1)),
    });
  }

  const matchedZone =
    order.deliveryType === 'delivery'
      ? liveZones.find(
          (z) =>
            z.available &&
            ((order.matchedZoneId && z.id === order.matchedZoneId) ||
              z.neighborhood.toLowerCase() === order.neighborhood.trim().toLowerCase()),
        ) || null
      : null;

  try {
    let finalPricing: OrderPricingBreakdown | null = null;
    let finalCustomerType: CustomerPurchaseType = 'first_purchase';

    await runTransaction(db, async (tx) => {
      // 1. ALL TRANSACTIONAL READS BEFORE ANY WRITES
      const settingsSnap = await tx.get(doc(db, 'storeSettings', 'main'));
      const claimRef = doc(db, 'firstPurchaseClaims', phoneKey);
      const claimSnap = await tx.get(claimRef);
      const altClaimRef = altPhoneKey ? doc(db, 'firstPurchaseClaims', altPhoneKey) : null;
      const altClaimSnap = altClaimRef ? await tx.get(altClaimRef) : null;
      const uidClaimRef = order.customerUid
        ? doc(db, 'firstPurchaseClaims', `uid_${order.customerUid}`)
        : null;
      const uidClaimSnap = uidClaimRef ? await tx.get(uidClaimRef) : null;

      const appliedPromoSnap = order.appliedPromoId
        ? await tx.get(doc(db, 'promotions', order.appliedPromoId))
        : null;
      const zoneSnap =
        order.deliveryType === 'delivery' && matchedZone
          ? await tx.get(doc(db, 'deliveryZones', matchedZone.id))
          : null;

      const liveProducts: Product[] = [];
      const stockUpdates: Array<{
        ref: ReturnType<typeof doc>;
        nextStock: number;
      }> = [];

      for (const [productId, info] of qtyByProduct.entries()) {
        const prodRef = doc(db, 'products', productId);
        const prodSnap = await tx.get(prodRef);
        if (prodSnap.exists()) {
          const data = prodSnap.data() as Omit<Product, 'id'>;
          liveProducts.push({ id: prodSnap.id, ...data });
          if (data.trackStock === true) {
            const currentStock = Math.max(0, Math.floor(Number(data.stockQuantity) || 0));
            if (currentStock < info.qty) {
              throw new Error(
                `INSUFFICIENT_STOCK:Estoque insuficiente para "${info.name}". Disponível: ${currentStock} unidade(s).`,
              );
            }
            stockUpdates.push({
              ref: prodRef,
              nextStock: currentStock - info.qty,
            });
          }
        }
      }

      // 2. AUTHORITATIVE PRICING & FIRST-PURCHASE ELIGIBILITY
      const liveSettings = settingsSnap.exists()
        ? mergeSettingsWithDefaults(settingsSnap.data() as Partial<StoreSettings>)
        : DEFAULT_STORE_SETTINGS;

      const livePromotions = basePromotions.slice();
      let liveAppliedPromo: Promotion | null = null;
      if (appliedPromoSnap && appliedPromoSnap.exists()) {
        liveAppliedPromo = {
          id: appliedPromoSnap.id,
          ...(appliedPromoSnap.data() as Omit<Promotion, 'id'>),
        };
        const idx = livePromotions.findIndex((p) => p.id === liveAppliedPromo!.id);
        if (idx >= 0) livePromotions[idx] = liveAppliedPromo;
        else livePromotions.push(liveAppliedPromo);
      } else if (order.promoCode && order.promoCode !== 'PRIMEIRACOMPRA') {
        liveAppliedPromo =
          livePromotions.find(
            (p) =>
              p.active &&
              p.couponCode &&
              p.couponCode.toUpperCase() === order.promoCode.trim().toUpperCase(),
          ) || null;
      }

      const authoritativeItems =
        order.cartItems && order.cartItems.length > 0 && liveProducts.length > 0
          ? order.cartItems.slice(0, 30).map((ci) => {
              const authPrices = recalculateAuthoritativeCartItem(ci, liveProducts, liveToppings);
              return {
                productId: ci.product.id,
                productName: ci.product.name,
                sizeLabel: ci.selectedSize.label,
                toppings: ci.selectedFreeToppings.map((t) => t.name),
                premiumToppings: ci.selectedPremiumToppings.map((t) => t.name),
                notes: ci.notes,
                quantity: Math.max(1, Math.floor(Number(ci.quantity) || 1)),
                unitPrice: authPrices.unitPrice,
                lineTotal: authPrices.lineTotal,
              };
            })
          : order.items.slice(0, 30).map((it) => {
              const qty = Math.max(1, Math.floor(Number(it.quantity) || 1));
              const unit = Math.max(0, Number(it.unitPrice) || 0);
              return {
                ...it,
                quantity: qty,
                unitPrice: unit,
                lineTotal: Number((unit * qty).toFixed(2)),
              };
            });

      const authoritativeDeliveryFee =
        order.deliveryType === 'pickup'
          ? 0
          : zoneSnap && zoneSnap.exists()
            ? Boolean((zoneSnap.data() as Partial<DeliveryZone>).available ?? true)
              ? Math.max(0, Number((zoneSnap.data() as Partial<DeliveryZone>).fee) || 0)
              : Math.max(0, Number(order.deliveryFee) || 0)
            : matchedZone
              ? matchedZone.fee
              : Math.max(0, Number(order.deliveryFee) || 0);

      const phoneAlreadyClaimed =
        claimSnap.exists() && (claimSnap.data() as FirstPurchaseClaim).status === 'active';
      const altPhoneAlreadyClaimed = Boolean(
        altClaimSnap &&
          altClaimSnap.exists() &&
          (altClaimSnap.data() as FirstPurchaseClaim).status === 'active',
      );
      const uidAlreadyClaimed = Boolean(
        uidClaimSnap &&
          uidClaimSnap.exists() &&
          (uidClaimSnap.data() as FirstPurchaseClaim).status === 'active',
      );
      const uidHasValidHistory = customerOrders.some((o) => o.status !== 'cancelled');

      const isFirstPurchaseEligible =
        !phoneAlreadyClaimed &&
        !altPhoneAlreadyClaimed &&
        !uidAlreadyClaimed &&
        !uidHasValidHistory;

      if (order.expectFirstPurchaseDiscount && !isFirstPurchaseEligible) {
        throw new Error(
          'FIRST_PURCHASE_CONFLICT:Este telefone ou conta já realizou uma compra válida anteriormente (ou simultaneamente). O desconto de primeira compra foi removido e o valor total foi atualizado.',
        );
      }

      const pricing = calculateOrderPricing({
        lines: orderItemsToLineInputs(authoritativeItems),
        deliveryType: order.deliveryType,
        deliveryFeeReais: authoritativeDeliveryFee,
        otherFeesReais: order.otherFees ?? 0,
        settings: liveSettings,
        promotions: livePromotions,
        appliedCouponPromo: liveAppliedPromo,
        isFirstPurchaseEligible,
      });

      finalPricing = pricing;
      finalCustomerType = isFirstPurchaseEligible ? 'first_purchase' : 'recurrent';

      // 3. ALL WRITES
      for (const upd of stockUpdates) {
        tx.update(upd.ref, {
          stockQuantity: upd.nextStock,
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(doc(db, 'orders', orderId), {
        orderCode: order.orderCode.slice(0, 20),
        customerUid: order.customerUid,
        customerName: order.customerName.trim().slice(0, 120),
        customerPhone: order.customerPhone.trim().slice(0, 30),
        normalizedPhone: phoneKey,
        customerType: finalCustomerType,
        deliveryType: order.deliveryType,
        cep: order.cep.trim().slice(0, 20),
        street: order.street.trim().slice(0, 160),
        number: order.number.trim().slice(0, 30),
        neighborhood: order.neighborhood.trim().slice(0, 120),
        city: order.city.trim().slice(0, 100) || 'Rio Grande do Sul',
        state: 'RS',
        complement: order.complement.trim().slice(0, 120),
        reference: order.reference.trim().slice(0, 160),
        paymentMethod: order.paymentMethod,
        needsChange: Boolean(order.needsChange),
        changeFor: Math.max(0, Number(order.changeFor) || 0),
        items: authoritativeItems,
        subtotal: pricing.subtotal,
        deliveryFee: pricing.deliveryFee,
        otherFees: pricing.otherFees,
        discount: pricing.discount,
        firstPurchaseDiscount: pricing.firstPurchaseDiscount,
        couponDiscount: pricing.couponDiscount,
        discountTypeLabel: pricing.discountTypeLabel.slice(0, 100),
        appliedPromoId: pricing.appliedPromoId || null,
        total: pricing.total,
        promoCode: pricing.promoCode.trim().slice(0, 40),
        status: 'pending',
        cancelReason: '',
        courierId: (order.courierId || '').trim().slice(0, 128),
        courierName: (order.courierName || '').trim().slice(0, 120),
        courierPhone: (order.courierPhone || '').trim().slice(0, 30),
        courierEmail: (order.courierEmail || '').trim().toLowerCase().slice(0, 160),
        courierNotifiedAt: (order.courierNotifiedAt || '').trim().slice(0, 40),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // Lock phone & uid claims only when not already claimed by an earlier active order
      if (!phoneAlreadyClaimed) {
        tx.set(claimRef, {
          claimType: 'phone',
          phoneKey,
          customerUid: order.customerUid ?? null,
          orderId,
          orderCode: order.orderCode.slice(0, 20),
          discountAppliedCents: pricing.firstPurchaseDiscountCents,
          status: 'active',
          createdAt: claimSnap.exists() ? claimSnap.data().createdAt : serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      if (uidClaimRef && !uidAlreadyClaimed) {
        tx.set(uidClaimRef, {
          claimType: 'uid',
          phoneKey,
          customerUid: order.customerUid,
          orderId,
          orderCode: order.orderCode.slice(0, 20),
          discountAppliedCents: pricing.firstPurchaseDiscountCents,
          status: 'active',
          createdAt:
            uidClaimSnap && uidClaimSnap.exists()
              ? uidClaimSnap.data().createdAt
              : serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    });

    if (!finalPricing) {
      throw new Error('Falha ao calcular resumo do pedido.');
    }

    return {
      orderId,
      pricing: finalPricing,
      customerType: finalCustomerType,
      normalizedPhone: phoneKey,
    };
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.startsWith('INSUFFICIENT_STOCK:') ||
        error.message.startsWith('FIRST_PURCHASE_CONFLICT:') ||
        error.message.startsWith('ORDER_VALIDATION:'))
    ) {
      throw new Error(error.message.replace(/^[A-Z_]+:/, ''));
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

function mapOrderRecord(id: string, raw: Partial<Omit<OrderRecord, 'id'>>): OrderRecord {
  return {
    id,
    ...(raw as Omit<OrderRecord, 'id'>),
    normalizedPhone:
      typeof raw.normalizedPhone === 'string'
        ? raw.normalizedPhone
        : normalizeCanonicalPhone(raw.customerPhone || ''),
    customerType: raw.customerType === 'recurrent' || raw.customerType === 'first_purchase' ? raw.customerType : undefined,
    otherFees: Number(raw.otherFees) || 0,
    firstPurchaseDiscount: Number(raw.firstPurchaseDiscount) || 0,
    couponDiscount: Number(raw.couponDiscount) || 0,
    discountTypeLabel: typeof raw.discountTypeLabel === 'string' ? raw.discountTypeLabel : '',
    appliedPromoId: typeof raw.appliedPromoId === 'string' ? raw.appliedPromoId : null,
    courierId: typeof raw.courierId === 'string' ? raw.courierId : '',
    courierName: typeof raw.courierName === 'string' ? raw.courierName : '',
    courierPhone: typeof raw.courierPhone === 'string' ? raw.courierPhone : '',
    courierEmail: typeof raw.courierEmail === 'string' ? raw.courierEmail : '',
    courierNotifiedAt: typeof raw.courierNotifiedAt === 'string' ? raw.courierNotifiedAt : '',
  };
}

export async function fetchAllOrdersForAdmin(): Promise<OrderRecord[]> {
  const path = 'orders';
  try {
    const snap = await getDocs(query(collection(db, 'orders'), orderBy('createdAt', 'desc'), limit(100)));
    return snap.docs.map((d) => mapOrderRecord(d.id, d.data() as Partial<Omit<OrderRecord, 'id'>>));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeOrdersForAdmin(
  onData: (orders: OrderRecord[]) => void,
  onErr?: (err: unknown) => void,
): Unsubscribe {
  const q = query(collection(db, 'orders'), orderBy('createdAt', 'desc'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) =>
        mapOrderRecord(d.id, d.data() as Partial<Omit<OrderRecord, 'id'>>),
      );
      onData(list);
    },
    (error) => {
      if (onErr) onErr(error);
      else handleFirestoreError(error, OperationType.LIST, 'orders');
    },
  );
}

export async function fetchOrdersForCustomer(uid: string): Promise<OrderRecord[]> {
  const path = 'orders';
  try {
    const snap = await getDocs(
      query(collection(db, 'orders'), where('customerUid', '==', uid), limit(30)),
    );
    const items = snap.docs.map((d) =>
      mapOrderRecord(d.id, d.data() as Partial<Omit<OrderRecord, 'id'>>),
    );
    return items.sort((a, b) => {
      const aTime = (a.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
      const bTime = (b.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
      return bTime - aTime;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeOrdersForCustomer(
  uid: string,
  onData: (orders: OrderRecord[]) => void,
  onErr?: (err: unknown) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'orders'),
    where('customerUid', '==', uid),
    limit(30),
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => mapOrderRecord(d.id, d.data() as Partial<Omit<OrderRecord, 'id'>>))
        .sort((a, b) => {
          const aTime = (a.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
          const bTime = (b.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
          return bTime - aTime;
        });
      onData(items);
    },
    (error) => {
      if (onErr) onErr(error);
      else handleFirestoreError(error, OperationType.LIST, 'orders');
    },
  );
}

function getCurrentActorInfo(fallbackName?: string) {
  const current = auth.currentUser;
  const uid = current?.uid || 'system';
  const email = (current?.email || '').trim().toLowerCase();
  const name = (current?.displayName || fallbackName || email || 'Administrador').trim().slice(0, 120);
  return { uid, email, name };
}

function makeAuditId(prefix = 'aud'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function updateOrderStatus(
  orderId: string,
  status: OrderStatus,
  cancelReason = '',
  clearValuesOnCancel = false,
): Promise<void> {
  const path = `orders/${orderId}`;
  const actor = getCurrentActorInfo();
  try {
    await runTransaction(db, async (tx) => {
      const orderRef = doc(db, 'orders', orderId);
      const orderSnap = await tx.get(orderRef);
      if (!orderSnap.exists()) return;

      const existingOrder = orderSnap.data() as Omit<OrderRecord, 'id'>;
      const restockUpdates: Array<{
        ref: ReturnType<typeof doc>;
        nextStock: number;
      }> = [];

      if (status === 'cancelled' && existingOrder.status !== 'cancelled') {
        const qtyByProduct = new Map<string, number>();
        for (const item of existingOrder.items || []) {
          if (!item.productId) continue;
          const prev = qtyByProduct.get(item.productId) ?? 0;
          qtyByProduct.set(
            item.productId,
            prev + Math.max(1, Math.floor(Number(item.quantity) || 1)),
          );
        }

        for (const [productId, restoreQty] of qtyByProduct.entries()) {
          const prodRef = doc(db, 'products', productId);
          const prodSnap = await tx.get(prodRef);
          if (prodSnap.exists()) {
            const pData = prodSnap.data() as Partial<Product>;
            if (pData.trackStock === true) {
              const currentStock = Math.max(0, Math.floor(Number(pData.stockQuantity) || 0));
              restockUpdates.push({
                ref: prodRef,
                nextStock: Math.min(100000, currentStock + restoreQty),
              });
            }
          }
        }
      }

      // Pre-read financial records BEFORE any writes inside the transaction
      const ledgerRef = doc(db, 'courierDeliveryLedgers', orderId);
      const ledgerSnap = await tx.get(ledgerRef);

      const existingCourierId = (existingOrder.courierId || '').trim();
      let resolvedCourierEmail = (existingOrder.courierEmail || '').trim().toLowerCase();
      let resolvedCourierName = (existingOrder.courierName || '').trim();

      if (
        status === 'completed' &&
        existingOrder.deliveryType === 'delivery' &&
        existingCourierId &&
        (!resolvedCourierEmail || !resolvedCourierName)
      ) {
        const courierSnap = await tx.get(doc(db, 'couriers', existingCourierId));
        if (courierSnap.exists()) {
          const cData = courierSnap.data() as Partial<Courier>;
          resolvedCourierEmail = resolvedCourierEmail || (cData.email || '').trim().toLowerCase();
          resolvedCourierName = resolvedCourierName || (cData.name || '').trim();
        }
      }

      const completionDateKey = getBrasiliaDateKey();
      const dailyKey = existingCourierId ? `${existingCourierId}__${completionDateKey}` : '';
      const canGrantFinance =
        status === 'completed' &&
        existingOrder.deliveryType === 'delivery' &&
        Boolean(existingCourierId) &&
        resolvedCourierEmail.length >= 3;

      const stipendRef = dailyKey ? doc(db, 'courierDailyStipends', dailyKey) : null;
      const benefitRef = dailyKey ? doc(db, 'courierAcaiBenefits', dailyKey) : null;
      const stipendSnap = canGrantFinance && stipendRef ? await tx.get(stipendRef) : null;
      const benefitSnap = canGrantFinance && benefitRef ? await tx.get(benefitRef) : null;

      // Pre-read first-purchase claims when cancelling so cancelled orders release eligibility
      const cancelPhoneKey = normalizeCanonicalPhone(
        existingOrder.normalizedPhone || existingOrder.customerPhone,
      );
      const cancelClaimRef =
        status === 'cancelled' && cancelPhoneKey
          ? doc(db, 'firstPurchaseClaims', cancelPhoneKey)
          : null;
      const cancelUidClaimRef =
        status === 'cancelled' && existingOrder.customerUid
          ? doc(db, 'firstPurchaseClaims', `uid_${existingOrder.customerUid}`)
          : null;
      const cancelClaimSnap = cancelClaimRef ? await tx.get(cancelClaimRef) : null;
      const cancelUidClaimSnap = cancelUidClaimRef ? await tx.get(cancelUidClaimRef) : null;

      // Execute writes
      for (const upd of restockUpdates) {
        tx.update(upd.ref, {
          stockQuantity: upd.nextStock,
          updatedAt: serverTimestamp(),
        });
      }

      const updatePayload: Record<string, unknown> = {
        status,
        cancelReason: cancelReason.trim().slice(0, 200),
        courierId: existingCourierId.slice(0, 128),
        courierName: (resolvedCourierName || existingOrder.courierName || '').slice(0, 120),
        courierPhone: (existingOrder.courierPhone ?? '').slice(0, 30),
        courierEmail: (resolvedCourierEmail || existingOrder.courierEmail || '')
          .trim()
          .toLowerCase()
          .slice(0, 160),
        courierNotifiedAt: (existingOrder.courierNotifiedAt ?? '').slice(0, 40),
        updatedAt: serverTimestamp(),
      };

      if (status === 'cancelled' && clearValuesOnCancel) {
        updatePayload.subtotal = 0;
        updatePayload.deliveryFee = 0;
        updatePayload.otherFees = 0;
        updatePayload.discount = 0;
        updatePayload.firstPurchaseDiscount = 0;
        updatePayload.couponDiscount = 0;
        updatePayload.discountTypeLabel = '';
        updatePayload.total = 0;
        updatePayload.needsChange = false;
        updatePayload.changeFor = 0;
        updatePayload.items = (existingOrder.items || []).map((item) => ({
          ...item,
          unitPrice: 0,
          lineTotal: 0,
        }));
      }

      tx.update(orderRef, updatePayload);

      if (
        cancelClaimRef &&
        cancelClaimSnap &&
        cancelClaimSnap.exists() &&
        (cancelClaimSnap.data() as FirstPurchaseClaim).status === 'active' &&
        (cancelClaimSnap.data() as FirstPurchaseClaim).orderId === orderId
      ) {
        tx.update(cancelClaimRef, {
          status: 'released',
          updatedAt: serverTimestamp(),
        });
      }

      if (
        cancelUidClaimRef &&
        cancelUidClaimSnap &&
        cancelUidClaimSnap.exists() &&
        (cancelUidClaimSnap.data() as FirstPurchaseClaim).status === 'active' &&
        (cancelUidClaimSnap.data() as FirstPurchaseClaim).orderId === orderId
      ) {
        tx.update(cancelUidClaimRef, {
          status: 'released',
          updatedAt: serverTimestamp(),
        });
      }

      // Void active delivery ledger if an already-completed order is cancelled later
      if (status === 'cancelled' && ledgerSnap.exists()) {
        const ledgerData = ledgerSnap.data() as CourierDeliveryLedger;
        if (ledgerData.status === 'active') {
          tx.update(ledgerRef, {
            status: 'voided',
            updatedAt: serverTimestamp(),
          });
          tx.set(doc(db, 'courierFinanceAudits', makeAuditId('aud_void')), {
            entityType: 'delivery_ledger',
            entityId: orderId,
            action: 'admin_adjustment',
            courierId: ledgerData.courierId,
            courierName: ledgerData.courierName,
            courierEmail: ledgerData.courierEmail,
            dateKey: ledgerData.dateKey,
            amountCents: -ledgerData.amountCents,
            description: `Pedido #${ledgerData.orderCode} cancelado após entrega: lançamento de ${formatCents(ledgerData.amountCents)} anulado.`,
            actorUid: actor.uid,
            actorEmail: actor.email,
            actorName: actor.name,
            createdAt: serverTimestamp(),
          });
        }
      }

      // Grant delivery remuneration + once-per-day stipend & açaí benefit atomically
      if (canGrantFinance && stipendRef && benefitRef) {
        const courierNameSafe = (resolvedCourierName || 'Entregador').slice(0, 120);
        const orderCodeSafe = (existingOrder.orderCode || orderId.slice(-4)).slice(0, 20);
        const nowIso = new Date().toISOString().slice(0, 40);

        if (!ledgerSnap.exists()) {
          tx.set(ledgerRef, {
            orderId,
            orderCode: orderCodeSafe,
            courierId: existingCourierId.slice(0, 128),
            courierName: courierNameSafe,
            courierEmail: resolvedCourierEmail.slice(0, 160),
            dateKey: completionDateKey,
            amountCents: DELIVERY_FEE_CENTS,
            status: 'active',
            customerName: (existingOrder.customerName || '').slice(0, 120),
            neighborhood: (existingOrder.neighborhood || '').slice(0, 120),
            city: (existingOrder.city || '').slice(0, 100),
            deliveredAt: nowIso,
            createdByEmail: actor.email.slice(0, 160),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          tx.set(doc(db, 'courierFinanceAudits', makeAuditId('aud_del')), {
            entityType: 'delivery_ledger',
            entityId: orderId,
            action: 'delivery_recorded',
            courierId: existingCourierId.slice(0, 128),
            courierName: courierNameSafe,
            courierEmail: resolvedCourierEmail.slice(0, 160),
            dateKey: completionDateKey,
            amountCents: DELIVERY_FEE_CENTS,
            description: `Entrega concluída #${orderCodeSafe}: +${formatCents(DELIVERY_FEE_CENTS)} creditado.`,
            actorUid: actor.uid,
            actorEmail: actor.email,
            actorName: actor.name,
            createdAt: serverTimestamp(),
          });
        }

        if (stipendSnap && !stipendSnap.exists()) {
          tx.set(stipendRef, {
            courierId: existingCourierId.slice(0, 128),
            courierName: courierNameSafe,
            courierEmail: resolvedCourierEmail.slice(0, 160),
            dateKey: completionDateKey,
            amountCents: DAILY_STIPEND_CENTS,
            status: 'active',
            triggerOrderId: orderId,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          tx.set(doc(db, 'courierFinanceAudits', makeAuditId('aud_stp')), {
            entityType: 'stipend',
            entityId: dailyKey,
            action: 'stipend_granted',
            courierId: existingCourierId.slice(0, 128),
            courierName: courierNameSafe,
            courierEmail: resolvedCourierEmail.slice(0, 160),
            dateKey: completionDateKey,
            amountCents: DAILY_STIPEND_CENTS,
            description: `Ajuda de custo diária (${completionDateKey}): +${formatCents(DAILY_STIPEND_CENTS)} concedida.`,
            actorUid: actor.uid,
            actorEmail: actor.email,
            actorName: actor.name,
            createdAt: serverTimestamp(),
          });
        }

        if (benefitSnap && !benefitSnap.exists()) {
          tx.set(benefitRef, {
            courierId: existingCourierId.slice(0, 128),
            courierName: courierNameSafe,
            courierEmail: resolvedCourierEmail.slice(0, 160),
            dateKey: completionDateKey,
            volumeMl: ACAI_BENEFIT_ML,
            estimatedCostCents: 0,
            status: 'available',
            triggerOrderId: orderId,
            releasedAt: '',
            releasedByEmail: '',
            releasedByName: '',
            notes: '',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          tx.set(doc(db, 'courierFinanceAudits', makeAuditId('aud_acai')), {
            entityType: 'acai_benefit',
            entityId: dailyKey,
            action: 'acai_granted',
            courierId: existingCourierId.slice(0, 128),
            courierName: courierNameSafe,
            courierEmail: resolvedCourierEmail.slice(0, 160),
            dateKey: completionDateKey,
            amountCents: 0,
            description: `Benefício diário de 1 açaí de ${ACAI_BENEFIT_ML} ml (${completionDateKey}) liberado.`,
            actorUid: actor.uid,
            actorEmail: actor.email,
            actorName: actor.name,
            createdAt: serverTimestamp(),
          });
        }
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteOrder(orderId: string): Promise<void> {
  const path = `orders/${orderId}`;
  try {
    await deleteDoc(doc(db, 'orders', orderId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteCancelledOrders(orderIds: string[]): Promise<void> {
  if (orderIds.length === 0) return;
  const path = 'orders';
  try {
    const batch = writeBatch(db);
    for (const id of orderIds.slice(0, 100)) {
      batch.delete(doc(db, 'orders', id));
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function emailToManagerKey(email: string): string {
  return email
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_')
    .slice(0, 128);
}

export async function fetchAdminAccessInfo(
  uid: string,
  email: string | null,
  emailVerified = true,
): Promise<AdminAccessInfo> {
  if (!emailVerified) {
    return { isAdmin: false, role: null };
  }
  const normalizedEmail = email ? email.trim().toLowerCase() : '';
  if (normalizedEmail === 'wesleiwilliamemprego@gmail.com') {
    return { isAdmin: true, role: 'owner', managerName: null };
  }
  try {
    const adminSnap = await getDoc(doc(db, 'admins', uid));
    if (adminSnap.exists()) {
      return { isAdmin: true, role: 'admin', managerName: null };
    }
  } catch {
    // Continue checking manager allowlist
  }

  if (normalizedEmail) {
    try {
      const key = emailToManagerKey(normalizedEmail);
      const managerSnap = await getDoc(doc(db, 'managers', key));
      if (managerSnap.exists()) {
        const data = managerSnap.data() as Partial<ManagerUser>;
        if (data.active === true && data.email === normalizedEmail) {
          return {
            isAdmin: true,
            role: 'manager',
            managerName: data.name || null,
          };
        }
      }
    } catch {
      // Not a manager
    }
  }

  return { isAdmin: false, role: null };
}

export async function checkUserIsAdmin(
  uid: string,
  email: string | null,
  emailVerified = true,
): Promise<boolean> {
  const info = await fetchAdminAccessInfo(uid, email, emailVerified);
  return info.isAdmin;
}

export async function fetchManagers(): Promise<ManagerUser[]> {
  const path = 'managers';
  try {
    const snap = await getDocs(query(collection(db, 'managers'), limit(100)));
    const items = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ManagerUser, 'id'>) }));
    return items.sort((a, b) => a.name.localeCompare(b.name));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveManager(
  manager: Omit<ManagerUser, 'id' | 'createdAt' | 'updatedAt'>,
  isNew: boolean,
): Promise<void> {
  const normalizedEmail = manager.email.trim().toLowerCase().slice(0, 160);
  const managerId = emailToManagerKey(normalizedEmail);
  const path = `managers/${managerId}`;
  try {
    const docRef = doc(db, 'managers', managerId);
    let createdAt: unknown = serverTimestamp();
    if (!isNew) {
      const existingSnap = await getDoc(docRef);
      if (existingSnap.exists()) {
        createdAt = existingSnap.data().createdAt;
      }
    } else {
      const existingSnap = await getDoc(docRef);
      if (existingSnap.exists()) {
        createdAt = existingSnap.data().createdAt;
      }
    }
    await setDoc(docRef, {
      email: normalizedEmail,
      name: manager.name.trim().slice(0, 120),
      roleLabel: (manager.roleLabel || 'Gerente').trim().slice(0, 80),
      active: Boolean(manager.active),
      addedByEmail: manager.addedByEmail.trim().toLowerCase().slice(0, 160),
      createdAt,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteManager(id: string): Promise<void> {
  const path = `managers/${id}`;
  try {
    await deleteDoc(doc(db, 'managers', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchUserProfile(uid: string): Promise<UserProfile | null> {
  const path = `users/${uid}/profile/main`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'profile', 'main'));
    return snap.exists() ? (snap.data() as UserProfile) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveUserProfile(profile: UserProfile): Promise<void> {
  const path = `users/${profile.uid}/profile/main`;
  try {
    await setDoc(doc(db, 'users', profile.uid, 'profile', 'main'), {
      uid: profile.uid,
      name: profile.name.trim().slice(0, 120),
      phone: profile.phone.trim().slice(0, 30),
      cep: profile.cep.trim().slice(0, 20),
      street: profile.street.trim().slice(0, 160),
      number: profile.number.trim().slice(0, 30),
      neighborhood: profile.neighborhood.trim().slice(0, 120),
      city: profile.city.trim().slice(0, 100),
      state: 'RS',
      complement: profile.complement.trim().slice(0, 120),
      reference: profile.reference.trim().slice(0, 160),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

function mapCourierDoc(id: string, raw: Partial<Omit<Courier, 'id'>>): Courier {
  const validVehicles: CourierVehicle[] = ['Moto', 'Bicicleta', 'Carro', 'Outro'];
  const vehicle = validVehicles.includes(raw.vehicle as CourierVehicle)
    ? (raw.vehicle as CourierVehicle)
    : 'Moto';
  return {
    id,
    name: raw.name || '',
    whatsappNumber: raw.whatsappNumber || '',
    email: (raw.email || '').trim().toLowerCase(),
    vehicle,
    plate: raw.plate || '',
    city: raw.city || '',
    assignedNeighborhoods: Array.isArray(raw.assignedNeighborhoods)
      ? raw.assignedNeighborhoods.filter((n): n is string => typeof n === 'string')
      : [],
    active: Boolean(raw.active ?? true),
    available: Boolean(raw.available ?? true),
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
  };
}

export async function fetchCouriers(): Promise<Courier[]> {
  const path = 'couriers';
  try {
    const snap = await getDocs(query(collection(db, 'couriers'), limit(100)));
    const items = snap.docs.map((d) =>
      mapCourierDoc(d.id, d.data() as Partial<Omit<Courier, 'id'>>),
    );
    return items.sort((a, b) => a.name.localeCompare(b.name));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeCouriersForAdmin(
  onData: (couriers: Courier[]) => void,
  onErr?: (err: unknown) => void,
): Unsubscribe {
  const q = query(collection(db, 'couriers'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => mapCourierDoc(d.id, d.data() as Partial<Omit<Courier, 'id'>>))
        .sort((a, b) => a.name.localeCompare(b.name));
      onData(items);
    },
    (error) => {
      if (onErr) onErr(error);
      else handleFirestoreError(error, OperationType.LIST, 'couriers');
    },
  );
}

export async function saveCourier(courier: Courier, isNew: boolean): Promise<string> {
  const courierId = courier.id || `cour_${Date.now()}`;
  const path = `couriers/${courierId}`;
  try {
    const docRef = doc(db, 'couriers', courierId);
    let createdAt: unknown = serverTimestamp();
    if (!isNew) {
      const existingSnap = await getDoc(docRef);
      if (existingSnap.exists()) {
        createdAt = existingSnap.data().createdAt;
      }
    }
    const neighborhoods = Array.from(
      new Set(
        (courier.assignedNeighborhoods || [])
          .map((n) => n.trim().slice(0, 120))
          .filter(Boolean),
      ),
    ).slice(0, 100);

    await setDoc(docRef, {
      name: courier.name.trim().slice(0, 120),
      whatsappNumber: courier.whatsappNumber.trim().slice(0, 30),
      email: courier.email.trim().toLowerCase().slice(0, 160),
      vehicle: courier.vehicle || 'Moto',
      plate: courier.plate.trim().toUpperCase().slice(0, 20),
      city: courier.city.trim().slice(0, 100),
      assignedNeighborhoods: neighborhoods,
      active: Boolean(courier.active),
      available: Boolean(courier.available),
      createdAt,
      updatedAt: serverTimestamp(),
    });
    return courierId;
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteCourier(courierId: string): Promise<void> {
  const path = `couriers/${courierId}`;
  try {
    await deleteDoc(doc(db, 'couriers', courierId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function findBestAvailableCourier(
  order: OrderRecord,
  couriers: Courier[],
  allOrders: OrderRecord[],
): Courier | null {
  const activeAvailable = couriers.filter((c) => c.active && c.available);
  if (activeAvailable.length === 0) return null;

  const withWhatsApp = activeAvailable.filter(
    (c) => normalizePhoneForWhatsApp(c.whatsappNumber).length >= 10,
  );
  const candidates = withWhatsApp.length > 0 ? withWhatsApp : activeAvailable;

  const activeOrderCountByCourier = new Map<string, number>();
  for (const o of allOrders) {
    if (
      o.courierId &&
      (o.status === 'pending' || o.status === 'preparing' || o.status === 'delivering')
    ) {
      activeOrderCountByCourier.set(
        o.courierId,
        (activeOrderCountByCourier.get(o.courierId) ?? 0) + 1,
      );
    }
  }

  const orderNeighborhood = (order.neighborhood || '').trim().toLowerCase();
  const orderCity = (order.city || '').trim().toLowerCase();

  let bestCourier: Courier | null = null;
  let bestScore = -Infinity;

  for (const c of candidates) {
    let score = 0;
    const courierNeighborhoods = (c.assignedNeighborhoods || []).map((n) =>
      n.trim().toLowerCase(),
    );
    if (orderNeighborhood && courierNeighborhoods.includes(orderNeighborhood)) {
      score += 100;
    } else if (courierNeighborhoods.length === 0) {
      // General courier serving all neighborhoods
      score += 15;
    }

    const courierCity = (c.city || '').trim().toLowerCase();
    if (orderCity && courierCity && courierCity === orderCity) {
      score += 30;
    } else if (!courierCity) {
      score += 5;
    }

    const activeLoads = activeOrderCountByCourier.get(c.id) ?? 0;
    score -= activeLoads * 5;

    if (
      score > bestScore ||
      (score === bestScore && bestCourier && c.name.localeCompare(bestCourier.name) < 0)
    ) {
      bestScore = score;
      bestCourier = c;
    }
  }

  return bestCourier;
}

export async function assignCourierToOrder(
  orderId: string,
  courier: Courier | null,
  markNotified = false,
): Promise<void> {
  const path = `orders/${orderId}`;
  try {
    await runTransaction(db, async (tx) => {
      const orderRef = doc(db, 'orders', orderId);
      const orderSnap = await tx.get(orderRef);
      if (!orderSnap.exists()) return;

      tx.update(orderRef, {
        courierId: courier ? courier.id.slice(0, 128) : '',
        courierName: courier ? courier.name.trim().slice(0, 120) : '',
        courierPhone: courier ? courier.whatsappNumber.trim().slice(0, 30) : '',
        courierEmail: courier ? courier.email.trim().toLowerCase().slice(0, 160) : '',
        courierNotifiedAt: courier && markNotified ? new Date().toISOString().slice(0, 40) : '',
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markOrderCourierNotified(orderId: string): Promise<void> {
  const path = `orders/${orderId}`;
  try {
    await runTransaction(db, async (tx) => {
      const orderRef = doc(db, 'orders', orderId);
      const orderSnap = await tx.get(orderRef);
      if (!orderSnap.exists()) return;
      const existing = orderSnap.data() as Partial<OrderRecord>;

      tx.update(orderRef, {
        courierId: (existing.courierId ?? '').slice(0, 128),
        courierName: (existing.courierName ?? '').slice(0, 120),
        courierPhone: (existing.courierPhone ?? '').slice(0, 30),
        courierEmail: (existing.courierEmail ?? '').trim().toLowerCase().slice(0, 160),
        courierNotifiedAt: new Date().toISOString().slice(0, 40),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchCourierByEmail(email: string): Promise<Courier | null> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;
  try {
    const snap = await getDocs(
      query(collection(db, 'couriers'), where('email', '==', normalized), limit(5)),
    );
    if (snap.empty) return null;
    const docs = snap.docs.map((d) =>
      mapCourierDoc(d.id, d.data() as Partial<Omit<Courier, 'id'>>),
    );
    return docs.find((c) => c.active) || docs[0];
  } catch {
    return null;
  }
}

export function subscribeCourierByEmail(
  email: string,
  onData: (courier: Courier | null) => void,
  onErr?: (err: unknown) => void,
): Unsubscribe {
  const normalized = email.trim().toLowerCase();
  const q = query(collection(db, 'couriers'), where('email', '==', normalized), limit(5));
  return onSnapshot(
    q,
    (snap) => {
      if (snap.empty) {
        onData(null);
        return;
      }
      const docs = snap.docs.map((d) =>
        mapCourierDoc(d.id, d.data() as Partial<Omit<Courier, 'id'>>),
      );
      onData(docs.find((c) => c.active) || docs[0]);
    },
    (error) => {
      if (onErr) onErr(error);
      else handleFirestoreError(error, OperationType.LIST, 'couriers');
    },
  );
}

export async function updateCourierAvailability(
  courierId: string,
  available: boolean,
): Promise<void> {
  const path = `couriers/${courierId}`;
  try {
    await updateDoc(doc(db, 'couriers', courierId), {
      available: Boolean(available),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeOrdersForCourier(
  courierEmail: string,
  onData: (orders: OrderRecord[]) => void,
  onErr?: (err: unknown) => void,
): Unsubscribe {
  const normalized = courierEmail.trim().toLowerCase();
  const q = query(
    collection(db, 'orders'),
    where('courierEmail', '==', normalized),
    limit(100),
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) =>
        mapOrderRecord(d.id, d.data() as Partial<Omit<OrderRecord, 'id'>>),
      );
      items.sort((a, b) => {
        const aTime = (a.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
        const bTime = (b.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
        return bTime - aTime;
      });
      onData(items);
    },
    (error) => {
      if (onErr) onErr(error);
      else handleFirestoreError(error, OperationType.LIST, 'orders');
    },
  );
}

export async function updateCourierOrderLocation(
  orderId: string,
  lat: number,
  lng: number,
): Promise<void> {
  const path = `orders/${orderId}`;
  try {
    await updateDoc(doc(db, 'orders', orderId), {
      courierLat: Number(lat.toFixed(6)),
      courierLng: Number(lng.toFixed(6)),
      courierLocationUpdatedAt: new Date().toISOString().slice(0, 40),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function advanceOrderStatusByCourier(
  orderId: string,
  nextStatus: 'delivering' | 'completed',
  initialCoords?: { lat: number; lng: number } | null,
): Promise<void> {
  const path = `orders/${orderId}`;
  const actor = getCurrentActorInfo();
  try {
    await runTransaction(db, async (tx) => {
      const orderRef = doc(db, 'orders', orderId);
      const orderSnap = await tx.get(orderRef);
      if (!orderSnap.exists()) return;

      const existingOrder = orderSnap.data() as Omit<OrderRecord, 'id'>;
      const existingCourierId = (existingOrder.courierId || '').trim();
      const existingCourierEmail = (existingOrder.courierEmail || '').trim().toLowerCase();
      const existingCourierName = (existingOrder.courierName || actor.name || 'Entregador').trim();

      const completionDateKey = getBrasiliaDateKey();
      const dailyKey = existingCourierId ? `${existingCourierId}__${completionDateKey}` : '';
      const canGrantFinance =
        nextStatus === 'completed' &&
        existingOrder.deliveryType === 'delivery' &&
        Boolean(existingCourierId) &&
        existingCourierEmail.length >= 3;

      const ledgerRef = doc(db, 'courierDeliveryLedgers', orderId);
      const stipendRef = dailyKey ? doc(db, 'courierDailyStipends', dailyKey) : null;
      const benefitRef = dailyKey ? doc(db, 'courierAcaiBenefits', dailyKey) : null;

      const ledgerSnap = canGrantFinance ? await tx.get(ledgerRef) : null;
      const stipendSnap = canGrantFinance && stipendRef ? await tx.get(stipendRef) : null;
      const benefitSnap = canGrantFinance && benefitRef ? await tx.get(benefitRef) : null;

      const updatePayload: Record<string, unknown> = {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      };
      if (
        nextStatus === 'delivering' &&
        initialCoords &&
        Number.isFinite(initialCoords.lat) &&
        Number.isFinite(initialCoords.lng)
      ) {
        updatePayload.courierLat = Number(initialCoords.lat.toFixed(6));
        updatePayload.courierLng = Number(initialCoords.lng.toFixed(6));
        updatePayload.courierLocationUpdatedAt = new Date().toISOString().slice(0, 40);
      }

      tx.update(orderRef, updatePayload);

      if (canGrantFinance && stipendRef && benefitRef) {
        const orderCodeSafe = (existingOrder.orderCode || orderId.slice(-4)).slice(0, 20);
        const nowIso = new Date().toISOString().slice(0, 40);

        if (ledgerSnap && !ledgerSnap.exists()) {
          tx.set(ledgerRef, {
            orderId,
            orderCode: orderCodeSafe,
            courierId: existingCourierId.slice(0, 128),
            courierName: existingCourierName.slice(0, 120),
            courierEmail: existingCourierEmail.slice(0, 160),
            dateKey: completionDateKey,
            amountCents: DELIVERY_FEE_CENTS,
            status: 'active',
            customerName: (existingOrder.customerName || '').slice(0, 120),
            neighborhood: (existingOrder.neighborhood || '').slice(0, 120),
            city: (existingOrder.city || '').slice(0, 100),
            deliveredAt: nowIso,
            createdByEmail: actor.email.slice(0, 160),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          tx.set(doc(db, 'courierFinanceAudits', makeAuditId('aud_del')), {
            entityType: 'delivery_ledger',
            entityId: orderId,
            action: 'delivery_recorded',
            courierId: existingCourierId.slice(0, 128),
            courierName: existingCourierName.slice(0, 120),
            courierEmail: existingCourierEmail.slice(0, 160),
            dateKey: completionDateKey,
            amountCents: DELIVERY_FEE_CENTS,
            description: `Entrega concluída pelo entregador (#${orderCodeSafe}): +${formatCents(DELIVERY_FEE_CENTS)}.`,
            actorUid: actor.uid,
            actorEmail: actor.email,
            actorName: actor.name,
            createdAt: serverTimestamp(),
          });
        }

        if (stipendSnap && !stipendSnap.exists()) {
          tx.set(stipendRef, {
            courierId: existingCourierId.slice(0, 128),
            courierName: existingCourierName.slice(0, 120),
            courierEmail: existingCourierEmail.slice(0, 160),
            dateKey: completionDateKey,
            amountCents: DAILY_STIPEND_CENTS,
            status: 'active',
            triggerOrderId: orderId,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          tx.set(doc(db, 'courierFinanceAudits', makeAuditId('aud_stp')), {
            entityType: 'stipend',
            entityId: dailyKey,
            action: 'stipend_granted',
            courierId: existingCourierId.slice(0, 128),
            courierName: existingCourierName.slice(0, 120),
            courierEmail: existingCourierEmail.slice(0, 160),
            dateKey: completionDateKey,
            amountCents: DAILY_STIPEND_CENTS,
            description: `Ajuda de custo diária (${completionDateKey}): +${formatCents(DAILY_STIPEND_CENTS)}.`,
            actorUid: actor.uid,
            actorEmail: actor.email,
            actorName: actor.name,
            createdAt: serverTimestamp(),
          });
        }

        if (benefitSnap && !benefitSnap.exists()) {
          tx.set(benefitRef, {
            courierId: existingCourierId.slice(0, 128),
            courierName: existingCourierName.slice(0, 120),
            courierEmail: existingCourierEmail.slice(0, 160),
            dateKey: completionDateKey,
            volumeMl: ACAI_BENEFIT_ML,
            estimatedCostCents: 0,
            status: 'available',
            triggerOrderId: orderId,
            releasedAt: '',
            releasedByEmail: '',
            releasedByName: '',
            notes: '',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          tx.set(doc(db, 'courierFinanceAudits', makeAuditId('aud_acai')), {
            entityType: 'acai_benefit',
            entityId: dailyKey,
            action: 'acai_granted',
            courierId: existingCourierId.slice(0, 128),
            courierName: existingCourierName.slice(0, 120),
            courierEmail: existingCourierEmail.slice(0, 160),
            dateKey: completionDateKey,
            amountCents: 0,
            description: `Benefício diário de 1 açaí de ${ACAI_BENEFIT_ML} ml (${completionDateKey}) liberado.`,
            actorUid: actor.uid,
            actorEmail: actor.email,
            actorName: actor.name,
            createdAt: serverTimestamp(),
          });
        }
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// --- Courier Financial & Payment Subscriptions & Operations ---

export function subscribeCourierDeliveryLedgers(
  onData: (items: CourierDeliveryLedger[]) => void,
  courierEmailFilter?: string,
  onErr?: (err: unknown) => void,
): Unsubscribe {
  const normalized = courierEmailFilter?.trim().toLowerCase();
  const q = normalized
    ? query(
        collection(db, 'courierDeliveryLedgers'),
        where('courierEmail', '==', normalized),
        limit(400),
      )
    : query(collection(db, 'courierDeliveryLedgers'), limit(500));

  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<CourierDeliveryLedger, 'id'>),
        }))
        .sort((a, b) => b.dateKey.localeCompare(a.dateKey) || b.deliveredAt.localeCompare(a.deliveredAt));
      onData(items);
    },
    (error) => {
      if (onErr) onErr(error);
      else handleFirestoreError(error, OperationType.LIST, 'courierDeliveryLedgers');
    },
  );
}

export function subscribeCourierDailyStipends(
  onData: (items: CourierDailyStipend[]) => void,
  courierEmailFilter?: string,
  onErr?: (err: unknown) => void,
): Unsubscribe {
  const normalized = courierEmailFilter?.trim().toLowerCase();
  const q = normalized
    ? query(
        collection(db, 'courierDailyStipends'),
        where('courierEmail', '==', normalized),
        limit(400),
      )
    : query(collection(db, 'courierDailyStipends'), limit(500));

  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<CourierDailyStipend, 'id'>),
        }))
        .sort((a, b) => b.dateKey.localeCompare(a.dateKey));
      onData(items);
    },
    (error) => {
      if (onErr) onErr(error);
      else handleFirestoreError(error, OperationType.LIST, 'courierDailyStipends');
    },
  );
}

export function subscribeCourierAcaiBenefits(
  onData: (items: CourierAcaiBenefit[]) => void,
  courierEmailFilter?: string,
  onErr?: (err: unknown) => void,
): Unsubscribe {
  const normalized = courierEmailFilter?.trim().toLowerCase();
  const q = normalized
    ? query(
        collection(db, 'courierAcaiBenefits'),
        where('courierEmail', '==', normalized),
        limit(400),
      )
    : query(collection(db, 'courierAcaiBenefits'), limit(500));

  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<CourierAcaiBenefit, 'id'>),
        }))
        .sort((a, b) => b.dateKey.localeCompare(a.dateKey));
      onData(items);
    },
    (error) => {
      if (onErr) onErr(error);
      else handleFirestoreError(error, OperationType.LIST, 'courierAcaiBenefits');
    },
  );
}

export function subscribeCourierPayments(
  onData: (items: CourierPayment[]) => void,
  courierEmailFilter?: string,
  onErr?: (err: unknown) => void,
): Unsubscribe {
  const normalized = courierEmailFilter?.trim().toLowerCase();
  const q = normalized
    ? query(
        collection(db, 'courierPayments'),
        where('courierEmail', '==', normalized),
        limit(400),
      )
    : query(collection(db, 'courierPayments'), limit(500));

  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<CourierPayment, 'id'>),
        }))
        .sort((a, b) => b.paymentDate.localeCompare(a.paymentDate));
      onData(items);
    },
    (error) => {
      if (onErr) onErr(error);
      else handleFirestoreError(error, OperationType.LIST, 'courierPayments');
    },
  );
}

export function subscribeCourierDailyClosings(
  onData: (items: CourierDailyClosing[]) => void,
  onErr?: (err: unknown) => void,
): Unsubscribe {
  const q = query(collection(db, 'courierDailyClosings'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<CourierDailyClosing, 'id'>),
        }))
        .sort((a, b) => b.dateKey.localeCompare(a.dateKey));
      onData(items);
    },
    (error) => {
      if (onErr) onErr(error);
      else handleFirestoreError(error, OperationType.LIST, 'courierDailyClosings');
    },
  );
}

export function subscribeCourierFinanceAudits(
  onData: (items: CourierFinanceAudit[]) => void,
  courierEmailFilter?: string,
  onErr?: (err: unknown) => void,
): Unsubscribe {
  const normalized = courierEmailFilter?.trim().toLowerCase();
  const q = normalized
    ? query(
        collection(db, 'courierFinanceAudits'),
        where('courierEmail', '==', normalized),
        limit(200),
      )
    : query(collection(db, 'courierFinanceAudits'), limit(300));

  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<CourierFinanceAudit, 'id'>),
        }))
        .sort((a, b) => {
          const aSec = (a.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
          const bSec = (b.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
          return bSec - aSec;
        });
      onData(items);
    },
    (error) => {
      if (onErr) onErr(error);
      else handleFirestoreError(error, OperationType.LIST, 'courierFinanceAudits');
    },
  );
}

export async function recordCourierPayment(params: {
  courierId: string;
  courierName: string;
  courierEmail: string;
  amountCents: number;
  paymentDate: string;
  paymentMethod: CourierPaymentMethod;
  notes: string;
  closingId?: string;
  idempotencyKey: string;
  actor: { uid: string; email: string; name: string };
}): Promise<string> {
  const cleanKey = params.idempotencyKey
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 120);
  if (cleanKey.length < 6) {
    throw new Error('Chave de controle do pagamento inválida.');
  }
  const amountCents = Math.round(Number(params.amountCents) || 0);
  if (amountCents < 1) {
    throw new Error('Informe um valor de pagamento maior que zero.');
  }
  const paymentId = `pay_${cleanKey}`;
  const path = `courierPayments/${paymentId}`;

  try {
    await runTransaction(db, async (tx) => {
      const payRef = doc(db, 'courierPayments', paymentId);
      const existingSnap = await tx.get(payRef);
      if (existingSnap.exists()) {
        throw new Error(
          'DUPLICATE_PAYMENT:Este pagamento já foi registrado anteriormente (proteção contra duplicidade).',
        );
      }

      const dateKey = getBrasiliaDateKey(params.paymentDate);
      const courierEmail = params.courierEmail.trim().toLowerCase().slice(0, 160);
      const courierName = params.courierName.trim().slice(0, 120);

      tx.set(payRef, {
        courierId: params.courierId.slice(0, 128),
        courierName,
        courierEmail,
        amountCents,
        paymentDate: dateKey,
        paymentMethod: params.paymentMethod,
        notes: params.notes.trim().slice(0, 300),
        closingId: (params.closingId || '').trim().slice(0, 128),
        idempotencyKey: cleanKey,
        recordedByUid: params.actor.uid.slice(0, 128),
        recordedByEmail: params.actor.email.trim().toLowerCase().slice(0, 160),
        recordedByName: params.actor.name.trim().slice(0, 120),
        status: 'confirmed',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.set(doc(db, 'courierFinanceAudits', makeAuditId('aud_pay')), {
        entityType: 'payment',
        entityId: paymentId,
        action: 'payment_recorded',
        courierId: params.courierId.slice(0, 128),
        courierName,
        courierEmail,
        dateKey,
        amountCents,
        description: `Pagamento registrado (${formatCents(amountCents)}) via ${params.paymentMethod.toUpperCase()}${params.notes ? ` — ${params.notes.trim()}` : ''}.`,
        actorUid: params.actor.uid.slice(0, 128),
        actorEmail: params.actor.email.trim().toLowerCase().slice(0, 160),
        actorName: params.actor.name.trim().slice(0, 120),
        createdAt: serverTimestamp(),
      });
    });

    return paymentId;
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('DUPLICATE_PAYMENT:')) {
      throw new Error(error.message.replace('DUPLICATE_PAYMENT:', ''));
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function reverseCourierPayment(params: {
  paymentId: string;
  reason: string;
  actor: { uid: string; email: string; name: string };
}): Promise<void> {
  const path = `courierPayments/${params.paymentId}`;
  try {
    await runTransaction(db, async (tx) => {
      const payRef = doc(db, 'courierPayments', params.paymentId);
      const paySnap = await tx.get(payRef);
      if (!paySnap.exists()) return;
      const existingPay = paySnap.data() as CourierPayment;
      if (existingPay.status === 'reversed') return;

      tx.update(payRef, {
        status: 'reversed',
        notes: `${existingPay.notes ? `${existingPay.notes} | ` : ''}Estornado: ${params.reason.trim()}`.slice(0, 300),
        updatedAt: serverTimestamp(),
      });

      tx.set(doc(db, 'courierFinanceAudits', makeAuditId('aud_rev')), {
        entityType: 'payment',
        entityId: params.paymentId,
        action: 'admin_adjustment',
        courierId: existingPay.courierId,
        courierName: existingPay.courierName,
        courierEmail: existingPay.courierEmail,
        dateKey: existingPay.paymentDate,
        amountCents: -existingPay.amountCents,
        description: `Estorno administrativo de pagamento (${formatCents(existingPay.amountCents)}): ${params.reason.trim()}.`,
        actorUid: params.actor.uid.slice(0, 128),
        actorEmail: params.actor.email.trim().toLowerCase().slice(0, 160),
        actorName: params.actor.name.trim().slice(0, 120),
        createdAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateAcaiBenefitStatus(params: {
  benefitId: string;
  status: AcaiBenefitStatus;
  estimatedCostCents: number;
  notes: string;
  actor: { uid: string; email: string; name: string };
}): Promise<void> {
  const path = `courierAcaiBenefits/${params.benefitId}`;
  try {
    await runTransaction(db, async (tx) => {
      const benRef = doc(db, 'courierAcaiBenefits', params.benefitId);
      const benSnap = await tx.get(benRef);
      if (!benSnap.exists()) return;
      const existingBen = benSnap.data() as CourierAcaiBenefit;

      const nowIso = new Date().toISOString().slice(0, 40);
      const costCents = Math.max(0, Math.min(100000, Math.round(params.estimatedCostCents || 0)));

      tx.update(benRef, {
        status: params.status,
        estimatedCostCents: costCents,
        notes: params.notes.trim().slice(0, 300),
        releasedAt: params.status === 'delivered' ? existingBen.releasedAt || nowIso : params.status === 'available' ? '' : nowIso,
        releasedByEmail: params.actor.email.trim().toLowerCase().slice(0, 160),
        releasedByName: params.actor.name.trim().slice(0, 120),
        updatedAt: serverTimestamp(),
      });

      tx.set(doc(db, 'courierFinanceAudits', makeAuditId('aud_ben')), {
        entityType: 'acai_benefit',
        entityId: params.benefitId,
        action: 'acai_status_changed',
        courierId: existingBen.courierId,
        courierName: existingBen.courierName,
        courierEmail: existingBen.courierEmail,
        dateKey: existingBen.dateKey,
        amountCents: costCents,
        description: `Benefício de açaí 30 ml (${existingBen.dateKey}) marcado como "${params.status}" · Custo loja: ${formatCents(costCents)}.`,
        actorUid: params.actor.uid.slice(0, 128),
        actorEmail: params.actor.email.trim().toLowerCase().slice(0, 160),
        actorName: params.actor.name.trim().slice(0, 120),
        createdAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveDailyClosing(
  closing: Omit<CourierDailyClosing, 'createdAt' | 'updatedAt'>,
  actor: { uid: string; email: string; name: string },
): Promise<void> {
  const path = `courierDailyClosings/${closing.dateKey}`;
  try {
    await runTransaction(db, async (tx) => {
      const closingRef = doc(db, 'courierDailyClosings', closing.dateKey);
      const existingSnap = await tx.get(closingRef);
      const createdAtValue =
        existingSnap.exists() && existingSnap.data().createdAt
          ? existingSnap.data().createdAt
          : serverTimestamp();

      tx.set(closingRef, {
        dateKey: closing.dateKey,
        closedAt: closing.closedAt.slice(0, 40),
        closedByUid: actor.uid.slice(0, 128),
        closedByEmail: actor.email.trim().toLowerCase().slice(0, 160),
        closedByName: actor.name.trim().slice(0, 120),
        totalDeliveries: Math.max(0, Math.round(closing.totalDeliveries)),
        totalDeliveryPayCents: Math.max(0, Math.round(closing.totalDeliveryPayCents)),
        totalStipendCents: Math.max(0, Math.round(closing.totalStipendCents)),
        totalDueCents: Math.max(0, Math.round(closing.totalDueCents)),
        totalPaidCents: Math.max(0, Math.round(closing.totalPaidCents)),
        totalPendingCents: Math.max(0, Math.round(closing.totalPendingCents)),
        totalAcaiBenefits: Math.max(0, Math.round(closing.totalAcaiBenefits)),
        courierSummaries: closing.courierSummaries.slice(0, 100),
        notes: closing.notes.trim().slice(0, 300),
        createdAt: createdAtValue,
        updatedAt: serverTimestamp(),
      });

      tx.set(doc(db, 'courierFinanceAudits', makeAuditId('aud_cls')), {
        entityType: 'daily_closing',
        entityId: closing.dateKey,
        action: 'daily_closing',
        courierId: '',
        courierName: 'Fechamento da Loja',
        courierEmail: '',
        dateKey: closing.dateKey,
        amountCents: Math.round(closing.totalDueCents),
        description: `Fechamento diário (${closing.dateKey}) registrado: ${closing.totalDeliveries} entrega(s), devido no dia ${formatCents(closing.totalDueCents)}, pendente geral ${formatCents(closing.totalPendingCents)}.`,
        actorUid: actor.uid.slice(0, 128),
        actorEmail: actor.email.trim().toLowerCase().slice(0, 160),
        actorName: actor.name.trim().slice(0, 120),
        createdAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function recordAdminLedgerAdjustment(params: {
  ledgerId: string;
  nextStatus: LedgerStatus;
  nextAmountCents: number;
  reason: string;
  actor: { uid: string; email: string; name: string };
}): Promise<void> {
  const path = `courierDeliveryLedgers/${params.ledgerId}`;
  try {
    await runTransaction(db, async (tx) => {
      const ledgerRef = doc(db, 'courierDeliveryLedgers', params.ledgerId);
      const ledgerSnap = await tx.get(ledgerRef);
      if (!ledgerSnap.exists()) return;
      const existingLedger = ledgerSnap.data() as CourierDeliveryLedger;

      const safeAmount = Math.max(0, Math.min(1000000, Math.round(params.nextAmountCents)));
      tx.update(ledgerRef, {
        status: params.nextStatus,
        amountCents: safeAmount,
        updatedAt: serverTimestamp(),
      });

      tx.set(doc(db, 'courierFinanceAudits', makeAuditId('aud_adj')), {
        entityType: 'delivery_ledger',
        entityId: params.ledgerId,
        action: 'admin_adjustment',
        courierId: existingLedger.courierId,
        courierName: existingLedger.courierName,
        courierEmail: existingLedger.courierEmail,
        dateKey: existingLedger.dateKey,
        amountCents: safeAmount - existingLedger.amountCents,
        description: `Correção administrativa (#${existingLedger.orderCode}): status "${params.nextStatus}", valor ${formatCents(safeAmount)}. Motivo: ${params.reason.trim()}.`,
        actorUid: params.actor.uid.slice(0, 128),
        actorEmail: params.actor.email.trim().toLowerCase().slice(0, 160),
        actorName: params.actor.name.trim().slice(0, 120),
        createdAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function backfillCompletedOrdersToFinance(
  couriers: Courier[],
  actor: { uid: string; email: string; name: string },
): Promise<{ checkedOrders: number; createdLedgers: number }> {
  const path = 'orders';
  try {
    const ordersSnap = await getDocs(
      query(collection(db, 'orders'), where('status', '==', 'completed'), limit(200)),
    );
    const courierById = new Map(couriers.map((c) => [c.id, c]));
    let createdLedgers = 0;

    for (const orderDoc of ordersSnap.docs) {
      const ord = orderDoc.data() as Omit<OrderRecord, 'id'>;
      const orderId = orderDoc.id;
      const courierId = (ord.courierId || '').trim();
      if (ord.deliveryType !== 'delivery' || !courierId) continue;

      const courierMatch = courierById.get(courierId);
      const courierEmail = (ord.courierEmail || courierMatch?.email || '').trim().toLowerCase();
      const courierName = (ord.courierName || courierMatch?.name || '').trim();
      if (!courierEmail || !courierName) continue;

      const dateKey = getBrasiliaDateKey(ord.updatedAt || ord.createdAt);
      const dailyKey = `${courierId}__${dateKey}`;

      const createdThis = await runTransaction(db, async (tx) => {
        const ledgerRef = doc(db, 'courierDeliveryLedgers', orderId);
        const stipendRef = doc(db, 'courierDailyStipends', dailyKey);
        const benefitRef = doc(db, 'courierAcaiBenefits', dailyKey);

        const [ledgerSnap, stipendSnap, benefitSnap] = await Promise.all([
          tx.get(ledgerRef),
          tx.get(stipendRef),
          tx.get(benefitRef),
        ]);

        if (ledgerSnap.exists()) {
          return false;
        }

        const orderCodeSafe = (ord.orderCode || orderId.slice(-4)).slice(0, 20);
        tx.set(ledgerRef, {
          orderId,
          orderCode: orderCodeSafe,
          courierId: courierId.slice(0, 128),
          courierName: courierName.slice(0, 120),
          courierEmail: courierEmail.slice(0, 160),
          dateKey,
          amountCents: DELIVERY_FEE_CENTS,
          status: 'active',
          customerName: (ord.customerName || '').slice(0, 120),
          neighborhood: (ord.neighborhood || '').slice(0, 120),
          city: (ord.city || '').slice(0, 100),
          deliveredAt: new Date().toISOString().slice(0, 40),
          createdByEmail: actor.email.trim().toLowerCase().slice(0, 160),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        if (!stipendSnap.exists()) {
          tx.set(stipendRef, {
            courierId: courierId.slice(0, 128),
            courierName: courierName.slice(0, 120),
            courierEmail: courierEmail.slice(0, 160),
            dateKey,
            amountCents: DAILY_STIPEND_CENTS,
            status: 'active',
            triggerOrderId: orderId,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        if (!benefitSnap.exists()) {
          tx.set(benefitRef, {
            courierId: courierId.slice(0, 128),
            courierName: courierName.slice(0, 120),
            courierEmail: courierEmail.slice(0, 160),
            dateKey,
            volumeMl: ACAI_BENEFIT_ML,
            estimatedCostCents: 0,
            status: 'available',
            triggerOrderId: orderId,
            releasedAt: '',
            releasedByEmail: '',
            releasedByName: '',
            notes: '',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        tx.set(doc(db, 'courierFinanceAudits', makeAuditId('aud_sync')), {
          entityType: 'delivery_ledger',
          entityId: orderId,
          action: 'delivery_recorded',
          courierId: courierId.slice(0, 128),
          courierName: courierName.slice(0, 120),
          courierEmail: courierEmail.slice(0, 160),
          dateKey,
          amountCents: DELIVERY_FEE_CENTS,
          description: `Sincronização histórica da entrega #${orderCodeSafe} (${dateKey}): +${formatCents(DELIVERY_FEE_CENTS)}.`,
          actorUid: actor.uid.slice(0, 128),
          actorEmail: actor.email.trim().toLowerCase().slice(0, 160),
          actorName: actor.name.trim().slice(0, 120),
          createdAt: serverTimestamp(),
        });

        return true;
      });

      if (createdThis) {
        createdLedgers += 1;
      }
    }

    return { checkedOrders: ordersSnap.size, createdLedgers };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function syncHistoricalFirstPurchaseClaims(
  orders: OrderRecord[],
): Promise<{ syncedCount: number }> {
  let syncedCount = 0;
  const seenPhones = new Set<string>();
  const validChronological = orders
    .filter((o) => o.status !== 'cancelled')
    .slice()
    .reverse();

  for (const ord of validChronological) {
    const phoneKey = normalizeCanonicalPhone(ord.normalizedPhone || ord.customerPhone);
    if (!phoneKey || seenPhones.has(phoneKey)) continue;
    seenPhones.add(phoneKey);

    try {
      const claimRef = doc(db, 'firstPurchaseClaims', phoneKey);
      const snap = await getDoc(claimRef);
      if (!snap.exists()) {
        await setDoc(claimRef, {
          claimType: 'phone',
          phoneKey,
          customerUid: ord.customerUid ?? null,
          orderId: ord.id,
          orderCode: (ord.orderCode || ord.id.slice(-4)).slice(0, 20),
          discountAppliedCents: Math.max(0, Math.round((Number(ord.firstPurchaseDiscount) || 0) * 100)),
          status: 'active',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        syncedCount += 1;
      }

      if (ord.customerUid) {
        const uidRef = doc(db, 'firstPurchaseClaims', `uid_${ord.customerUid}`);
        const uidSnap = await getDoc(uidRef);
        if (!uidSnap.exists()) {
          await setDoc(uidRef, {
            claimType: 'uid',
            phoneKey,
            customerUid: ord.customerUid,
            orderId: ord.id,
            orderCode: (ord.orderCode || ord.id.slice(-4)).slice(0, 20),
            discountAppliedCents: Math.max(0, Math.round((Number(ord.firstPurchaseDiscount) || 0) * 100)),
            status: 'active',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
    } catch {
      // Ignore individual claim sync failures so admin view remains smooth
    }
  }

  return { syncedCount };
}

