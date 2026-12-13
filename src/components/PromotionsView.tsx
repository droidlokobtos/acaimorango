import React, { useState } from 'react';
import { Check, Copy, Percent, Tag } from 'lucide-react';
import type { Category, Product, Promotion, StoreSettings } from '../types/index.ts';
import { formatCurrency, sanitizeHexColor } from '../utils/format.ts';
import { ProductCard } from './ProductCard.tsx';

interface PromotionsViewProps {
  promotions: Promotion[];
  products: Product[];
  categories: Category[];
  settings?: StoreSettings;
  onSelectProduct: (product: Product) => void;
}

export const PromotionsView: React.FC<PromotionsViewProps> = ({
  promotions,
  products,
  categories,
  settings,
  onSelectProduct,
}) => {
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const primaryColor = sanitizeHexColor(settings?.primaryColor, '#4A0E78');
  const darkColor = sanitizeHexColor(settings?.darkColor, '#2E0B46');
  const accentColor = sanitizeHexColor(settings?.accentColor, '#E11D48');
  const surfaceColor = sanitizeHexColor(settings?.surfaceColor, '#FAF6FC');

  const activePromos = promotions.filter((p) => p.active);
  const discountedProducts = products.filter(
    (p) => p.active && ((p.promoPrice !== null && p.promoPrice < p.basePrice) || p.isFeaturedCombo),
  );

  const handleCopyCoupon = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      setTimeout(() => setCopiedCode(null), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-10 pb-28 md:pb-12">
      <div>
        <h1 style={{ color: darkColor }} className="font-display text-2xl sm:text-3xl font-bold">
          Promoções e Cupons
        </h1>
        <p className="text-sm text-[#5C4B68] mt-1">
          Aproveite descontos exclusivos e combos de açaí com preço especial no Rio Grande do Sul.
        </p>
      </div>

      {activePromos.length > 0 && (
        <section className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {activePromos.map((promo) => (
            <div
              key={promo.id}
              style={{ backgroundColor: surfaceColor }}
              className="p-6 rounded-3xl border border-[#EFE6F2] flex flex-col justify-between gap-4"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span style={{ color: accentColor }} className="inline-flex items-center gap-1.5 text-xs font-bold">
                    <Percent className="w-4 h-4" />
                    <span>
                      {promo.discountType === 'percentage'
                        ? `${promo.discountValue}% de desconto`
                        : promo.discountType === 'fixed'
                          ? `${formatCurrency(promo.discountValue)} de desconto`
                          : 'Oferta Especial'}
                    </span>
                  </span>
                  {promo.expiresAt && (
                    <span className="text-xs text-[#7A6589]">
                      Válido até {promo.expiresAt}
                    </span>
                  )}
                </div>

                <h2 style={{ color: darkColor }} className="font-display text-xl font-bold">
                  {promo.title}
                </h2>
                <p className="text-sm text-[#5C4B68]">{promo.description}</p>
              </div>

              {promo.couponCode && (
                <div className="flex items-center justify-between gap-3 bg-white border border-[#E4D5EC] rounded-xl px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <Tag style={{ color: primaryColor }} className="w-4 h-4" />
                    <span style={{ color: darkColor }} className="font-mono text-sm font-bold">
                      {promo.couponCode}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopyCoupon(promo.couponCode!)}
                    style={{ color: accentColor }}
                    className="inline-flex items-center gap-1 text-xs font-bold hover:underline"
                  >
                    {copiedCode === promo.couponCode ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Copiado</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copiar cupom</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          ))}
        </section>
      )}

      <section className="space-y-5">
        <h2 style={{ color: darkColor }} className="font-display text-xl font-bold">
          Sabores e Combos em Oferta
        </h2>

        {discountedProducts.length === 0 ? (
          <div
            style={{ backgroundColor: surfaceColor }}
            className="p-8 rounded-2xl border border-[#EFE6F2] text-sm text-[#5C4B68]"
          >
            Nenhuma oferta ativa no momento. Confira o cardápio completo!
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {discountedProducts.map((prod) => (
              <ProductCard
                key={prod.id}
                product={prod}
                categoryName={categories.find((c) => c.id === prod.categoryId)?.name}
                settings={settings}
                onSelect={onSelectProduct}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
