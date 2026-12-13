import React from 'react';
import { Plus } from 'lucide-react';
import type { Product, StoreSettings } from '../types/index.ts';
import {
  formatCurrency,
  getEffectiveBasePrice,
  sanitizeHexColor,
} from '../utils/format.ts';
import { SafeImage } from './BrandLogo.tsx';

interface ProductCardProps {
  product: Product;
  categoryName?: string;
  settings?: StoreSettings;
  onSelect: (product: Product) => void;
}

export const ProductCard: React.FC<ProductCardProps> = ({
  product,
  categoryName,
  settings,
  onSelect,
}) => {
  const primaryColor = sanitizeHexColor(settings?.primaryColor, '#4A0E78');
  const darkColor = sanitizeHexColor(settings?.darkColor, '#2E0B46');
  const accentColor = sanitizeHexColor(settings?.accentColor, '#E11D48');

  const effectivePrice = getEffectiveBasePrice(product);
  const hasDiscount =
    product.promoPrice !== null &&
    product.promoPrice >= 0 &&
    product.promoPrice < product.basePrice;
  const isOutOfStock = Boolean(product.trackStock && product.stockQuantity <= 0);
  const isLowStock = Boolean(
    product.trackStock && product.stockQuantity > 0 && product.stockQuantity <= 5,
  );

  return (
    <article
      onClick={!isOutOfStock ? () => onSelect(product) : undefined}
      className={`group bg-white rounded-2xl border border-[#EFE6F2] overflow-hidden flex flex-col transition-all duration-200 ${
        isOutOfStock
          ? 'opacity-75 cursor-not-allowed'
          : 'cursor-pointer hover:-translate-y-0.5 hover:shadow-md hover:shadow-[#4A0E78]/8'
      }`}
    >
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#FBF6F0]">
        <SafeImage
          src={product.imageUrl}
          alt={product.name}
          className={`w-full h-full object-cover transition-transform duration-300 ${
            isOutOfStock ? 'grayscale-[40%]' : 'group-hover:scale-[1.03]'
          }`}
        />
        {product.promoTag && !isOutOfStock && (
          <div
            style={{ backgroundColor: accentColor }}
            className="absolute top-3 left-3 text-white text-xs font-semibold px-2.5 py-1 rounded-md shadow-sm"
          >
            {product.promoTag}
          </div>
        )}
        {isOutOfStock && (
          <div className="absolute top-3 right-3 bg-[#1E1028]/90 text-white text-xs font-bold px-2.5 py-1 rounded-md shadow-sm">
            ESGOTADO
          </div>
        )}
      </div>

      <div className="p-4 flex flex-col flex-1 justify-between gap-3">
        <div>
          <div className="flex items-center justify-between gap-2 mb-1">
            {categoryName ? (
              <p className="text-xs font-medium text-[#7A6589] truncate">
                {categoryName}
              </p>
            ) : (
              <span />
            )}
            {isLowStock && (
              <span className="text-[11px] font-bold text-[#B45309] whitespace-nowrap">
                Restam {product.stockQuantity} un.
              </span>
            )}
          </div>
          <h3
            style={{ color: darkColor }}
            className="font-display text-base font-bold leading-snug line-clamp-1"
          >
            {product.name}
          </h3>
          <p className="text-sm text-[#5C4B68] mt-1 line-clamp-2 leading-relaxed">
            {product.description}
          </p>
        </div>

        <div className="pt-2 border-t border-[#F4EBF9] flex items-center justify-between gap-3">
          <div className="flex flex-col">
            {hasDiscount && (
              <span className="text-xs text-[#8D7A9B] line-through tabular-nums">
                {formatCurrency(product.basePrice)}
              </span>
            )}
            <div className="flex items-baseline gap-1">
              <span className="text-xs text-[#6E5B7B]">a partir de</span>
              <span
                style={{ color: darkColor }}
                className="text-base font-bold tabular-nums"
              >
                {formatCurrency(effectivePrice)}
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={isOutOfStock}
            onClick={(e) => {
              e.stopPropagation();
              if (!isOutOfStock) onSelect(product);
            }}
            style={{ backgroundColor: isOutOfStock ? '#9E8CAB' : primaryColor }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl text-white text-xs font-bold tracking-wide hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 disabled:cursor-not-allowed"
          >
            {!isOutOfStock && <Plus className="w-4 h-4" />}
            <span>{isOutOfStock ? 'ESGOTADO' : 'ADICIONAR'}</span>
          </button>
        </div>
      </div>
    </article>
  );
};
