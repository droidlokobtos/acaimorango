export interface ProductSize {
  id: string;
  label: string;
  priceDelta: number;
}

export type PaymentMethod = 'pix' | 'cash' | 'debit' | 'credit';

export interface StoreSettings {
  storeName: string;
  storeTagline: string;
  logoUrl: string;
  heroBannerUrl: string;
  heroCarouselProductIds: string[];
  heroTitle: string;
  heroSubtitle: string;
  heroPrimaryCta: string;
  heroSecondaryCta: string;
  primaryColor: string;
  darkColor: string;
  accentColor: string;
  surfaceColor: string;
  sectionCategoriesTitle: string;
  sectionBestSellersTitle: string;
  sectionCombosTitle: string;
  sectionSuggestionsTitle: string;
  sectionAboutTitle: string;
  footerText: string;
  whatsappNumber: string;
  address: string;
  city: string;
  state: 'RS';
  allowedCitiesRS: string[];
  openingHours: string;
  minOrderValue: number;
  estimatedDeliveryTime: string;
  welcomeMessage: string;
  instagramUrl: string;
  facebookUrl: string;
  acceptedPaymentMethods: PaymentMethod[];
  allowDelivery: boolean;
  allowPickup: boolean;
  isOpen: boolean;
  clearCancelledOrderValues: boolean;
  autoAssignCourier: boolean;
  autoOpenCourierWhatsApp: boolean;
  firstPurchaseDiscountEnabled?: boolean;
  firstPurchaseDiscountType?: 'percentage' | 'fixed';
  firstPurchaseDiscountValue?: number;
  firstPurchaseAllowStackWithCoupon?: boolean;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  description: string;
  imageUrl: string;
  active: boolean;
  sortOrder: number;
}

export interface Product {
  id: string;
  categoryId: string;
  name: string;
  description: string;
  imageUrl: string;
  basePrice: number;
  promoPrice: number | null;
  promoTag: string | null;
  isBestSeller: boolean;
  isFeaturedCombo: boolean;
  isSuggestion: boolean;
  active: boolean;
  allowCustomization: boolean;
  freeToppingsLimit: number;
  sizes: ProductSize[];
  trackStock: boolean;
  stockQuantity: number;
  sortOrder: number;
}

export type ToppingGroup = 'free_base' | 'fruit' | 'premium';

export interface Topping {
  id: string;
  name: string;
  group: ToppingGroup;
  extraPrice: number;
  active: boolean;
  sortOrder: number;
}

export type DiscountType = 'percentage' | 'fixed' | 'promo_price' | 'combo';

export interface Promotion {
  id: string;
  title: string;
  description: string;
  discountType: DiscountType;
  discountValue: number;
  productId: string | null;
  couponCode: string | null;
  expiresAt: string | null;
  active: boolean;
  isFirstPurchaseOnly?: boolean;
}

export interface DeliveryZone {
  id: string;
  neighborhood: string;
  city: string;
  fee: number;
  estimatedTime: string;
  available: boolean;
}

export interface CartItem {
  cartItemId: string;
  product: Product;
  selectedSize: ProductSize;
  selectedFreeToppings: Topping[];
  selectedPremiumToppings: Topping[];
  extraToppingsCost: number;
  unitPrice: number;
  quantity: number;
  notes: string;
}

export type DeliveryType = 'delivery' | 'pickup';
export type OrderStatus = 'pending' | 'preparing' | 'delivering' | 'completed' | 'cancelled';
export type CustomerPurchaseType = 'first_purchase' | 'recurrent';

export interface OrderItemPayload {
  productId: string;
  productName: string;
  sizeLabel: string;
  toppings: string[];
  premiumToppings: string[];
  notes: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface OrderRecord {
  id: string;
  orderCode: string;
  customerUid: string | null;
  customerName: string;
  customerPhone: string;
  normalizedPhone?: string;
  customerType?: CustomerPurchaseType;
  deliveryType: DeliveryType;
  cep: string;
  street: string;
  number: string;
  neighborhood: string;
  city: string;
  state: 'RS';
  complement: string;
  reference: string;
  paymentMethod: PaymentMethod;
  needsChange: boolean;
  changeFor: number;
  items: OrderItemPayload[];
  subtotal: number;
  deliveryFee: number;
  otherFees?: number;
  discount: number;
  firstPurchaseDiscount?: number;
  couponDiscount?: number;
  discountTypeLabel?: string;
  appliedPromoId?: string | null;
  total: number;
  promoCode: string;
  status: OrderStatus;
  cancelReason: string;
  courierId?: string;
  courierName?: string;
  courierPhone?: string;
  courierEmail?: string;
  courierNotifiedAt?: string;
  courierLat?: number | null;
  courierLng?: number | null;
  courierLocationUpdatedAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FirstPurchaseClaim {
  id: string;
  claimType: 'phone' | 'uid';
  phoneKey: string;
  customerUid: string | null;
  orderId: string;
  orderCode: string;
  discountAppliedCents: number;
  status: 'active' | 'released';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserProfile {
  uid: string;
  name: string;
  phone: string;
  cep: string;
  street: string;
  number: string;
  neighborhood: string;
  city: string;
  state: 'RS';
  complement: string;
  reference: string;
}

export interface ManagerUser {
  id: string;
  email: string;
  name: string;
  roleLabel: string;
  active: boolean;
  addedByEmail: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AdminRole = 'owner' | 'admin' | 'manager' | null;

export interface AdminAccessInfo {
  isAdmin: boolean;
  role: AdminRole;
  managerName?: string | null;
}

export type CourierVehicle = 'Moto' | 'Bicicleta' | 'Carro' | 'Outro';

export interface Courier {
  id: string;
  name: string;
  whatsappNumber: string;
  email: string;
  vehicle: CourierVehicle;
  plate: string;
  city: string;
  assignedNeighborhoods: string[];
  active: boolean;
  available: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AppTab = 'home' | 'menu' | 'promotions' | 'cart' | 'account' | 'admin' | 'courier';

export type LedgerStatus = 'active' | 'voided';
export type AcaiBenefitStatus = 'available' | 'delivered' | 'not_withdrawn';
export type CourierPaymentMethod = 'pix' | 'cash' | 'bank_transfer' | 'other';
export type CourierPaymentStatus = 'confirmed' | 'reversed';
export type CourierBalanceStatus = 'paid' | 'partial' | 'pending' | 'none';
export type FinanceReportPreset =
  | 'today'
  | 'yesterday'
  | 'last7'
  | 'thisMonth'
  | 'lastMonth'
  | 'custom';

export interface CourierDeliveryLedger {
  id: string; // == orderId (prevents duplicate entry per order)
  orderId: string;
  orderCode: string;
  courierId: string;
  courierName: string;
  courierEmail: string;
  dateKey: string; // YYYY-MM-DD (Brasilia)
  amountCents: number; // 700 = R$ 7,00
  status: LedgerStatus;
  customerName: string;
  neighborhood: string;
  city: string;
  deliveredAt: string;
  createdByEmail: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CourierDailyStipend {
  id: string; // == `${courierId}__${dateKey}` (prevents duplicate daily stipend)
  courierId: string;
  courierName: string;
  courierEmail: string;
  dateKey: string; // YYYY-MM-DD (Brasilia)
  amountCents: number; // 3000 = R$ 30,00
  status: LedgerStatus;
  triggerOrderId: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CourierAcaiBenefit {
  id: string; // == `${courierId}__${dateKey}` (prevents duplicate daily benefit)
  courierId: string;
  courierName: string;
  courierEmail: string;
  dateKey: string; // YYYY-MM-DD (Brasilia)
  volumeMl: number; // 30 ml
  estimatedCostCents: number; // store product cost tracked separately
  status: AcaiBenefitStatus;
  triggerOrderId: string;
  releasedAt: string;
  releasedByEmail: string;
  releasedByName: string;
  notes: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CourierPayment {
  id: string;
  courierId: string;
  courierName: string;
  courierEmail: string;
  amountCents: number;
  paymentDate: string; // YYYY-MM-DD (Brasilia)
  paymentMethod: CourierPaymentMethod;
  notes: string;
  closingId: string;
  idempotencyKey: string;
  recordedByUid: string;
  recordedByEmail: string;
  recordedByName: string;
  status: CourierPaymentStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CourierDailyClosingSummary {
  courierId: string;
  courierName: string;
  courierEmail: string;
  deliveriesCount: number;
  deliveryPayCents: number;
  stipendCents: number;
  totalDueCents: number;
  paidCents: number;
  pendingCents: number;
  acaiBenefitStatus: AcaiBenefitStatus | 'none';
  paymentStatus: CourierBalanceStatus;
}

export interface CourierDailyClosing {
  id: string; // == dateKey YYYY-MM-DD
  dateKey: string;
  closedAt: string;
  closedByUid: string;
  closedByEmail: string;
  closedByName: string;
  totalDeliveries: number;
  totalDeliveryPayCents: number;
  totalStipendCents: number;
  totalDueCents: number;
  totalPaidCents: number;
  totalPendingCents: number;
  totalAcaiBenefits: number;
  courierSummaries: CourierDailyClosingSummary[];
  notes: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type FinanceAuditAction =
  | 'delivery_recorded'
  | 'stipend_granted'
  | 'acai_granted'
  | 'acai_status_changed'
  | 'payment_recorded'
  | 'daily_closing'
  | 'admin_adjustment';

export interface CourierFinanceAudit {
  id: string;
  entityType: 'delivery_ledger' | 'stipend' | 'acai_benefit' | 'payment' | 'daily_closing';
  entityId: string;
  action: FinanceAuditAction;
  courierId: string;
  courierName: string;
  courierEmail: string;
  dateKey: string;
  amountCents: number;
  description: string;
  actorUid: string;
  actorEmail: string;
  actorName: string;
  createdAt?: unknown;
}

export interface CourierFinanceRow {
  courierId: string;
  courierName: string;
  courierEmail: string;
  deliveriesCount: number;
  deliveryPayCents: number;
  stipendDaysCount: number;
  stipendCents: number;
  acaiCount: number;
  acaiAvailableCount: number;
  acaiDeliveredCount: number;
  acaiNotWithdrawnCount: number;
  acaiStoreCostCents: number;
  periodDueCents: number;
  periodPaidCents: number;
  lifetimeDueCents: number;
  lifetimePaidCents: number;
  lifetimePendingCents: number;
  paymentStatus: CourierBalanceStatus;
}

export interface StoreFinanceOverview {
  totalDeliveries: number;
  totalDeliveryPayCents: number;
  totalStipendCents: number;
  totalAcaiBenefits: number;
  totalAcaiAvailable: number;
  totalAcaiDelivered: number;
  totalAcaiNotWithdrawn: number;
  totalAcaiStoreCostCents: number;
  totalGeneralExpensesCents: number;
  totalPaidPeriodCents: number;
  totalLifetimeDueCents: number;
  totalLifetimePaidCents: number;
  totalLifetimePendingCents: number;
  rows: CourierFinanceRow[];
}

