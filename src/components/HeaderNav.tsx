import React from 'react';
import { Home, LayoutGrid, Percent, ShoppingBag, User } from 'lucide-react';
import type { AppTab, StoreSettings } from '../types/index.ts';
import { formatCurrency, sanitizeHexColor } from '../utils/format.ts';
import { BrandLogo } from './BrandLogo.tsx';

interface HeaderNavProps {
  settings: StoreSettings;
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  cartCount: number;
  cartSubtotal: number;
  onOpenCart: () => void;
}

export const HeaderNav: React.FC<HeaderNavProps> = ({
  settings,
  activeTab,
  onSelectTab,
  cartCount,
  cartSubtotal,
  onOpenCart,
}) => {
  const primaryColor = sanitizeHexColor(settings.primaryColor, '#4A0E78');
  const accentColor = sanitizeHexColor(settings.accentColor, '#E11D48');
  const darkColor = sanitizeHexColor(settings.darkColor, '#2E0B46');

  return (
    <>
      {/* Desktop Top Bar — 3-Zone Contract */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[#EFE6F2]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Title */}
          <button
            type="button"
            onClick={() => onSelectTab('home')}
            className="text-left focus-visible:outline-2 focus-visible:outline-[#4A0E78] rounded-lg"
          >
            <BrandLogo
              storeName={settings.storeName}
              logoUrl={settings.logoUrl}
              primaryColor={primaryColor}
              accentColor={accentColor}
              darkColor={darkColor}
            />
          </button>

          {/* Zone 2: Clean Single-Line Nav Links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#4A3856]">
            {(
              [
                { id: 'home', label: 'Início' },
                { id: 'menu', label: 'Cardápio' },
                { id: 'promotions', label: 'Promoções' },
                { id: 'account', label: 'Minha conta' },
                { id: 'admin', label: 'Gestor & Admin' },
              ] as const
            ).map((navItem) => {
              const isActive = activeTab === navItem.id;
              return (
                <button
                  key={navItem.id}
                  type="button"
                  onClick={() => onSelectTab(navItem.id)}
                  style={{
                    borderBottomColor: isActive ? accentColor : 'transparent',
                    color: isActive ? darkColor : undefined,
                  }}
                  className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                    isActive ? 'font-semibold' : 'hover:text-[#2E0B46]'
                  }`}
                >
                  {navItem.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Primary Action (Cart) */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={onOpenCart}
              aria-label="Abrir carrinho"
              style={{ backgroundColor: primaryColor }}
              className="flex items-center gap-2.5 px-4 py-2 min-h-[42px] rounded-xl text-white text-sm font-semibold hover:opacity-95 active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
            >
              <ShoppingBag className="w-4 h-4 shrink-0" />
              <span>Carrinho</span>
              <span className="tabular-nums text-xs bg-white/20 px-2 py-0.5 rounded-md">
                {cartCount} · {formatCurrency(cartSubtotal)}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Floating Cart Bar */}
      {cartCount > 0 && activeTab !== 'cart' && activeTab !== 'admin' && activeTab !== 'courier' && (
        <div className="md:hidden fixed bottom-[64px] left-3 right-3 z-30">
          <button
            type="button"
            onClick={onOpenCart}
            style={{ backgroundColor: accentColor }}
            className="w-full h-11 px-4 rounded-xl text-white shadow-lg flex items-center justify-between text-sm font-semibold active:scale-[0.99] transition-transform"
          >
            <span className="flex items-center gap-2 whitespace-nowrap">
              <ShoppingBag className="w-4 h-4" />
              <span>Ver carrinho ({cartCount})</span>
            </span>
            <span className="tabular-nums font-bold">{formatCurrency(cartSubtotal)}</span>
          </button>
        </div>
      )}

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Navegação principal mobile"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#EFE6F2] pb-safe"
      >
        <div className="grid grid-cols-5 h-16 items-center">
          <button
            type="button"
            onClick={() => onSelectTab('home')}
            style={{ color: activeTab === 'home' ? darkColor : '#6E5B7B' }}
            className={`flex flex-col items-center justify-center min-h-[44px] text-[11px] transition-colors ${
              activeTab === 'home' ? 'font-semibold' : 'font-medium'
            }`}
          >
            <Home
              className="w-5 h-5 mb-0.5"
              style={{ color: activeTab === 'home' ? accentColor : undefined }}
            />
            <span>Início</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('menu')}
            style={{ color: activeTab === 'menu' ? darkColor : '#6E5B7B' }}
            className={`flex flex-col items-center justify-center min-h-[44px] text-[11px] transition-colors ${
              activeTab === 'menu' ? 'font-semibold' : 'font-medium'
            }`}
          >
            <LayoutGrid
              className="w-5 h-5 mb-0.5"
              style={{ color: activeTab === 'menu' ? accentColor : undefined }}
            />
            <span>Cardápio</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('promotions')}
            style={{ color: activeTab === 'promotions' ? darkColor : '#6E5B7B' }}
            className={`flex flex-col items-center justify-center min-h-[44px] text-[11px] transition-colors ${
              activeTab === 'promotions' ? 'font-semibold' : 'font-medium'
            }`}
          >
            <Percent
              className="w-5 h-5 mb-0.5"
              style={{ color: activeTab === 'promotions' ? accentColor : undefined }}
            />
            <span>Promoções</span>
          </button>

          <button
            type="button"
            onClick={onOpenCart}
            style={{ color: activeTab === 'cart' ? darkColor : '#6E5B7B' }}
            className="relative flex flex-col items-center justify-center min-h-[44px] text-[11px] font-medium transition-colors"
          >
            <div className="relative">
              <ShoppingBag
                className="w-5 h-5 mb-0.5"
                style={{ color: activeTab === 'cart' ? accentColor : undefined }}
              />
              {cartCount > 0 && (
                <span
                  style={{ backgroundColor: accentColor }}
                  className="absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 rounded-full text-white text-[10px] font-bold flex items-center justify-center tabular-nums"
                >
                  {cartCount}
                </span>
              )}
            </div>
            <span>Carrinho</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('account')}
            style={{
              color:
                activeTab === 'account' || activeTab === 'admin' || activeTab === 'courier'
                  ? darkColor
                  : '#6E5B7B',
            }}
            className={`flex flex-col items-center justify-center min-h-[44px] text-[11px] transition-colors ${
              activeTab === 'account' || activeTab === 'admin' || activeTab === 'courier'
                ? 'font-semibold'
                : 'font-medium'
            }`}
          >
            <User
              className="w-5 h-5 mb-0.5"
              style={{
                color:
                  activeTab === 'account' || activeTab === 'admin' || activeTab === 'courier'
                    ? accentColor
                    : undefined,
              }}
            />
            <span>Minha conta</span>
          </button>
        </div>
      </nav>
    </>
  );
};
