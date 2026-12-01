import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Session } from "@supabase/supabase-js";
import { Search } from "lucide-react";
import {
  approveEcommerceDiscountProposals,
  getEcommerceDiscountProposals,
  type EcommerceDiscountProposal,
} from "@/integrations/inventario/ecommerce-api";
import { formatGs, roundPriceUpToThousand } from "@/lib/format";
import { PROMOTION } from "@/lib/promotion";
import { CenteredMessage } from "./-shared";

export function ProductDiscountManager({ session }: { session: Session }) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [notice, setNotice] = useState("");
  const productsQuery = useQuery({
    queryKey: ["admin-products-discounts", session.user.id, page, search.trim()],
    queryFn: () => getEcommerceDiscountProposals(session, { page, limit: 20, search }),
  });
  const proposals = productsQuery.data?.data ?? [];
  const pagination = productsQuery.data?.pagination;
  const pendingProposals = proposals.filter((proposal) => proposal.eligible);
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
    onSettled: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-products-discounts", session.user.id] }),
        queryClient.invalidateQueries({ queryKey: ["products"] }),
        queryClient.invalidateQueries({ queryKey: ["featured-products-by-discount"] }),
      ]);
    },
  });

  return (
    <section>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-3xl font-bold tracking-tight">
            Propuestas de descuento
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-black/55">
            Calculadas con hasta {PROMOTION.discountPercent}% OFF, redondeo a Gs. 1.000 y al menos
            10% de margen sobre el costo. Solo se publican cuando las aprobás.
          </p>
        </div>
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
          <label className="relative block w-full sm:w-72">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-black/40" />
            <input
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
                setNotice("");
              }}
              placeholder="Buscar producto o SKU…"
              className="h-11 w-full border border-black/15 bg-white pl-10 pr-3 text-sm outline-none focus:border-black"
            />
          </label>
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

      {notice && (
        <div className="mb-5 border border-green-700/20 bg-green-50 p-3 text-sm text-green-800">
          {notice}
        </div>
      )}
      {approveProposals.error && (
        <div className="mb-5 border border-destructive/25 bg-destructive/5 p-3 text-sm text-destructive">
          {approveProposals.error instanceof Error
            ? approveProposals.error.message
            : "No se pudieron aprobar las propuestas. Verificá tus permisos antes de volver a intentar."}
        </div>
      )}

      {productsQuery.isLoading ? (
        <CenteredMessage message="Cargando propuestas…" />
      ) : productsQuery.error ? (
        <CenteredMessage message="No se pudieron cargar las propuestas. Verificá tus permisos." />
      ) : (
        <div className="overflow-x-auto border border-black/10 bg-white">
          <table className="w-full min-w-[1080px] text-left text-sm">
            <thead className="border-b border-black/10 bg-black/[0.03] text-[10px] uppercase tracking-[0.16em] text-black/50">
              <tr>
                <th className="px-4 py-3">Producto</th>
                <th className="px-4 py-3">Costo</th>
                <th className="px-4 py-3">Precio lista</th>
                <th className="px-4 py-3">Propuesta</th>
                <th className="px-4 py-3">Descuento</th>
                <th className="px-4 py-3">Margen</th>
                <th className="px-4 py-3">Stock</th>
                <th className="px-4 py-3 text-right">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/10">
              {proposals.map((product: EcommerceDiscountProposal) => {
                const discountPercent = Math.min(
                  Number(product.proposed_discount_percent),
                  PROMOTION.discountPercent,
                );
                const proposedPrice = roundPriceUpToThousand(
                  Number(product.sale_price) * (1 - discountPercent / 100),
                );
                const purchasePrice = Number(product.purchase_price);
                const marginPercent =
                  purchasePrice > 0
                    ? ((proposedPrice - purchasePrice) / purchasePrice) * 100
                    : Number(product.margin_percent);
                const isPending =
                  approveProposals.isPending &&
                  approveProposals.variables?.some((item) => item.product_id === product.id);
                return (
                  <tr key={product.id}>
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
                    <td className="px-4 py-4">{formatGs(Number(product.purchase_price))}</td>
                    <td className="px-4 py-4">{formatGs(Number(product.sale_price))}</td>
                    <td className="px-4 py-4 font-semibold">{formatGs(proposedPrice)}</td>
                    <td className="px-4 py-4">{discountPercent.toFixed(0)}% OFF</td>
                    <td className="px-4 py-4">{marginPercent.toFixed(1)}%</td>
                    <td className="px-4 py-4">{Number(product.available_stock)}</td>
                    <td className="px-4 py-4 text-right">
                      {product.eligible ? (
                        <button
                          disabled={isPending || approveProposals.isPending}
                          onClick={() => {
                            setNotice("");
                            approveProposals.mutate([
                              {
                                product_id: product.id,
                                discount_percent: discountPercent,
                              },
                            ]);
                          }}
                          className="bg-black px-3 py-2 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-35"
                        >
                          {isPending ? "Publicando…" : "Aprobar"}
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
          {proposals.length === 0 && <CenteredMessage message="No encontramos propuestas." />}
        </div>
      )}
      {pagination && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-black/55">
          <span>
            Página {pagination.page} de {Math.max(1, pagination.pages)} · {pagination.total}{" "}
            propuestas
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
    </section>
  );
}
