import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  MessageCircle,
  Search,
  ShoppingBag,
  Sparkles,
  Store,
} from 'lucide-react';
import type {
  Category,
  DeliveryZone,
  Product,
  StoreSettings,
} from '../types/index.ts';
import {
  formatCurrency,
  getEffectiveBasePrice,
  normalizePhoneForWhatsApp,
  sanitizeHexColor,
  sanitizeImageUrl,
} from '../utils/format.ts';
import { BrandLogo, SafeImage } from './BrandLogo.tsx';
import { ProductCard } from './ProductCard.tsx';

interface StorefrontViewProps {
  mode: 'home' | 'menu';
  settings: StoreSettings;
  categories: Category[];
  products: Product[];
  deliveryZones: DeliveryZone[];
  selectedCategoryId: string;
  onSelectCategory: (id: string) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  selectedNeighborhood: string;
  onChangeNeighborhood: (n: string) => void;
  onSelectProduct: (product: Product) => void;
  onOpenAdmin: () => void;
  onSwitchToMenu: () => void;
}

export const StorefrontView: React.FC<StorefrontViewProps> = ({
  mode,
  settings,
  categories,
  products,
  deliveryZones,
  selectedCategoryId,
  onSelectCategory,
  searchQuery,
  onSearchChange,
  selectedNeighborhood,
  onChangeNeighborhood,
  onSelectProduct,
  onOpenAdmin,
  onSwitchToMenu,
}) => {
  const primaryColor = sanitizeHexColor(settings.primaryColor, '#4A0E78');
  const darkColor = sanitizeHexColor(settings.darkColor, '#2E0B46');
  const accentColor = sanitizeHexColor(settings.accentColor, '#E11D48');
  const surfaceColor = sanitizeHexColor(settings.surfaceColor, '#FAF6FC');

  const activeCategories = useMemo(
    () =>
      categories
        .filter((c) => c.active)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [categories],
  );

  const activeProducts = useMemo(
    () =>
      products
        .filter((p) => p.active)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [products],
  );

  const activeZones = useMemo(
    () => deliveryZones.filter((z) => z.available),
    [deliveryZones],
  );

  const selectedZone = activeZones.find(
    (z) => z.neighborhood.toLowerCase() === selectedNeighborhood.toLowerCase(),
  );

  const normalizedSearch = searchQuery.trim().toLowerCase();

  const filteredProducts = useMemo(() => {
    return activeProducts.filter((p) => {
      const matchesCategory =
        selectedCategoryId === 'all' ||
        p.categoryId === selectedCategoryId ||
        (selectedCategoryId === 'cat_promocoes' &&
          p.promoPrice !== null &&
          p.promoPrice < p.basePrice);
      const matchesSearch =
        !normalizedSearch ||
        p.name.toLowerCase().includes(normalizedSearch) ||
        p.description.toLowerCase().includes(normalizedSearch);
      return matchesCategory && matchesSearch;
    });
  }, [activeProducts, selectedCategoryId, normalizedSearch]);

  const bestSellers = useMemo(
    () => activeProducts.filter((p) => p.isBestSeller),
    [activeProducts],
  );

  const featuredCombos = useMemo(
    () => activeProducts.filter((p) => p.isFeaturedCombo),
    [activeProducts],
  );

  const specialSuggestions = useMemo(
    () => activeProducts.filter((p) => p.isSuggestion),
    [activeProducts],
  );

  const whatsappDirectPhone = normalizePhoneForWhatsApp(settings.whatsappNumber);
  const whatsappDirectUrl = whatsappDirectPhone
    ? `https://wa.me/${whatsappDirectPhone}?text=${encodeURIComponent(
        `Olá! Gostaria de fazer um pedido no ${settings.storeName} (RS).`,
      )}`
    : '';

  const isFiltering = normalizedSearch.length > 0 || selectedCategoryId !== 'all';

  const carouselProducts = useMemo(() => {
    const selectedIds = settings.heroCarouselProductIds || [];
    if (selectedIds.length === 0) return [];
    const byId = new Map(activeProducts.map((p) => [p.id, p]));
    return selectedIds
      .map((id) => byId.get(id))
      .filter((p): p is Product => Boolean(p && sanitizeImageUrl(p.imageUrl, '') !== ''));
  }, [settings.heroCarouselProductIds, activeProducts]);

  const [carouselIndex, setCarouselIndex] = useState(0);
  const [isCarouselPaused, setIsCarouselPaused] = useState(false);

  const safeCarouselIndex =
    carouselProducts.length > 0 ? carouselIndex % carouselProducts.length : 0;

  useEffect(() => {
    if (carouselProducts.length <= 1 || isCarouselPaused) return;
    const timer = window.setInterval(() => {
      setCarouselIndex((prev) => (prev + 1) % carouselProducts.length);
    }, 4500);
    return () => window.clearInterval(timer);
  }, [carouselProducts.length, isCarouselPaused]);

  const activeCarouselProduct =
    carouselProducts.length > 0 ? carouselProducts[safeCarouselIndex] : null;

  return (
    <div className="pb-28 md:pb-12">
      {/* Sub-header Utility Strip: RS Location & Search */}
      <section style={{ backgroundColor: surfaceColor }} className="border-b border-[#EFE6F2]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              style={{ color: accentColor }}
              className="w-9 h-9 rounded-xl bg-white border border-[#EFE6F2] flex items-center justify-center shrink-0"
            >
              <MapPin className="w-4 h-4" />
            </div>
            <div className="flex items-center gap-2 min-w-0 flex-1">
              {activeZones.length > 0 ? (
                <>
                  <label htmlFor="neighborhood-select" className="sr-only">
                    Bairro de entrega no Rio Grande do Sul
                  </label>
                  <select
                    id="neighborhood-select"
                    value={selectedNeighborhood}
                    onChange={(e) => onChangeNeighborhood(e.target.value)}
                    style={{ color: darkColor }}
                    className="h-9 bg-transparent text-sm font-semibold focus:outline-none truncate max-w-[260px]"
                  >
                    <option value="">
                      {settings.city
                        ? `Entrega em ${settings.city}/RS · Escolher bairro`
                        : 'Entrega no RS · Escolher bairro'}
                    </option>
                    {activeZones.map((zone) => {
                      const zoneCity = zone.city || settings.city;
                      return (
                        <option key={zone.id} value={zone.neighborhood}>
                          {zone.neighborhood}
                          {zoneCity ? ` (${zoneCity}/RS)` : ' (RS)'} · {formatCurrency(zone.fee)}
                        </option>
                      );
                    })}
                    <option value="__other__">Outro bairro no RS</option>
                  </select>
                  {selectedZone && (
                    <span className="hidden sm:inline text-xs text-[#6E5B7B] whitespace-nowrap">
                      · {selectedZone.estimatedTime}
                    </span>
                  )}
                </>
              ) : (
                <span style={{ color: darkColor }} className="text-sm font-semibold truncate">
                  {settings.city
                    ? `Atendimento em ${settings.city}/RS`
                    : 'Atendimento exclusivo no Rio Grande do Sul (RS)'}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-1 md:max-w-md justify-end">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#8D7A9B] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Buscar açaí, barca, combo..."
                className="w-full h-10 pl-10 pr-4 rounded-xl bg-white border border-[#E4D5EC] text-sm text-[#2E0B46] placeholder:text-[#8D7A9B] focus:outline-none focus:border-[#4A0E78]"
              />
            </div>

            {whatsappDirectUrl && (
              <a
                href={whatsappDirectUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Falar no WhatsApp"
                className="h-10 px-3.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                <MessageCircle className="w-4 h-4" />
                <span className="hidden sm:inline">WhatsApp</span>
              </a>
            )}
          </div>
        </div>
      </section>

      {/* Hero Banner */}
      {mode === 'home' && !isFiltering && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6">
          <div
            style={{ backgroundColor: darkColor }}
            className="relative rounded-3xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch shadow-sm"
          >
            <div className="lg:col-span-6 p-7 sm:p-10 lg:p-12 flex flex-col justify-center gap-5 text-white z-10">
              <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#FDE8EE]">
                <span>{settings.isOpen ? 'Aberto agora' : 'Pausado no momento'}</span>
                <span aria-hidden="true">·</span>
                <span>{settings.city ? `${settings.city} (RS)` : 'Rio Grande do Sul (RS)'}</span>
                {settings.estimatedDeliveryTime.trim() && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{settings.estimatedDeliveryTime}</span>
                  </>
                )}
                {settings.minOrderValue > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      Mínimo {formatCurrency(settings.minOrderValue)}
                    </span>
                  </>
                )}
              </div>

              <h1
                className="font-display font-extrabold text-3xl sm:text-4xl lg:text-5xl leading-[1.08] tracking-tight"
                style={{ textWrap: 'balance' }}
              >
                {settings.heroTitle}
              </h1>

              {(settings.heroSubtitle.trim() || settings.welcomeMessage.trim()) && (
                <p className="text-sm sm:text-base text-white/85 max-w-lg leading-relaxed">
                  {settings.heroSubtitle || settings.welcomeMessage}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    const availableProducts = activeProducts.filter(
                      (p) => !p.trackStock || p.stockQuantity > 0,
                    );
                    const customProd =
                      availableProducts.find((p) => p.categoryId === 'cat_monte') ||
                      availableProducts[0] ||
                      activeProducts[0];
                    if (customProd) onSelectProduct(customProd);
                  }}
                  style={{ backgroundColor: accentColor }}
                  className="px-6 h-12 rounded-xl text-white text-sm font-bold inline-flex items-center gap-2 hover:opacity-95 transition-opacity whitespace-nowrap"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>{settings.heroPrimaryCta}</span>
                </button>
                <button
                  type="button"
                  onClick={onSwitchToMenu}
                  className="px-5 h-12 rounded-xl bg-white/12 hover:bg-white/20 text-white text-sm font-semibold transition-colors whitespace-nowrap"
                >
                  {settings.heroSecondaryCta}
                </button>
              </div>
            </div>

            <div
              className="lg:col-span-6 relative min-h-[250px] sm:min-h-[300px] lg:min-h-[380px] overflow-hidden"
              onMouseEnter={() => setIsCarouselPaused(true)}
              onMouseLeave={() => setIsCarouselPaused(false)}
              onFocus={() => setIsCarouselPaused(true)}
              onBlur={() => setIsCarouselPaused(false)}
            >
              {activeCarouselProduct ? (
                <>
                  {carouselProducts.map((prod, idx) => {
                    const isActive = idx === safeCarouselIndex;
                    const imgSrc = sanitizeImageUrl(prod.imageUrl, '');
                    return (
                      <div
                        key={prod.id}
                        aria-hidden={!isActive}
                        className={`absolute inset-0 transition-all duration-700 ease-out ${
                          isActive
                            ? 'opacity-100 scale-100 z-0'
                            : 'opacity-0 scale-105 pointer-events-none z-0'
                        }`}
                      >
                        <SafeImage
                          src={imgSrc}
                          alt={prod.name}
                          className="w-full h-full object-cover"
                        />
                      </div>
                    );
                  })}

                  <div
                    style={{
                      backgroundImage: `linear-gradient(to right, ${darkColor}, transparent)`,
                    }}
                    className="hidden lg:block absolute inset-y-0 left-0 w-24 z-10 pointer-events-none"
                  />
                  <div className="absolute inset-x-0 bottom-0 h-36 bg-gradient-to-t from-black/80 via-black/35 to-transparent z-10 pointer-events-none" />

                  {carouselProducts.length > 1 && (
                    <>
                      <div className="absolute top-4 right-4 z-20 flex items-center gap-1.5 bg-black/40 backdrop-blur-sm px-2.5 py-1.5 rounded-full">
                        {carouselProducts.map((prod, idx) => {
                          const isCurrent = idx === safeCarouselIndex;
                          return (
                            <button
                              key={prod.id}
                              type="button"
                              onClick={() => setCarouselIndex(idx)}
                              aria-label={`Ver produto ${prod.name} (${idx + 1} de ${carouselProducts.length})`}
                              className={`h-2 rounded-full transition-all ${
                                isCurrent ? 'w-5 bg-white' : 'w-2 bg-white/50 hover:bg-white/80'
                              }`}
                            />
                          );
                        })}
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          setCarouselIndex(
                            (prev) =>
                              (prev - 1 + carouselProducts.length) % carouselProducts.length,
                          )
                        }
                        aria-label="Produto anterior"
                        className="absolute left-3 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-black/45 hover:bg-black/65 text-white backdrop-blur-sm flex items-center justify-center transition-colors"
                      >
                        <ChevronLeft className="w-5 h-5" />
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setCarouselIndex((prev) => (prev + 1) % carouselProducts.length)
                        }
                        aria-label="Próximo produto"
                        className="absolute right-3 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-black/45 hover:bg-black/65 text-white backdrop-blur-sm flex items-center justify-center transition-colors"
                      >
                        <ChevronRight className="w-5 h-5" />
                      </button>
                    </>
                  )}

                  <div className="absolute inset-x-4 bottom-4 z-20 flex items-end justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => onSelectProduct(activeCarouselProduct)}
                      className="flex-1 min-w-0 text-left bg-black/45 hover:bg-black/60 backdrop-blur-md border border-white/15 rounded-2xl px-4 py-3 text-white transition-colors flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
                          {activeCarouselProduct.promoPrice !== null &&
                            activeCarouselProduct.promoPrice < activeCarouselProduct.basePrice && (
                              <span
                                style={{ backgroundColor: accentColor }}
                                className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide text-white"
                              >
                                {activeCarouselProduct.promoTag || 'Promoção'}
                              </span>
                            )}
                          {activeCarouselProduct.trackStock &&
                            activeCarouselProduct.stockQuantity <= 0 && (
                              <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-black/60 text-[#FECDD3]">
                                Esgotado
                              </span>
                            )}
                        </div>
                        <p className="font-display font-bold text-sm sm:text-base truncate">
                          {activeCarouselProduct.name}
                        </p>
                        <div className="flex items-baseline gap-2 text-xs tabular-nums mt-0.5">
                          <span className="font-extrabold text-white">
                            {formatCurrency(getEffectiveBasePrice(activeCarouselProduct))}
                          </span>
                          {activeCarouselProduct.promoPrice !== null &&
                            activeCarouselProduct.promoPrice < activeCarouselProduct.basePrice && (
                              <span className="line-through text-white/60">
                                {formatCurrency(activeCarouselProduct.basePrice)}
                              </span>
                            )}
                        </div>
                      </div>

                      <span
                        style={{ backgroundColor: accentColor }}
                        className="shrink-0 px-3.5 py-2 rounded-xl text-xs font-bold text-white whitespace-nowrap"
                      >
                        {activeCarouselProduct.trackStock &&
                        activeCarouselProduct.stockQuantity <= 0
                          ? 'Indisponível'
                          : 'Pedir'}
                      </span>
                    </button>
                  </div>
                </>
              ) : sanitizeImageUrl(settings.heroBannerUrl, '') ? (
                <>
                  <SafeImage
                    src={sanitizeImageUrl(settings.heroBannerUrl, '')}
                    alt={settings.storeName}
                    className="w-full h-full object-cover lg:absolute lg:inset-0"
                  />
                  <div
                    style={{
                      backgroundImage: `linear-gradient(to right, ${darkColor}, transparent)`,
                    }}
                    className="hidden lg:block absolute inset-y-0 left-0 w-24"
                  />
                </>
              ) : (
                <div
                  style={{
                    backgroundImage: `linear-gradient(135deg, ${primaryColor}, ${accentColor})`,
                  }}
                  className="w-full h-full flex flex-col items-center justify-center p-8 text-center text-white/95"
                >
                  <div className="scale-150 mb-4">
                    <BrandLogo
                      storeName={settings.storeName}
                      logoUrl={settings.logoUrl}
                      primaryColor={primaryColor}
                      accentColor={accentColor}
                      darkColor={darkColor}
                      compact
                    />
                  </div>
                  <p className="font-display text-lg font-bold">{settings.storeName}</p>
                  <p className="text-xs text-white/80 mt-1">{settings.storeTagline}</p>
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Categories Strip */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8">
        <div className="flex items-center justify-between gap-4 mb-4">
          <h2 style={{ color: darkColor }} className="font-display text-xl sm:text-2xl font-bold">
            {settings.sectionCategoriesTitle || 'Categorias de Açaí'}
          </h2>
          {selectedCategoryId !== 'all' && (
            <button
              type="button"
              onClick={() => onSelectCategory('all')}
              style={{ color: accentColor }}
              className="text-xs font-bold hover:underline whitespace-nowrap"
            >
              Ver todas
            </button>
          )}
        </div>

        <div className="flex items-stretch gap-3 overflow-x-auto pb-2">
          <button
            type="button"
            onClick={() => onSelectCategory('all')}
            style={{
              backgroundColor: selectedCategoryId === 'all' ? primaryColor : '#ffffff',
              borderColor: selectedCategoryId === 'all' ? primaryColor : '#EFE6F2',
              color: selectedCategoryId === 'all' ? '#ffffff' : darkColor,
            }}
            className="shrink-0 px-4 py-3 rounded-2xl border text-left transition-all flex items-center gap-3 min-w-[130px]"
          >
            <ShoppingBag className="w-5 h-5 shrink-0" />
            <span className="text-sm font-bold whitespace-nowrap">Todos</span>
          </button>

          {activeCategories.map((cat) => {
            const isSelected = selectedCategoryId === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => onSelectCategory(cat.id)}
                style={{
                  backgroundColor: isSelected ? surfaceColor : '#ffffff',
                  borderColor: isSelected ? primaryColor : '#EFE6F2',
                }}
                className="shrink-0 p-2 pr-4 rounded-2xl border text-left transition-all flex items-center gap-3"
              >
                <SafeImage
                  src={cat.imageUrl}
                  alt={cat.name}
                  className="w-11 h-11 rounded-xl object-cover shrink-0"
                />
                <div className="min-w-0">
                  <p style={{ color: darkColor }} className="text-sm font-bold whitespace-nowrap">
                    {cat.name}
                  </p>
                  <p className="text-[11px] text-[#7A6589] whitespace-nowrap">
                    {activeProducts.filter((p) => p.categoryId === cat.id).length} opções
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Filtered / Full Menu Results */}
      {mode === 'menu' || isFiltering ? (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 space-y-6">
          <div className="flex items-baseline justify-between gap-4">
            <div>
              <h2 style={{ color: darkColor }} className="font-display text-2xl font-bold">
                {selectedCategoryId === 'all'
                  ? normalizedSearch
                    ? `Resultados para "${searchQuery}"`
                    : 'Cardápio Completo'
                  : activeCategories.find((c) => c.id === selectedCategoryId)?.name || 'Cardápio'}
              </h2>
              {selectedCategoryId !== 'all' && (
                <p className="text-sm text-[#5C4B68] mt-1">
                  {activeCategories.find((c) => c.id === selectedCategoryId)?.description}
                </p>
              )}
            </div>
            <span className="text-xs font-semibold text-[#7A6589] tabular-nums whitespace-nowrap">
              {filteredProducts.length} produto(s)
            </span>
          </div>

          {filteredProducts.length === 0 ? (
            <div
              style={{ backgroundColor: surfaceColor }}
              className="p-12 rounded-3xl border border-[#EFE6F2] text-center space-y-3"
            >
              <p style={{ color: darkColor }} className="font-display text-lg font-bold">
                Nenhum açaí encontrado
              </p>
              <p className="text-sm text-[#5C4B68]">
                Tente buscar por outro termo ou selecione todas as categorias.
              </p>
              <button
                type="button"
                onClick={() => {
                  onSearchChange('');
                  onSelectCategory('all');
                }}
                style={{ backgroundColor: primaryColor }}
                className="px-5 py-2.5 rounded-xl text-white text-xs font-bold"
              >
                Limpar filtros
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredProducts.map((prod) => (
                <ProductCard
                  key={prod.id}
                  product={prod}
                  categoryName={
                    activeCategories.find((c) => c.id === prod.categoryId)?.name
                  }
                  settings={settings}
                  onSelect={onSelectProduct}
                />
              ))}
            </div>
          )}
        </section>
      ) : (
        /* Home Curated Sections */
        <>
          {bestSellers.length > 0 && (
            <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10">
              <div className="flex items-baseline justify-between mb-5">
                <div>
                  <h2 style={{ color: darkColor }} className="font-display text-2xl font-bold">
                    {settings.sectionBestSellersTitle || 'Mais Vendidos'}
                  </h2>
                  <p className="text-sm text-[#5C4B68] mt-0.5">
                    Os copos e tigelas preferidos dos nossos clientes
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {bestSellers.map((prod) => (
                  <ProductCard
                    key={prod.id}
                    product={prod}
                    categoryName={
                      activeCategories.find((c) => c.id === prod.categoryId)?.name
                    }
                    settings={settings}
                    onSelect={onSelectProduct}
                  />
                ))}
              </div>
            </section>
          )}

          {featuredCombos.length > 0 && (
            <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-12">
              <div className="flex items-baseline justify-between mb-5">
                <div>
                  <h2 style={{ color: darkColor }} className="font-display text-2xl font-bold">
                    {settings.sectionCombosTitle || 'Combos Promocionais'}
                  </h2>
                  <p className="text-sm text-[#5C4B68] mt-0.5">
                    Para dividir ou garantir economia no pedido
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {featuredCombos.map((prod) => (
                  <ProductCard
                    key={prod.id}
                    product={prod}
                    categoryName={
                      activeCategories.find((c) => c.id === prod.categoryId)?.name
                    }
                    settings={settings}
                    onSelect={onSelectProduct}
                  />
                ))}
              </div>
            </section>
          )}

          {specialSuggestions.length > 0 && (
            <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-12">
              <div className="flex items-baseline justify-between mb-5">
                <div>
                  <h2 style={{ color: darkColor }} className="font-display text-2xl font-bold">
                    {settings.sectionSuggestionsTitle || 'Sugestões Especiais'}
                  </h2>
                  <p className="text-sm text-[#5C4B68] mt-0.5">
                    Combinações frescas selecionadas pela casa
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {specialSuggestions.map((prod) => (
                  <ProductCard
                    key={prod.id}
                    product={prod}
                    categoryName={
                      activeCategories.find((c) => c.id === prod.categoryId)?.name
                    }
                    settings={settings}
                    onSelect={onSelectProduct}
                  />
                ))}
              </div>
            </section>
          )}
        </>
      )}

      {/* Store Information & WhatsApp Quick Access */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-14">
        <div className="rounded-3xl bg-[#FBF6F0] border border-[#F3E9DC] p-6 sm:p-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 space-y-4">
            <div style={{ color: accentColor }} className="flex items-center gap-2 text-xs font-bold">
              <Store className="w-4 h-4" />
              <span>{settings.sectionAboutTitle || 'Sobre o estabelecimento'}</span>
            </div>
            <h2 style={{ color: darkColor }} className="font-display text-2xl sm:text-3xl font-bold">
              {settings.storeName}
            </h2>
            {settings.welcomeMessage.trim() && (
              <p className="text-sm text-[#5C4B68] leading-relaxed max-w-2xl">
                {settings.welcomeMessage}
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 text-sm text-[#2E0B46]">
              <div className="flex items-start gap-2.5">
                <MapPin style={{ color: primaryColor }} className="w-4 h-4 mt-0.5 shrink-0" />
                <div>
                  <p className="font-semibold">
                    {settings.city
                      ? `Atuação (${settings.city} - RS)`
                      : 'Atuação (Rio Grande do Sul - RS)'}
                  </p>
                  {settings.address.trim() && (
                    <p className="text-xs text-[#5C4B68] mt-0.5">{settings.address}</p>
                  )}
                </div>
              </div>
              {settings.openingHours.trim() && (
                <div className="flex items-start gap-2.5">
                  <Clock style={{ color: primaryColor }} className="w-4 h-4 mt-0.5 shrink-0" />
                  <div>
                    <p className="font-semibold">Funcionamento</p>
                    <p className="text-xs text-[#5C4B68] mt-0.5">{settings.openingHours}</p>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-5 flex flex-col sm:items-end justify-center gap-3">
            {whatsappDirectUrl ? (
              <a
                href={whatsappDirectUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full sm:w-auto px-6 h-12 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <MessageCircle className="w-5 h-5" />
                <span>Chamar no WhatsApp</span>
              </a>
            ) : (
              <button
                type="button"
                onClick={onOpenAdmin}
                style={{ backgroundColor: primaryColor }}
                className="w-full sm:w-auto px-6 h-12 rounded-xl text-white text-sm font-bold transition-colors"
              >
                Configurar WhatsApp da Loja
              </button>
            )}

            <div className="flex items-center gap-4 text-xs font-semibold text-[#5C4B68]">
              {settings.instagramUrl && (
                <a
                  href={settings.instagramUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-[#4A0E78] underline"
                >
                  Instagram
                </a>
              )}
              {settings.facebookUrl && (
                <a
                  href={settings.facebookUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-[#4A0E78] underline"
                >
                  Facebook
                </a>
              )}
              <button
                type="button"
                onClick={onOpenAdmin}
                className="hover:text-[#4A0E78]"
              >
                Área do Lojista
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
