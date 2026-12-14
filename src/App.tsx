import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { AccountView } from './components/AccountView.tsx';
import { AdminPanel } from './components/AdminPanel.tsx';
import { CartDrawer } from './components/CartDrawer.tsx';
import { CourierView } from './components/CourierView.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { HeaderNav } from './components/HeaderNav.tsx';
import { ProductModal } from './components/ProductModal.tsx';
import { PromotionsView } from './components/PromotionsView.tsx';
import { StorefrontView } from './components/StorefrontView.tsx';
import {
  DEFAULT_CATEGORIES,
  DEFAULT_DELIVERY_ZONES,
  DEFAULT_PRODUCTS,
  DEFAULT_PROMOTIONS,
  DEFAULT_STORE_SETTINGS,
  DEFAULT_TOPPINGS,
} from './data/defaultCatalog.ts';
import { auth } from './lib/firebase.ts';
import {
  fetchAdminAccessInfo,
  fetchStorefrontData,
  fetchUserProfile,
  type CatalogSnapshotData,
} from './services/firestoreService.ts';
import type { AdminRole, AppTab, CartItem, Product, UserProfile } from './types/index.ts';

const CART_STORAGE_KEY = 'acai_da_morango_cart_v1';

const INITIAL_CATALOG: CatalogSnapshotData = {
  settings: DEFAULT_STORE_SETTINGS,
  categories: DEFAULT_CATEGORIES,
  products: DEFAULT_PRODUCTS,
  toppings: DEFAULT_TOPPINGS,
  promotions: DEFAULT_PROMOTIONS,
  deliveryZones: DEFAULT_DELIVERY_ZONES,
  isSeededInFirestore: false,
};

function loadInitialCart(): CartItem[] {
  try {
    const raw = localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [catalog, setCatalog] = useState<CatalogSnapshotData>(INITIAL_CATALOG);
  const [loadingCatalog, setLoadingCatalog] = useState(true);

  const [user, setUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminRole, setAdminRole] = useState<AdminRole>(null);
  const [savedProfile, setSavedProfile] = useState<UserProfile | null>(null);

  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedNeighborhood, setSelectedNeighborhood] = useState('');

  const [cart, setCart] = useState<CartItem[]>(loadInitialCart);
  const [cartOpen, setCartOpen] = useState(false);

  const [activeProduct, setActiveProduct] = useState<Product | null>(null);
  const [editingCartItem, setEditingCartItem] = useState<CartItem | null>(null);

  const refreshCatalog = useCallback(async () => {
    try {
      const data = await fetchStorefrontData();
      setCatalog(data);
    } catch {
      // Keep current catalog if offline
    } finally {
      setLoadingCatalog(false);
    }
  }, []);

  useEffect(() => {
    void refreshCatalog();
  }, [refreshCatalog]);

  useEffect(() => {
    document.title = `${catalog.settings.storeName} — Web App Delivery (RS)`;
  }, [catalog.settings.storeName]);

  const refreshAdminAccess = useCallback(async () => {
    const current = auth.currentUser;
    if (!current) {
      setIsAdmin(false);
      setAdminRole(null);
      return;
    }
    try {
      await current.reload();
      await current.getIdToken(true);
    } catch {
      // Continue with current user state
    }
    const freshUser = auth.currentUser;
    if (!freshUser) {
      setIsAdmin(false);
      setAdminRole(null);
      return;
    }
    setUser(freshUser);
    const accessInfo = await fetchAdminAccessInfo(
      freshUser.uid,
      freshUser.email,
      freshUser.emailVerified,
    );
    setIsAdmin(accessInfo.isAdmin);
    setAdminRole(accessInfo.role);
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (firebaseUser) {
        const [accessInfo, profile] = await Promise.all([
          fetchAdminAccessInfo(
            firebaseUser.uid,
            firebaseUser.email,
            firebaseUser.emailVerified,
          ),
          fetchUserProfile(firebaseUser.uid).catch(() => null),
        ]);
        setIsAdmin(accessInfo.isAdmin);
        setAdminRole(accessInfo.role);
        setSavedProfile(profile);
        if (profile?.neighborhood && !selectedNeighborhood) {
          setSelectedNeighborhood(profile.neighborhood);
        }
      } else {
        setIsAdmin(false);
        setAdminRole(null);
        setSavedProfile(null);
      }
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // Storage quota ignored
    }
  }, [cart]);

  const cartCount = cart.reduce((acc, item) => acc + item.quantity, 0);
  const cartSubtotal = Number(
    cart.reduce((acc, item) => acc + item.unitPrice * item.quantity, 0).toFixed(2),
  );

  const handleSaveToCart = (newItem: CartItem, isEdit: boolean) => {
    if (isEdit) {
      setCart((prev) =>
        prev.map((item) => (item.cartItemId === newItem.cartItemId ? newItem : item)),
      );
    } else {
      setCart((prev) => [...prev, newItem]);
    }
    setActiveProduct(null);
    setEditingCartItem(null);
  };

  const handleUpdateCartQuantity = (cartItemId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) =>
          item.cartItemId === cartItemId
            ? { ...item, quantity: item.quantity + delta }
            : item,
        )
        .filter((item) => item.quantity > 0),
    );
  };

  const handleRemoveCartItem = (cartItemId: string) => {
    setCart((prev) => prev.filter((item) => item.cartItemId !== cartItemId));
  };

  const handleEditCartItem = (item: CartItem) => {
    setCartOpen(false);
    setEditingCartItem(item);
    setActiveProduct(item.product);
  };

  return (
    <ErrorBoundary>
      <div className="min-h-screen flex flex-col bg-white text-[#1E1028]">
        <HeaderNav
          settings={catalog.settings}
          activeTab={activeTab}
          onSelectTab={(tab) => {
            if (tab === 'cart') {
              setCartOpen(true);
            } else {
              setActiveTab(tab);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }
          }}
          cartCount={cartCount}
          cartSubtotal={cartSubtotal}
          onOpenCart={() => setCartOpen(true)}
        />

        <main className="flex-1">
          {loadingCatalog && catalog.products.length === 0 ? (
            <div className="max-w-7xl mx-auto px-4 py-16 text-center text-sm text-[#6E5B7B]">
              Carregando cardápio...
            </div>
          ) : activeTab === 'admin' ? (
            <AdminPanel
              user={user}
              isAdmin={isAdmin}
              adminRole={adminRole}
              catalog={catalog}
              onRefreshCatalog={refreshCatalog}
              onRefreshAccess={refreshAdminAccess}
              onBackToStore={() => setActiveTab('home')}
              onOpenCourierArea={() => setActiveTab('courier')}
            />
          ) : activeTab === 'courier' ? (
            <CourierView
              user={user}
              isAdmin={isAdmin}
              adminRole={adminRole}
              settings={catalog.settings}
              onRefreshAccess={refreshAdminAccess}
              onBackToStore={() => setActiveTab('home')}
              onOpenAdmin={() => setActiveTab('admin')}
            />
          ) : activeTab === 'account' ? (
            <AccountView
              user={user}
              isAdmin={isAdmin}
              adminRole={adminRole}
              settings={catalog.settings}
              savedProfile={savedProfile}
              deliveryZones={catalog.deliveryZones}
              onProfileSaved={(p) => setSavedProfile(p)}
              onOpenAdmin={() => setActiveTab('admin')}
              onOpenCourierArea={() => setActiveTab('courier')}
            />
          ) : activeTab === 'promotions' ? (
            <PromotionsView
              promotions={catalog.promotions}
              products={catalog.products}
              categories={catalog.categories}
              settings={catalog.settings}
              onSelectProduct={(p) => {
                setEditingCartItem(null);
                setActiveProduct(p);
              }}
            />
          ) : (
            <StorefrontView
              mode={activeTab === 'menu' ? 'menu' : 'home'}
              settings={catalog.settings}
              categories={catalog.categories}
              products={catalog.products}
              deliveryZones={catalog.deliveryZones}
              selectedCategoryId={selectedCategoryId}
              onSelectCategory={(catId) => {
                setSelectedCategoryId(catId);
                if (catId !== 'all' && activeTab === 'home') {
                  setActiveTab('menu');
                }
              }}
              searchQuery={searchQuery}
              onSearchChange={(q) => setSearchQuery(q)}
              selectedNeighborhood={selectedNeighborhood}
              onChangeNeighborhood={(n) => setSelectedNeighborhood(n)}
              onSelectProduct={(p) => {
                setEditingCartItem(null);
                setActiveProduct(p);
              }}
              onOpenAdmin={() => setActiveTab('admin')}
              onSwitchToMenu={() => setActiveTab('menu')}
            />
          )}
        </main>

        <footer className="hidden md:block border-t border-[#EFE6F2] bg-white">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 flex items-center justify-between text-xs text-[#7A6589]">
            <p>
              © {new Date().getFullYear()} {catalog.settings.storeName} ·{' '}
              {catalog.settings.footerText}
            </p>
            <div className="flex items-center gap-5">
              <button
                type="button"
                onClick={() => setActiveTab('courier')}
                className="font-semibold hover:text-[#4A0E78]"
              >
                Área do Entregador
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('admin')}
                className="font-semibold hover:text-[#4A0E78]"
              >
                Gestor de Pedidos & Admin
              </button>
            </div>
          </div>
        </footer>

        <ProductModal
          product={activeProduct}
          editingCartItem={editingCartItem}
          toppings={catalog.toppings}
          settings={catalog.settings}
          onClose={() => {
            setActiveProduct(null);
            setEditingCartItem(null);
          }}
          onSaveToCart={handleSaveToCart}
        />

        <CartDrawer
          isOpen={cartOpen}
          onClose={() => setCartOpen(false)}
          items={cart}
          products={catalog.products}
          settings={catalog.settings}
          deliveryZones={catalog.deliveryZones}
          promotions={catalog.promotions}
          selectedNeighborhood={selectedNeighborhood}
          onChangeNeighborhood={setSelectedNeighborhood}
          onUpdateQuantity={handleUpdateCartQuantity}
          onRemoveItem={handleRemoveCartItem}
          onEditItem={handleEditCartItem}
          onClearCart={() => setCart([])}
          onOrderCreated={refreshCatalog}
          currentUserUid={user?.uid ?? null}
          savedProfile={savedProfile}
          onGoToAdminSettings={() => setActiveTab('admin')}
          onGoToTrackOrder={() => setActiveTab('account')}
        />
      </div>
    </ErrorBoundary>
  );
}
