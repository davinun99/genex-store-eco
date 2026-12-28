import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { Plus, PackageX } from "lucide-react";
import type { InventarioProduct } from "@/integrations/inventario/client";
import { useCart } from "@/contexts/cart-context";
import { formatGs } from "@/lib/format";
import { getPromotionPrice } from "@/lib/promotion";
import { getProductRouteParam } from "@/lib/product-url";
import { cacheCatalogProduct } from "@/lib/catalog-product-cache";
import { getProductAvailableStock } from "@/lib/storefront-product";

export function ProductCard({ product }: { product: InventarioProduct }) {
  const { addItem, setOpen } = useCart();
  const navigate = useNavigate();
  const stock = getProductAvailableStock(product);
  const outOfStock = stock <= 0;
  const hasVariants = (product.variants?.length ?? 0) > 0;
  const cardImageUrl =
    product.image_url || product.variants?.find((variant) => variant.image_url)?.image_url;
  const promotion = getPromotionPrice(product);

  useEffect(() => {
    cacheCatalogProduct(product);
  }, [product]);

  return (
    <article className="group relative flex flex-col overflow-hidden border border-black/10 bg-white transition hover:border-black">
      <Link
        to="/producto/$id"
        params={{ id: getProductRouteParam(product.name) }}
        aria-label={`Ver ${product.name}`}
        className="absolute inset-0 z-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black"
      />

      <div className="pointer-events-none relative z-10 flex flex-1 flex-col">
        <div className="relative flex aspect-square items-center justify-center bg-[#f4f4f2]">
          {cardImageUrl ? (
            <img
              src={cardImageUrl}
              alt={product.name}
              className="h-full w-full object-contain p-3 transition-transform duration-300 group-hover:scale-105"
            />
          ) : (
            <span className="font-display text-6xl font-bold text-black/10 transition-transform duration-300 group-hover:scale-110">
              {product.name.charAt(0).toUpperCase()}
            </span>
          )}
          {outOfStock && (
            <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-destructive px-2.5 py-1 text-[10px] font-semibold uppercase tracking-widest text-destructive-foreground">
              <PackageX className="size-3" /> Sin stock
            </span>
          )}
          {promotion.isPromoted && !outOfStock && (
            <span className="absolute left-3 top-3 bg-brand px-2.5 py-1 text-[10px] font-bold uppercase tracking-widest text-brand-foreground">
              {promotion.discountPercent.toFixed(0)}% OFF
            </span>
          )}
        </div>

        <div className="flex flex-1 flex-col gap-2 p-4">
          <div className="line-clamp-2 font-display text-sm font-semibold leading-snug sm:text-base">
            {product.name}
          </div>
          <div className="text-xs text-muted-foreground">
            {hasVariants
              ? `${product.variants?.length} opciones · ${stock} disponibles`
              : `Stock ${stock}`}
          </div>
          <div className="mt-auto flex flex-col gap-3 pt-3 lg:flex-row lg:items-end lg:justify-between">
            <div className="min-w-0">
              {promotion.isPromoted && (
                <div className="whitespace-nowrap text-xs text-muted-foreground line-through">
                  {formatGs(promotion.originalPrice)}
                </div>
              )}
              <div className="whitespace-nowrap font-display text-lg font-bold text-black">
                {formatGs(promotion.price)}
              </div>
            </div>
            <button
              disabled={outOfStock}
              onClick={() => {
                if (hasVariants) {
                  void navigate({
                    to: "/producto/$id",
                    params: { id: getProductRouteParam(product.name) },
                  });
                  return;
                }
                addItem({
                  id: product.id,
                  name: product.name,
                  price: promotion.price,
                  originalPrice: promotion.isPromoted ? promotion.originalPrice : undefined,
                  stock,
                  sku: product.sku,
                  imageUrl: product.image_url,
                });
                setOpen(true);
              }}
              className={`${outOfStock ? "pointer-events-none" : "pointer-events-auto"} inline-flex h-9 w-full shrink-0 items-center justify-center gap-1 border border-black bg-black px-3 text-xs font-semibold text-white transition hover:bg-white hover:text-black disabled:cursor-not-allowed disabled:border-black/10 disabled:bg-muted disabled:text-muted-foreground lg:w-auto`}
            >
              <Plus className="size-3.5" /> {hasVariants ? "Elegir opción" : "Agregar"}
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}
