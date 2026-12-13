import React, { useEffect, useMemo, useState } from 'react';
import { Check, Minus, Plus, X } from 'lucide-react';
import { DEFAULT_SIZES } from '../data/defaultCatalog.ts';
import type {
  CartItem,
  Product,
  ProductSize,
  StoreSettings,
  Topping,
} from '../types/index.ts';
import {
  calculateCustomizedUnitPrice,
  calculateExtraToppingsCost,
  formatCurrency,
  getEffectiveBasePrice,
  sanitizeHexColor,
} from '../utils/format.ts';
import { SafeImage } from './BrandLogo.tsx';

interface ProductModalProps {
  product: Product | null;
  editingCartItem?: CartItem | null;
  toppings: Topping[];
  settings?: StoreSettings;
  onClose: () => void;
  onSaveToCart: (item: CartItem, isEdit: boolean) => void;
}

export const ProductModal: React.FC<ProductModalProps> = ({
  product,
  editingCartItem,
  toppings,
  settings,
  onClose,
  onSaveToCart,
}) => {
  const primaryColor = sanitizeHexColor(settings?.primaryColor, '#4A0E78');
  const darkColor = sanitizeHexColor(settings?.darkColor, '#2E0B46');
  const accentColor = sanitizeHexColor(settings?.accentColor, '#E11D48');
  const surfaceColor = sanitizeHexColor(settings?.surfaceColor, '#FAF6FC');
  const sizes = useMemo(
    () => (product?.sizes && product.sizes.length > 0 ? product.sizes : DEFAULT_SIZES),
    [product],
  );

  const [selectedSize, setSelectedSize] = useState<ProductSize>(sizes[0]);
  const [selectedFreeIds, setSelectedFreeIds] = useState<string[]>([]);
  const [selectedPremiumIds, setSelectedPremiumIds] = useState<string[]>([]);
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (!product) return;
    const stockCap = product.trackStock ? Math.max(0, Math.floor(product.stockQuantity)) : 30;
    if (editingCartItem) {
      setSelectedSize(editingCartItem.selectedSize);
      setSelectedFreeIds(editingCartItem.selectedFreeToppings.map((t) => t.id));
      setSelectedPremiumIds(editingCartItem.selectedPremiumToppings.map((t) => t.id));
      setQuantity(Math.max(1, Math.min(editingCartItem.quantity, Math.max(1, stockCap))));
      setNotes(editingCartItem.notes);
    } else {
      setSelectedSize(sizes[0]);
      setSelectedFreeIds([]);
      setSelectedPremiumIds([]);
      setQuantity(1);
      setNotes('');
    }
  }, [product, editingCartItem, sizes]);

  const activeToppings = useMemo(() => toppings.filter((t) => t.active), [toppings]);
  const regularToppings = useMemo(
    () => activeToppings.filter((t) => t.group === 'free_base' || t.group === 'fruit'),
    [activeToppings],
  );
  const premiumToppings = useMemo(
    () => activeToppings.filter((t) => t.group === 'premium'),
    [activeToppings],
  );

  const selectedFreeToppings = useMemo(
    () =>
      selectedFreeIds
        .map((id) => regularToppings.find((t) => t.id === id))
        .filter((t): t is Topping => Boolean(t)),
    [selectedFreeIds, regularToppings],
  );

  const selectedPremiumToppings = useMemo(
    () =>
      selectedPremiumIds
        .map((id) => premiumToppings.find((t) => t.id === id))
        .filter((t): t is Topping => Boolean(t)),
    [selectedPremiumIds, premiumToppings],
  );

  if (!product) return null;

  const extraCost = calculateExtraToppingsCost(
    selectedFreeToppings,
    selectedPremiumToppings,
    product.freeToppingsLimit,
  );
  const unitPrice = calculateCustomizedUnitPrice(
    product,
    selectedSize,
    selectedFreeToppings,
    selectedPremiumToppings,
  );
  const totalPrice = Number((unitPrice * quantity).toFixed(2));
  const freeRemaining = Math.max(0, product.freeToppingsLimit - selectedFreeIds.length);
  const effectiveBase = getEffectiveBasePrice(product);
  const isStockTracked = Boolean(product.trackStock);
  const availableStock = isStockTracked ? Math.max(0, Math.floor(product.stockQuantity)) : 30;
  const isOutOfStock = isStockTracked && availableStock <= 0;
  const maxSelectableQuantity = isStockTracked ? Math.max(1, Math.min(30, availableStock)) : 30;

  const toggleFreeTopping = (id: string) => {
    setSelectedFreeIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const togglePremiumTopping = (id: string) => {
    setSelectedPremiumIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleConfirm = () => {
    if (isOutOfStock) return;
    const newItem: CartItem = {
      cartItemId:
        editingCartItem?.cartItemId ??
        `cart_${product.id}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      product,
      selectedSize,
      selectedFreeToppings,
      selectedPremiumToppings,
      extraToppingsCost: extraCost,
      unitPrice,
      quantity,
      notes: notes.trim(),
    };
    onSaveToCart(newItem, Boolean(editingCartItem));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#1E072E]/60 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Personalizar ${product.name}`}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-white rounded-t-3xl sm:rounded-3xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl"
      >
        {/* Header Image & Close */}
        <div className="relative h-48 sm:h-56 w-full shrink-0 bg-[#FBF6F0]">
          <SafeImage
            src={product.imageUrl}
            alt={product.name}
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent" />
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar personalização"
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/95 text-[#2E0B46] flex items-center justify-center shadow-md hover:bg-white transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
          <div className="absolute bottom-4 left-5 right-5 text-white">
            <h2 className="font-display text-xl sm:text-2xl font-bold leading-tight">
              {product.name}
            </h2>
            <p className="text-xs sm:text-sm text-white/90 mt-1 line-clamp-2">
              {product.description}
            </p>
          </div>
        </div>

        {/* Scrollable Customization Body */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-6">
          {isStockTracked && (
            <div
              className={`px-3.5 py-2.5 rounded-xl text-xs font-semibold border ${
                isOutOfStock
                  ? 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
                  : availableStock <= 5
                    ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]'
                    : 'bg-[#FAF6FC] border-[#EFE6F2] text-[#4A0E78]'
              }`}
            >
              {isOutOfStock
                ? 'Este produto está esgotado no momento.'
                : `Estoque disponível: ${availableStock} unidade(s).`}
            </div>
          )}

          {/* Sizes */}
          <section>
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 style={{ color: darkColor }} className="font-display text-base font-bold">
                  Escolha o tamanho
                </h3>
                <p className="text-xs text-[#6E5B7B]">Obrigatório · Selecione 1 opção</p>
              </div>
              <span style={{ color: primaryColor }} className="text-xs font-semibold tabular-nums">
                Base {formatCurrency(effectiveBase)}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {sizes.map((size) => {
                const isSelected = selectedSize?.id === size.id;
                const sizeFullPrice = effectiveBase + size.priceDelta;
                return (
                  <button
                    key={size.id}
                    type="button"
                    onClick={() => setSelectedSize(size)}
                    style={
                      isSelected
                        ? {
                            borderColor: primaryColor,
                            backgroundColor: surfaceColor,
                            boxShadow: `0 0 0 1px ${primaryColor}`,
                          }
                        : undefined
                    }
                    className={`p-3 rounded-xl border text-left transition-all min-h-[56px] ${
                      isSelected
                        ? ''
                        : 'border-[#EFE6F2] bg-white hover:border-[#C8B2D6]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span style={{ color: darkColor }} className="text-sm font-bold">
                        {size.label}
                      </span>
                      {isSelected && (
                        <Check style={{ color: accentColor }} className="w-4 h-4 shrink-0" />
                      )}
                    </div>
                    <p className="text-xs text-[#6E5B7B] mt-0.5 tabular-nums">
                      {formatCurrency(sizeFullPrice)}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Regular Toppings */}
          {product.allowCustomization && regularToppings.length > 0 && (
            <section>
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h3 className="font-display text-base font-bold text-[#2E0B46]">
                    Acompanhamentos e frutas
                  </h3>
                  <p className="text-xs text-[#6E5B7B]">
                    {product.freeToppingsLimit > 0
                      ? `Até ${product.freeToppingsLimit} grátis · extras cobrados automaticamente`
                      : 'Selecione os acompanhamentos desejados'}
                  </p>
                </div>
                <span className="text-xs font-semibold text-[#4A0E78] tabular-nums">
                  {selectedFreeIds.length}/{product.freeToppingsLimit} grátis
                </span>
              </div>

              {selectedFreeIds.length > product.freeToppingsLimit && (
                <div className="mb-3 px-3.5 py-2 rounded-xl bg-[#FFF1F2] text-xs font-medium text-[#BE123C]">
                  Você selecionou {selectedFreeIds.length - product.freeToppingsLimit} acompanhamento(s) extra(s) além do limite gratuito.
                </div>
              )}

              <div className="divide-y divide-[#F4EBF9] border border-[#EFE6F2] rounded-2xl overflow-hidden">
                {regularToppings.map((topping, idx) => {
                  const isChecked = selectedFreeIds.includes(topping.id);
                  const selectionIndex = selectedFreeIds.indexOf(topping.id);
                  const isFreeSlot =
                    isChecked
                      ? selectionIndex < product.freeToppingsLimit
                      : freeRemaining > 0;

                  return (
                    <button
                      key={topping.id}
                      type="button"
                      onClick={() => toggleFreeTopping(topping.id)}
                      className={`w-full px-4 py-3 min-h-[48px] flex items-center justify-between gap-3 text-left transition-colors ${
                        isChecked ? 'bg-[#FAF6FC]' : 'bg-white hover:bg-[#FAF6FC]/60'
                      }`}
                    >
                      <div>
                        <p className="text-sm font-medium text-[#2E0B46]">{topping.name}</p>
                        <p className="text-xs text-[#6E5B7B]">
                          {topping.group === 'fruit' ? 'Fruta fresca' : 'Acompanhamento'}
                          {' · '}
                          {isFreeSlot ? 'Grátis na seleção' : `+ ${formatCurrency(topping.extraPrice)}`}
                        </p>
                      </div>
                      <span
                        aria-hidden="true"
                        style={
                          isChecked
                            ? { backgroundColor: primaryColor, borderColor: primaryColor }
                            : undefined
                        }
                        className={`w-6 h-6 rounded-lg border flex items-center justify-center shrink-0 transition-colors ${
                          isChecked ? 'text-white' : 'border-[#D8C7E3] bg-white'
                        }`}
                      >
                        {isChecked && <Check className="w-4 h-4" />}
                      </span>
                      <span className="sr-only">{idx}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Premium Add-ons */}
          {product.allowCustomization && premiumToppings.length > 0 && (
            <section>
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h3 className="font-display text-base font-bold text-[#2E0B46]">
                    Adicionais especiais
                  </h3>
                  <p className="text-xs text-[#6E5B7B]">
                    Cremes e coberturas premium com valor adicional por porção
                  </p>
                </div>
              </div>

              <div className="divide-y divide-[#F4EBF9] border border-[#EFE6F2] rounded-2xl overflow-hidden">
                {premiumToppings.map((prem) => {
                  const isChecked = selectedPremiumIds.includes(prem.id);
                  return (
                    <button
                      key={prem.id}
                      type="button"
                      onClick={() => togglePremiumTopping(prem.id)}
                      className={`w-full px-4 py-3 min-h-[48px] flex items-center justify-between gap-3 text-left transition-colors ${
                        isChecked ? 'bg-[#FFF1F2]/60' : 'bg-white hover:bg-[#FAF6FC]/60'
                      }`}
                    >
                      <div>
                        <p style={{ color: darkColor }} className="text-sm font-medium">
                          {prem.name}
                        </p>
                        <p style={{ color: accentColor }} className="text-xs font-semibold tabular-nums">
                          + {formatCurrency(prem.extraPrice)}
                        </p>
                      </div>
                      <span
                        style={
                          isChecked
                            ? { backgroundColor: accentColor, borderColor: accentColor }
                            : undefined
                        }
                        className={`w-6 h-6 rounded-lg border flex items-center justify-center shrink-0 transition-colors ${
                          isChecked ? 'text-white' : 'border-[#D8C7E3] bg-white'
                        }`}
                      >
                        {isChecked && <Check className="w-4 h-4" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Notes */}
          <section>
            <label
              htmlFor="acai-notes"
              className="block font-display text-sm font-bold text-[#2E0B46] mb-2"
            >
              Observações do pedido
            </label>
            <textarea
              id="acai-notes"
              rows={2}
              maxLength={220}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ex.: Mandar colher extra, leite condensado por cima..."
              className="w-full rounded-xl border border-[#E4D5EC] px-3.5 py-2.5 text-sm text-[#2E0B46] placeholder:text-[#9E8CAB] focus:outline-none focus:border-[#4A0E78]"
            />
          </section>
        </div>

        {/* Sticky Footer Action */}
        <div className="border-t border-[#EFE6F2] bg-white px-5 py-4 pb-safe flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 border border-[#E4D5EC] rounded-xl p-1">
            <button
              type="button"
              disabled={isOutOfStock || quantity <= 1}
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              aria-label="Diminuir quantidade"
              className="w-9 h-9 rounded-lg flex items-center justify-center text-[#4A0E78] hover:bg-[#FAF6FC] disabled:opacity-40"
            >
              <Minus className="w-4 h-4" />
            </button>
            <span className="w-7 text-center text-sm font-bold text-[#2E0B46] tabular-nums">
              {quantity}
            </span>
            <button
              type="button"
              disabled={isOutOfStock || quantity >= maxSelectableQuantity}
              onClick={() => setQuantity((q) => Math.min(maxSelectableQuantity, q + 1))}
              aria-label="Aumentar quantidade"
              className="w-9 h-9 rounded-lg flex items-center justify-center text-[#4A0E78] hover:bg-[#FAF6FC] disabled:opacity-40"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            disabled={isOutOfStock}
            onClick={handleConfirm}
            style={{ backgroundColor: isOutOfStock ? '#9E8CAB' : primaryColor }}
            className="flex-1 h-12 px-5 rounded-xl hover:opacity-95 text-white text-sm font-bold flex items-center justify-between gap-3 active:scale-[0.99] transition-all disabled:cursor-not-allowed"
          >
            <span>
              {isOutOfStock
                ? 'Produto esgotado'
                : editingCartItem
                  ? 'Atualizar item'
                  : 'Adicionar ao carrinho'}
            </span>
            <span className="tabular-nums font-bold">{formatCurrency(totalPrice)}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
