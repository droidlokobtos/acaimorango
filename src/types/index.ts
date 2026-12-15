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
  discount: number;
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
