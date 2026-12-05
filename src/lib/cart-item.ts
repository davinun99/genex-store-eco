export function getCartItemKey(item: { id: string; sizeMl?: number; variantId?: string }): string {
  return `${item.id}:${item.variantId ?? "producto"}:${item.sizeMl ?? "completo"}`;
}
