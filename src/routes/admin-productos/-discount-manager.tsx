import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Session } from "@supabase/supabase-js";
import { Search } from "lucide-react";
import {
  approveEcommerceDiscountProposals,
  getEcommerceDiscountProposals,
  removeEcommerceDiscounts,
  type EcommerceDiscountProposal,
} from "@/integrations/inventario/ecommerce-api";
import { formatGs, roundPriceUpToThousand } from "@/lib/format";
import { PROMOTION } from "@/lib/promotion";
import { CenteredMessage } from "./-shared";
import { ClearanceManager } from "./-clearance-manager";

type DiscountStatus = "all" | "without_discount" | "with_discount";

const statusOptions: Array<{ value: DiscountStatus; label: string }> = [
  { value: "all", label: "Todos" },
  { value: "without_discount", label: "Sin oferta" },
  { value: "with_discount", label: "Con oferta" },
];

function hasDiscount(product: EcommerceDiscountProposal) {
  return product.has_discount ?? Number(product.discount_percent ?? 0) > 0;
}

export function ProductDiscountManager({
  session,
  isAdmin = false,
}: {
  session: Session;
  isAdmin?: boolean;
}) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<DiscountStatus>("all");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const [view, setView] = useState<"discounts" | "clearance">("discounts");
  const productsQuery = useQuery({
    queryKey: ["admin-products-discounts", session.user.id, page, search.trim(), status],
    queryFn: () => getEcommerceDiscountProposals(session, { page, limit: 20, search, status }),
  });
  const proposals = productsQuery.data?.data ?? [];
  const response = productsQuery.data;
  const pagination =
    response?.pagination ??
    (response
      ? {
          page: response.page ?? page,
          limit: response.limit ?? 20,
          total: response.total ?? proposals.length,
          pages: response.pages ?? 1,
        }
      : undefined);
  const pendingProposals = proposals.filter(
    (proposal) => proposal.eligible && !hasDiscount(proposal),
  );
  const selectedCount = selectedIds.length;

  const invalidateDiscountData = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin-products-discounts", session.user.id] }),
      queryClient.invalidateQueries({ queryKey: ["products"] }),
      queryClient.invalidateQueries({ queryKey: ["featured-products-by-discount"] }),
    ]);
  };

  const approveProposals = useMutation({
    mutationFn: (items: Array<{ product_id: string; discount_percent: number }>) =>
      approveEcommerceDiscountProposals(session, items),
    onSuccess: ({ updated, rejected }) => {
      setNotice(
        rejected > 0
          ? `${updated} descuentos aprobados; ${rejected} rechazados por el backend.`
          : `${updated} descuentos aprobados y publicados correctamente.`,
      );
    },
    onSettled: invalidateDiscountData,
  });

  const removeDiscounts = useMutation({
    mutationFn: (productIds: string[]) => removeEcommerceDiscounts(session, productIds),
    onSuccess: (result, productIds) => {
      const removed = result.removed ?? result.updated ?? productIds.length;
      const rejected = result.rejected ?? 0;
      setSelectedIds((current) => current.filter((id) => !productIds.includes(id)));
      setNotice(
        rejected > 0
          ? `${removed} descuentos quitados; ${rejected} productos rechazados por el backend.`
          : `Se quitaron ${removed} descuentos correctamente.`,
      );
    },
    onSettled: invalidateDiscountData,
  });

  const toggleSelected = (productId: string, checked: boolean) => {
    setSelectedIds((current) => {
      if (checked)
        return current.includes(productId) || current.length >= 50
          ? current
          : [...current, productId];
      return current.filter((id) => id !== productId);
    });
  };

  const clearFilters = () => {
    setPage(1);
    setSelectedIds([]);
    setNotice("");
  };

  return (
    <section>
      {isAdmin && (
        <div
          className="mb-6 flex flex-wrap gap-2 border-b border-black/10 pb-3"
          role="tablist"
          aria-label="Gestión de precios"
        >
          <button
            role="tab"
            aria-selected={view === "discounts"}
            onClick={() => setView("discounts")}
            className={`px-4 py-2 text-sm font-semibold ${view === "discounts" ? "bg-black text-white" : "border border-black/15 text-black/65"}`}
          >
            Descuentos
          </button>
          <button
            role="tab"
            aria-selected={view === "clearance"}
            onClick={() => setView("clearance")}
            className={`px-4 py-2 text-sm font-semibold ${view === "clearance" ? "bg-black text-white" : "border border-black/15 text-black/65"}`}
          >
            Liquidación
          </button>
        </div>
      )}
      {view === "clearance" && isAdmin ? (
        <ClearanceManager session={session} />
      ) : (
        <>
          <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-3xl font-bold tracking-tight">
                Propuestas de descuento
              </h2>
              <p className="mt-1 max-w-2xl text-sm text-black/55">
                Calculadas con hasta {PROMOTION.discountPercent}% OFF, redondeo a Gs. 1.000 y al
                menos 10% de margen sobre el costo. Solo se publican cuando las aprobás.
              </p>
            </div>
            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap">
              <label className="relative block w-full sm:w-72">
                <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-black/40" />
                <input
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value);
                    clearFilters();
                  }}
                  placeholder="Buscar producto o SKU…"
                  className="h-11 w-full border border-black/15 bg-white pl-10 pr-3 text-sm outline-none focus:border-black"
                />
              </label>
              <button
                disabled={selectedCount === 0 || removeDiscounts.isPending}
                onClick={() => {
                  const confirmed = window.confirm(
                    `¿Quitar el descuento de ${selectedCount} productos seleccionados?`,
                  );
                  if (!confirmed) return;
                  setNotice("");
                  removeDiscounts.mutate(selectedIds.slice(0, 50));
                }}
                className="h-11 border border-black px-4 text-sm font-semibold text-black disabled:cursor-not-allowed disabled:opacity-35"
              >
                {removeDiscounts.isPending
                  ? "Quitando…"
                  : `Quitar seleccionados (${selectedCount})`}
              </button>
              <button
                disabled={pendingProposals.length === 0 || approveProposals.isPending}
                onClick={() => {
                  const confirmed = window.confirm(
                    `¿Aprobar y publicar las ${pendingProposals.length} propuestas elegibles de esta página?`,
                  );
                  if (!confirmed) return;
                  setNotice("");
                  approveProposals.mutate(
                    pendingProposals.slice(0, 50).map((proposal) => ({
                      product_id: proposal.id,
                      discount_percent: Math.min(
                        Number(proposal.proposed_discount_percent),
                        PROMOTION.discountPercent,
                      ),
                    })),
                  );
                }}
                className="h-11 bg-black px-4 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-35"
              >
                {approveProposals.isPending
                  ? "Publicando…"
                  : `Aprobar elegibles (${pendingProposals.length})`}
              </button>
            </div>
          </div>

          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div
              className="flex flex-wrap gap-2"
              role="group"
              aria-label="Filtrar productos por oferta"
            >
              {statusOptions.map((option) => (
                <button
                  key={option.value}
                  aria-pressed={status === option.value}
                  onClick={() => {
                    setStatus(option.value);
                    clearFilters();
                  }}
                  className={`border px-3 py-2 text-xs font-semibold ${
                    status === option.value
                      ? "border-black bg-black text-white"
                      : "border-black/20 text-black/65 hover:border-black"
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
            {selectedCount > 0 && (
              <span className="text-xs text-black/50">
                Seleccionados: {selectedCount} de 50 máximo
              </span>
            )}
          </div>

          {notice && (
            <div className="mb-5 border border-green-700/20 bg-green-50 p-3 text-sm text-green-800">
              {notice}
            </div>
          )}
          {(approveProposals.error || removeDiscounts.error) && (
            <div className="mb-5 border border-destructive/25 bg-destructive/5 p-3 text-sm text-destructive">
              {(removeDiscounts.error ?? approveProposals.error) instanceof Error
                ? (removeDiscounts.error ?? approveProposals.error)?.message
                : "No se pudo actualizar el descuento. Verificá tus permisos antes de volver a intentar."}
            </div>
          )}

          {productsQuery.isLoading ? (
            <CenteredMessage message="Cargando propuestas…" />
          ) : productsQuery.error ? (
            <CenteredMessage message="No se pudieron cargar las propuestas. Verificá tus permisos." />
          ) : (
            <div className="overflow-x-auto border border-black/10 bg-white">
              <table className="w-full min-w-[1120px] text-left text-sm">
                <thead className="border-b border-black/10 bg-black/[0.03] text-[10px] uppercase tracking-[0.16em] text-black/50">
                  <tr>
                    <th className="w-12 px-4 py-3" aria-label="Seleccionar" />
                    <th className="px-4 py-3">Producto</th>
                    <th className="px-4 py-3">Costo</th>
                    <th className="px-4 py-3">Precio lista</th>
                    <th className="px-4 py-3">Precio actual / oferta</th>
                    <th className="px-4 py-3">Descuento</th>
                    <th className="px-4 py-3">Margen</th>
                    <th className="px-4 py-3">Stock</th>
                    <th className="px-4 py-3 text-right">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/10">
                  {proposals.map((product) => {
                    const isDiscounted = hasDiscount(product);
                    const proposalDiscountPercent = Math.min(
                      Number(product.proposed_discount_percent),
                      PROMOTION.discountPercent,
                    );
                    const proposedPrice = roundPriceUpToThousand(
                      Number(product.sale_price) * (1 - proposalDiscountPercent / 100),
                    );
                    const currentPrice = Number(product.current_price ?? product.sale_price);
                    const effectivePrice = isDiscounted ? currentPrice : proposedPrice;
                    const purchasePrice = Number(product.purchase_price);
                    const marginPercent =
                      purchasePrice > 0
                        ? ((effectivePrice - purchasePrice) / purchasePrice) * 100
                        : Number(product.margin_percent);
                    const displayedDiscount = isDiscounted
                      ? Number(product.discount_percent ?? 0)
                      : proposalDiscountPercent;
                    const isSelected = selectedIds.includes(product.id);
                    const isRemoving =
                      removeDiscounts.isPending && removeDiscounts.variables?.includes(product.id);
                    const isApproving =
                      approveProposals.isPending &&
                      approveProposals.variables?.some((item) => item.product_id === product.id);

                    return (
                      <tr key={product.id}>
                        <td className="px-4 py-4">
                          {isDiscounted && (
                            <input
                              type="checkbox"
                              checked={isSelected}
                              disabled={!isSelected && selectedCount >= 50}
                              onChange={(event) => toggleSelected(product.id, event.target.checked)}
                              aria-label={`Seleccionar ${product.name} para quitar su descuento`}
                              className="size-4 accent-black"
                            />
                          )}
                        </td>
                        <td className="px-4 py-4">
                          <div className="flex items-center gap-3">
                            {product.image_url ? (
                              <img
                                src={product.image_url}
                                alt=""
                                className="size-11 shrink-0 object-cover"
                                loading="lazy"
                              />
                            ) : (
                              <span className="size-11 shrink-0 bg-black/[0.04]" />
                            )}
                            <span>
                              <span className="block font-semibold">{product.name}</span>
                              <span className="text-xs text-black/45">{product.sku}</span>
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-4">{formatGs(purchasePrice)}</td>
                        <td className="px-4 py-4">{formatGs(Number(product.sale_price))}</td>
                        <td className="px-4 py-4 font-semibold">
                          {formatGs(isDiscounted ? currentPrice : proposedPrice)}
                          <span
                            className={`ml-2 text-[10px] font-medium uppercase tracking-wide ${
                              isDiscounted ? "text-green-700" : "text-black/40"
                            }`}
                          >
                            {isDiscounted ? "Oferta activa" : "Propuesta"}
                          </span>
                        </td>
                        <td className="px-4 py-4">{displayedDiscount.toFixed(0)}% OFF</td>
                        <td className="px-4 py-4">{marginPercent.toFixed(1)}%</td>
                        <td className="px-4 py-4">{Number(product.available_stock)}</td>
                        <td className="px-4 py-4 text-right">
                          {isDiscounted ? (
                            <button
                              disabled={isRemoving || removeDiscounts.isPending}
                              onClick={() => {
                                const confirmed = window.confirm(
                                  `¿Quitar el descuento de “${product.name}”?`,
                                );
                                if (!confirmed) return;
                                setNotice("");
                                removeDiscounts.mutate([product.id]);
                              }}
                              className="border border-black/20 px-3 py-2 text-xs font-semibold text-black disabled:cursor-not-allowed disabled:opacity-35"
                            >
                              {isRemoving ? "Quitando…" : "Quitar oferta"}
                            </button>
                          ) : product.eligible ? (
                            <button
                              disabled={isApproving || approveProposals.isPending}
                              onClick={() => {
                                setNotice("");
                                approveProposals.mutate([
                                  {
                                    product_id: product.id,
                                    discount_percent: proposalDiscountPercent,
                                  },
                                ]);
                              }}
                              className="bg-black px-3 py-2 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-35"
                            >
                              {isApproving ? "Publicando…" : "Aprobar"}
                            </button>
                          ) : (
                            <span className="text-xs text-black/45">No elegible</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {proposals.length === 0 && (
                <CenteredMessage
                  message={
                    status === "with_discount"
                      ? "No hay productos con oferta."
                      : "No encontramos propuestas."
                  }
                />
              )}
            </div>
          )}
          {pagination && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-black/55">
              <span>
                Página {pagination.page} de {Math.max(1, pagination.pages)} · {pagination.total}{" "}
                productos
              </span>
              <div className="flex gap-2">
                <button
                  disabled={page <= 1 || productsQuery.isFetching}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                  className="border border-black/20 px-3 py-2 text-xs font-semibold text-black disabled:cursor-not-allowed disabled:opacity-35"
                >
                  Anterior
                </button>
                <button
                  disabled={page >= pagination.pages || productsQuery.isFetching}
                  onClick={() => setPage((current) => Math.min(pagination.pages, current + 1))}
                  className="border border-black/20 px-3 py-2 text-xs font-semibold text-black disabled:cursor-not-allowed disabled:opacity-35"
                >
                  Siguiente
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
