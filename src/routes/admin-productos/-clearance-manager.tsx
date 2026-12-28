import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Session } from "@supabase/supabase-js";
import {
  applyEcommerceClearance,
  getEcommerceClearance,
  removeEcommerceClearance,
  type EcommerceClearanceProduct,
  type EcommerceClearancePreviewProduct,
} from "@/integrations/inventario/ecommerce-api";
import { formatGs } from "@/lib/format";
import { CenteredMessage } from "./-shared";

export function ClearanceManager({ session }: { session: Session }) {
  const queryClient = useQueryClient();
  const [categoryId, setCategoryId] = useState("");
  const [percent, setPercent] = useState("5");
  const [notice, setNotice] = useState("");
  const parsedPercent = Number(percent);
  const validPercent = Number.isFinite(parsedPercent) && parsedPercent >= 0;
  const category = categoryId || undefined;

  const currentQuery = useQuery({
    queryKey: ["ecommerce-clearance", session.user.id, category ?? "all"],
    queryFn: () => getEcommerceClearance(session, { categoryId: category, page: 1, limit: 100 }),
  });
  const previewQuery = useQuery({
    queryKey: ["ecommerce-clearance-preview", session.user.id, category ?? "all", parsedPercent],
    queryFn: () =>
      getEcommerceClearance(session, {
        categoryId: category,
        percent: parsedPercent,
        page: 1,
        limit: 100,
      }),
    enabled: validPercent,
  });
  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["ecommerce-clearance", session.user.id] }),
      queryClient.invalidateQueries({ queryKey: ["ecommerce-clearance-preview", session.user.id] }),
      queryClient.invalidateQueries({ queryKey: ["products"] }),
      queryClient.invalidateQueries({ queryKey: ["featured-products-by-discount"] }),
    ]);
  };
  const apply = useMutation({
    mutationFn: () => applyEcommerceClearance(session, parsedPercent, categoryId || null),
    onSuccess: ({ summary }) => {
      setNotice(
        `Liquidación aplicada: ${summary.applies} productos. ${summary.no_cost} sin costo y ${summary.no_discount} sin rebaja.`,
      );
    },
    onSettled: invalidate,
  });
  const remove = useMutation({
    mutationFn: () => removeEcommerceClearance(session, categoryId || null),
    onSuccess: ({ removed }) => setNotice(`Se quitó la liquidación de ${removed} productos.`),
    onSettled: invalidate,
  });

  const categories = currentQuery.data?.categories ?? previewQuery.data?.categories ?? [];
  const preview = previewQuery.data;
  const summary = preview?.summary;
  const previewItems = (preview?.data ?? []) as EcommerceClearancePreviewProduct[];
  const currentItems = (currentQuery.data?.data ?? []) as EcommerceClearanceProduct[];

  return (
    <section className="space-y-5">
      <div>
        <h3 className="font-display text-2xl font-bold tracking-tight">Liquidación de la tienda</h3>
        <p className="mt-1 max-w-3xl text-sm text-black/55">
          El precio se calcula desde el costo y queda fijo hasta volver a aplicar. Si un producto
          tiene una oferta más barata que el precio de liquidación, se mostrará antes de confirmar.
        </p>
      </div>

      <div className="grid gap-4 border border-black/10 bg-white p-4 sm:grid-cols-[minmax(220px,1fr)_160px_auto] sm:items-end">
        <label className="block text-xs font-semibold uppercase tracking-wider">
          Categoría
          <select
            value={categoryId}
            onChange={(event) => setCategoryId(event.target.value)}
            className="mt-2 h-11 w-full border border-black/20 bg-white px-3 text-sm font-normal normal-case tracking-normal"
          >
            <option value="">Todos los productos</option>
            {categories.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} ({item.total_products})
              </option>
            ))}
          </select>
        </label>
        <label className="block text-xs font-semibold uppercase tracking-wider">
          Ganancia sobre costo (%)
          <input
            type="number"
            min="0"
            step="0.1"
            value={percent}
            onChange={(event) => setPercent(event.target.value)}
            className="mt-2 h-11 w-full border border-black/20 px-3 text-sm font-normal normal-case tracking-normal"
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button
            disabled={
              !validPercent || !summary?.applies || apply.isPending || previewQuery.isFetching
            }
            onClick={() => {
              const warning = summary?.price_goes_up
                ? `\n\nAviso: ${summary.price_goes_up} productos tienen hoy una oferta más barata y su precio subiría.`
                : "";
              if (
                !window.confirm(
                  `¿Aplicar liquidación al ${percent}% sobre el costo a ${summary?.applies ?? 0} productos?${warning}`,
                )
              )
                return;
              setNotice("");
              apply.mutate();
            }}
            className="h-11 bg-black px-4 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-35"
          >
            {apply.isPending ? "Aplicando…" : "Aplicar liquidación"}
          </button>
          <button
            disabled={remove.isPending || !currentQuery.data?.pagination.total}
            onClick={() => {
              if (
                !window.confirm(
                  `¿Quitar la liquidación de los productos${categoryId ? " de esta categoría" : " de toda la tienda"}?`,
                )
              )
                return;
              setNotice("");
              remove.mutate();
            }}
            className="h-11 border border-black/20 px-4 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-35"
          >
            {remove.isPending ? "Quitando…" : "Quitar liquidación"}
          </button>
        </div>
      </div>

      {notice && (
        <div className="border border-green-700/20 bg-green-50 p-3 text-sm text-green-800">
          {notice}
        </div>
      )}
      {(apply.error || remove.error || currentQuery.error || previewQuery.error) && (
        <div className="border border-destructive/25 bg-destructive/5 p-3 text-sm text-destructive">
          {(apply.error ?? remove.error ?? currentQuery.error ?? previewQuery.error)?.message ??
            "No se pudo completar la operación."}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-4">
        {[
          ["Productos", summary?.total],
          ["Se aplicaría", summary?.applies],
          ["Sin costo", summary?.no_cost],
          ["Precio subiría", summary?.price_goes_up],
        ].map(([label, value]) => (
          <div key={String(label)} className="border border-black/10 bg-white p-4">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-black/45">
              {label}
            </p>
            <p className="mt-1 text-2xl font-bold">
              {previewQuery.isLoading ? "…" : (value ?? "—")}
            </p>
          </div>
        ))}
      </div>
      {!!summary?.price_goes_up && (
        <p className="border border-amber-500/30 bg-amber-50 p-3 text-sm text-amber-900">
          Hay {summary.price_goes_up} productos con una oferta actual más barata que el precio
          propuesto de liquidación.
        </p>
      )}

      <div className="overflow-x-auto border border-black/10 bg-white">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="border-b border-black/10 bg-black/[0.03] text-[10px] uppercase tracking-[0.16em] text-black/50">
            <tr>
              <th className="px-4 py-3">Producto</th>
              <th className="px-4 py-3">Precio normal</th>
              <th className="px-4 py-3">Oferta actual</th>
              <th className="px-4 py-3">Precio liquidación</th>
              <th className="px-4 py-3">Estado</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-black/10">
            {previewQuery.isLoading ? (
              <tr>
                <td colSpan={5}>
                  <CenteredMessage message="Calculando vista previa…" />
                </td>
              </tr>
            ) : (
              previewItems.map((item) => (
                <tr key={item.id}>
                  <td className="px-4 py-3 font-semibold">{item.name}</td>
                  <td className="px-4 py-3">{formatGs(Number(item.sale_price))}</td>
                  <td className="px-4 py-3">{formatGs(Number(item.current_price))}</td>
                  <td className="px-4 py-3 font-semibold">
                    {item.new_price == null ? "—" : formatGs(Number(item.new_price))}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={
                        item.price_goes_up
                          ? "text-amber-800"
                          : item.status === "aplica"
                            ? "text-green-700"
                            : "text-black/45"
                      }
                    >
                      {item.price_goes_up
                        ? "Sube el precio"
                        : item.status === "sin_costo"
                          ? "Sin costo"
                          : item.status === "sin_rebaja"
                            ? "Sin rebaja"
                            : "Aplica"}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        {!previewQuery.isLoading && previewItems.length === 0 && (
          <CenteredMessage message="No hay productos para mostrar en esta selección." />
        )}
        {preview?.pagination && (
          <p className="border-t border-black/10 px-4 py-3 text-xs text-black/50">
            Mostrando hasta 100 de {preview.pagination.total} productos de la selección.
          </p>
        )}
      </div>

      <div className="text-xs text-black/50">
        Actualmente en liquidación:{" "}
        {currentQuery.isLoading ? "cargando…" : (currentQuery.data?.pagination.total ?? 0)}{" "}
        productos en esta selección.
      </div>
      <div className="overflow-x-auto border border-black/10 bg-white">
        <div className="border-b border-black/10 px-4 py-3">
          <h4 className="text-sm font-semibold">Productos actualmente en liquidación</h4>
        </div>
        <table className="w-full min-w-[680px] text-left text-sm">
          <thead className="border-b border-black/10 bg-black/[0.03] text-[10px] uppercase tracking-[0.16em] text-black/50">
            <tr>
              <th className="px-4 py-3">Producto</th>
              <th className="px-4 py-3">Costo</th>
              <th className="px-4 py-3">Precio normal</th>
              <th className="px-4 py-3">Precio liquidación</th>
              <th className="px-4 py-3">Ganancia</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-black/10">
            {currentItems.map((item) => (
              <tr key={item.id}>
                <td className="px-4 py-3">
                  <span className="font-semibold">{item.name}</span>
                  <span className="ml-2 text-xs text-black/45">{item.sku}</span>
                </td>
                <td className="px-4 py-3">{formatGs(Number(item.purchase_price))}</td>
                <td className="px-4 py-3">{formatGs(Number(item.sale_price))}</td>
                <td className="px-4 py-3 font-semibold">
                  {formatGs(Number(item.clearance_price))}
                </td>
                <td className="px-4 py-3">{Number(item.clearance_percent)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!currentQuery.isLoading && currentItems.length === 0 && (
          <CenteredMessage message="No hay productos en liquidación en esta selección." />
        )}
        {!!currentQuery.data?.pagination.total &&
          currentQuery.data.pagination.total > currentItems.length && (
            <p className="border-t border-black/10 px-4 py-3 text-xs text-black/50">
              Mostrando {currentItems.length} de {currentQuery.data.pagination.total} productos.
            </p>
          )}
      </div>
    </section>
  );
}
