import type { InventarioProduct } from "@/integrations/inventario/client";

export function isStorefrontProduct(product: { name: string; sku: string }): boolean {
  const name = product.name.trim().toLocaleLowerCase("es");
  const sku = product.sku.trim().toLocaleLowerCase("es");
  const isTestProduct = sku === "pru-010" || name === "pru" || name === "prueba";

  if (!isTestProduct) return true;

  if (typeof window !== "undefined") {
    return window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
  }

  // Durante el render del servidor local todavía no existe window.
  return import.meta.env.DEV;
}

export function getVariantAvailableStock(
  variant: NonNullable<InventarioProduct["variants"]>[number],
) {
  const stock = Number(variant.available_stock ?? variant.stock ?? 0);
  return Number.isFinite(stock) ? Math.max(0, stock) : 0;
}

export function getProductAvailableStock(
  product: Pick<InventarioProduct, "current_stock" | "variants">,
) {
  const variants = product.variants ?? [];
  if (variants.length > 0) {
    return variants.reduce((total, variant) => total + getVariantAvailableStock(variant), 0);
  }
  return Math.max(0, Number(product.current_stock) || 0);
}
