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
import { db, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import type {
  AdminAccessInfo,
  Category,
  Courier,
  CourierVehicle,
  DeliveryZone,
  ManagerUser,
  OrderRecord,
  OrderStatus,
  Product,
  Promotion,
  StoreSettings,
  Topping,
  UserProfile,
} from '../types/index.ts';
import { normalizePhoneForWhatsApp } from '../utils/format.ts';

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
    heroCarouselProductIds: Array.isArray(raw.heroCarouselProductIds)
      ? Array.from(
          new Set(
            raw.heroCarouselProductIds
              .filter((id): id is string => typeof id === 'string')
              .map((id) => id.trim().slice(0, 128))
              .filter(Boolean),
          ),
        ).slice(0, 20)
      : [],
    acceptedPaymentMethods:
      Array.isArray(raw.acceptedPaymentMethods) && raw.acceptedPaymentMethods.length > 0
        ? raw.acceptedPaymentMethods
        : DEFAULT_STORE_SETTINGS.acceptedPaymentMethods,
    clearCancelledOrderValues: Boolean(raw.clearCancelledOrderValues ?? false),
    autoAssignCourier: raw.autoAssignCourier !== undefined ? Boolean(raw.autoAssignCourier) : true,
    autoOpenCourierWhatsApp: Boolean(raw.autoOpenCourierWhatsApp ?? false),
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
    heroCarouselProductIds: Array.from(
      new Set(
        (settings.heroCarouselProductIds || [])
          .filter((id): id is string => typeof id === 'string')
          .map((id) => id.trim().slice(0, 128))
          .filter(Boolean),
      ),
    ).slice(0, 20),
    heroTitle: settings.heroTitle.trim().slice(0, 160) || DEFAULT_STORE_SETTINGS.heroTitle,
    heroSubtitle: settings.heroSubtitle.trim().slice(0, 400),
    heroPrimaryCta: settings.heroPrimaryCta.trim().slice(0, 60) || 'Montar Meu Açaí',
    heroSecondaryCta: settings.heroSecondaryCta.trim().slice(0, 60) || 'Ver Cardápio',
    primaryColor: settings.primaryColor.trim().slice(0, 20) || '#4A0E78',
    darkColor: settings.darkColor.trim().slice(0, 20) || '#2E0B46',
    accentColor: settings.accentColor.trim().slice(0, 20) || '#E11D48',
    surfaceColor: settings.surfaceColor.trim().slice(0, 20) || '#FAF6FC',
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
    minOrderValue: Math.max(0, Number(settings.minOrderValue) || 0),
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
      if (existingSnap.exists()) createdAt = existingSnap.data().createdAt;
    }
    await setDoc(docRef, {
      name: cat.name.trim().slice(0, 80),
      slug: cat.slug.trim().slice(0, 80),
      description: cat.description.trim().slice(0, 250),
      imageUrl: cat.imageUrl.trim().slice(0, 150000),
      active: Boolean(cat.active),
      sortOrder: Number(cat.sortOrder) || 0,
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
      if (existingSnap.exists()) {
        createdAt = existingSnap.data().createdAt;
      }
    }
    await setDoc(docRef, {
      categoryId: prod.categoryId.slice(0, 128),
      name: prod.name.trim().slice(0, 120),
      description: prod.description.trim().slice(0, 400),
      imageUrl: prod.imageUrl.trim().slice(0, 150000),
      basePrice: Math.max(0, Number(prod.basePrice) || 0),
      promoPrice:
        prod.promoPrice !== null && prod.promoPrice !== undefined
          ? Math.max(0, Number(prod.promoPrice))
          : null,
      promoTag: prod.promoTag ? prod.promoTag.trim().slice(0, 40) : null,
      isBestSeller: Boolean(prod.isBestSeller),
      isFeaturedCombo: Boolean(prod.isFeaturedCombo),
      isSuggestion: Boolean(prod.isSuggestion),
      active: Boolean(prod.active),
      allowCustomization: Boolean(prod.allowCustomization),
      freeToppingsLimit: Math.max(0, Math.min(20, Number(prod.freeToppingsLimit) || 0)),
      sizes: prod.sizes.slice(0, 10).map((s) => ({
        id: s.id.slice(0, 40),
        label: s.label.trim().slice(0, 40),
        priceDelta: Math.max(0, Number(s.priceDelta) || 0),
      })),
      trackStock: Boolean(prod.trackStock),
      stockQuantity: Math.max(0, Math.min(100000, Math.floor(Number(prod.stockQuantity) || 0))),
      sortOrder: Number(prod.sortOrder) || 0,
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
      if (existingSnap.exists()) {
        createdAt = existingSnap.data().createdAt;
      }
    }
    await setDoc(docRef, {
      name: topping.name.trim().slice(0, 80),
      group: topping.group,
      extraPrice: Math.max(0, Number(topping.extraPrice) || 0),
      active: Boolean(topping.active),
      sortOrder: Number(topping.sortOrder) || 0,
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
      if (existingSnap.exists()) {
        createdAt = existingSnap.data().createdAt;
      }
    }
    await setDoc(docRef, {
      title: promo.title.trim().slice(0, 120),
      description: promo.description.trim().slice(0, 300),
      discountType: promo.discountType,
      discountValue: Math.max(0, Number(promo.discountValue) || 0),
      productId: promo.productId ? promo.productId.slice(0, 128) : null,
      couponCode: promo.couponCode ? promo.couponCode.trim().toUpperCase().slice(0, 40) : null,
      expiresAt: promo.expiresAt ? promo.expiresAt.slice(0, 30) : null,
      active: Boolean(promo.active),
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
      if (existingSnap.exists()) {
        createdAt = existingSnap.data().createdAt;
      }
    }
    await setDoc(docRef, {
      neighborhood: zone.neighborhood.trim().slice(0, 120),
      city: (zone.city || '').trim().slice(0, 100),
      fee: Math.max(0, Number(zone.fee) || 0),
      estimatedTime: zone.estimatedTime.trim().slice(0, 60),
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

export async function createOrder(
  order: Omit<OrderRecord, 'id' | 'createdAt' | 'updatedAt'>,
): Promise<string> {
  const orderId = `ord_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const path = `orders/${orderId}`;

  const qtyByProduct = new Map<string, { name: string; qty: number }>();
  for (const item of order.items) {
    if (!item.productId) continue;
    const prev = qtyByProduct.get(item.productId);
    qtyByProduct.set(item.productId, {
      name: item.productName,
      qty: (prev?.qty ?? 0) + Math.max(1, Math.floor(Number(item.quantity) || 1)),
    });
  }

  try {
    await runTransaction(db, async (tx) => {
      const stockUpdates: Array<{
        ref: ReturnType<typeof doc>;
        nextStock: number;
      }> = [];

      for (const [productId, info] of qtyByProduct.entries()) {
        const prodRef = doc(db, 'products', productId);
        const prodSnap = await tx.get(prodRef);
        if (prodSnap.exists()) {
          const data = prodSnap.data() as Partial<Product>;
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
        items: order.items.slice(0, 30),
        subtotal: Math.max(0, Number(order.subtotal) || 0),
        deliveryFee: Math.max(0, Number(order.deliveryFee) || 0),
        discount: Math.max(0, Number(order.discount) || 0),
        total: Math.max(0, Number(order.total) || 0),
        promoCode: order.promoCode.trim().slice(0, 40),
        status: 'pending',
        cancelReason: '',
        courierId: (order.courierId || '').trim().slice(0, 128),
        courierName: (order.courierName || '').trim().slice(0, 120),
        courierPhone: (order.courierPhone || '').trim().slice(0, 30),
        courierEmail: (order.courierEmail || '').trim().toLowerCase().slice(0, 160),
        courierNotifiedAt: (order.courierNotifiedAt || '').trim().slice(0, 40),
        courierLat: typeof order.courierLat === 'number' ? order.courierLat : null,
        courierLng: typeof order.courierLng === 'number' ? order.courierLng : null,
        courierLocationUpdatedAt: (order.courierLocationUpdatedAt || '').trim().slice(0, 40),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    return orderId;
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('INSUFFICIENT_STOCK:')) {
      throw new Error(error.message.replace('INSUFFICIENT_STOCK:', ''));
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

function mapOrderRecord(id: string, raw: Partial<Omit<OrderRecord, 'id'>>): OrderRecord {
  return {
    id,
    ...(raw as Omit<OrderRecord, 'id'>),
    courierId: typeof raw.courierId === 'string' ? raw.courierId : '',
    courierName: typeof raw.courierName === 'string' ? raw.courierName : '',
    courierPhone: typeof raw.courierPhone === 'string' ? raw.courierPhone : '',
    courierEmail: typeof raw.courierEmail === 'string' ? raw.courierEmail : '',
    courierNotifiedAt: typeof raw.courierNotifiedAt === 'string' ? raw.courierNotifiedAt : '',
    courierLat: typeof raw.courierLat === 'number' ? raw.courierLat : null,
    courierLng: typeof raw.courierLng === 'number' ? raw.courierLng : null,
    courierLocationUpdatedAt:
      typeof raw.courierLocationUpdatedAt === 'string' ? raw.courierLocationUpdatedAt : '',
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
  const q = query(collection(db, 'orders'), where('customerUid', '==', uid), limit(30));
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

export async function updateOrderStatus(
  orderId: string,
  status: OrderStatus,
  cancelReason = '',
  clearValuesOnCancel = false,
): Promise<void> {
  const path = `orders/${orderId}`;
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

      for (const upd of restockUpdates) {
        tx.update(upd.ref, {
          stockQuantity: upd.nextStock,
          updatedAt: serverTimestamp(),
        });
      }

      const clearTracking = status === 'completed' || status === 'cancelled';
      const updatePayload: Record<string, unknown> = {
        status,
        cancelReason: cancelReason.trim().slice(0, 200),
        courierId: (existingOrder.courierId ?? '').slice(0, 128),
        courierName: (existingOrder.courierName ?? '').slice(0, 120),
        courierPhone: (existingOrder.courierPhone ?? '').slice(0, 30),
        courierEmail: (existingOrder.courierEmail ?? '').trim().toLowerCase().slice(0, 160),
        courierNotifiedAt: (existingOrder.courierNotifiedAt ?? '').slice(0, 40),
        courierLat:
          !clearTracking && typeof existingOrder.courierLat === 'number'
            ? existingOrder.courierLat
            : null,
        courierLng:
          !clearTracking && typeof existingOrder.courierLng === 'number'
            ? existingOrder.courierLng
            : null,
        courierLocationUpdatedAt: clearTracking
          ? ''
          : (existingOrder.courierLocationUpdatedAt ?? '').slice(0, 40),
        updatedAt: serverTimestamp(),
      };

      if (status === 'cancelled' && clearValuesOnCancel) {
        updatePayload.subtotal = 0;
        updatePayload.deliveryFee = 0;
        updatePayload.discount = 0;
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

      const existing = orderSnap.data() as Partial<OrderRecord>;

      tx.update(orderRef, {
        courierId: courier ? courier.id.slice(0, 128) : '',
        courierName: courier ? courier.name.trim().slice(0, 120) : '',
        courierPhone: courier ? courier.whatsappNumber.trim().slice(0, 30) : '',
        courierEmail: courier ? courier.email.trim().toLowerCase().slice(0, 160) : '',
        courierNotifiedAt: courier && markNotified ? new Date().toISOString().slice(0, 40) : '',
        courierLat: typeof existing.courierLat === 'number' ? existing.courierLat : null,
        courierLng: typeof existing.courierLng === 'number' ? existing.courierLng : null,
        courierLocationUpdatedAt: (existing.courierLocationUpdatedAt ?? '').slice(0, 40),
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
        courierLat: typeof existing.courierLat === 'number' ? existing.courierLat : null,
        courierLng: typeof existing.courierLng === 'number' ? existing.courierLng : null,
        courierLocationUpdatedAt: (existing.courierLocationUpdatedAt ?? '').slice(0, 40),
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

export async function advanceOrderStatusByCourier(
  orderId: string,
  nextStatus: 'delivering' | 'completed',
  initialCoords?: { lat: number; lng: number } | null,
): Promise<void> {
  const path = `orders/${orderId}`;
  try {
    const payload: Record<string, unknown> = {
      status: nextStatus,
      updatedAt: serverTimestamp(),
    };
    if (nextStatus === 'completed') {
      payload.courierLat = null;
      payload.courierLng = null;
      payload.courierLocationUpdatedAt = '';
    } else if (initialCoords) {
      payload.courierLat = Number(initialCoords.lat.toFixed(6));
      payload.courierLng = Number(initialCoords.lng.toFixed(6));
      payload.courierLocationUpdatedAt = new Date().toISOString().slice(0, 40);
    } else {
      payload.courierLat = null;
      payload.courierLng = null;
      payload.courierLocationUpdatedAt = '';
    }
    await updateDoc(doc(db, 'orders', orderId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateCourierOrderLocation(
  orderId: string,
  lat: number,
  lng: number,
): Promise<void> {
  const path = `orders/${orderId}`;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return;
  }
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
