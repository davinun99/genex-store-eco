import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Session } from "@supabase/supabase-js";
import { CheckCircle2, Clock3, ExternalLink, PackageCheck, XCircle } from "lucide-react";
import {
  getAdminEcommerceOrders,
  updateEcommerceOrderStatus,
} from "@/integrations/inventario/ecommerce-api";
import { formatGs } from "@/lib/format";
import { CenteredMessage } from "./-shared";

export function OrdersDashboard({ session }: { session: Session }) {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState("todos");
  const ordersQuery = useQuery({
    queryKey: ["admin-orders"],
    queryFn: () => getAdminEcommerceOrders(session),
  });
  const statusMutation = useMutation({
    mutationFn: ({
      orderId,
      status,
    }: {
      orderId: string;
      status: "pendiente" | "verificado" | "rechazado";
    }) => updateEcommerceOrderStatus(session, orderId, status),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin-orders"] }),
  });
  const orders = ordersQuery.data ?? [];
  const filtered =
    statusFilter === "todos" ? orders : orders.filter((order) => order.status === statusFilter);
  const pending = orders.filter((order) => order.status === "pendiente").length;
  const verified = orders.filter((order) => order.status === "verificado").length;

  return (
    <section>
      <div className="mb-6">
        <p className="text-sm text-black/50">
          Revisá comprobantes y confirmá el estado de cada compra.
        </p>
        <h2 className="mt-1 font-display text-3xl font-bold tracking-tight">
          Verificación de pedidos
        </h2>
      </div>
      <div className="mb-7 grid gap-3 sm:grid-cols-3">
        <SummaryCard
          label="Pendientes"
          value={pending}
          icon={<Clock3 className="size-5" />}
          tone="bg-amber-50 text-amber-900"
        />
        <SummaryCard
          label="Verificados"
          value={verified}
          icon={<CheckCircle2 className="size-5" />}
          tone="bg-emerald-50 text-emerald-900"
        />
        <SummaryCard
          label="Total de pedidos"
          value={orders.length}
          icon={<PackageCheck className="size-5" />}
          tone="bg-white text-black"
        />
      </div>
      <div className="mb-4 flex gap-2 overflow-x-auto pb-1">
        {[
          ["todos", "Todos"],
          ["pendiente", "Pendientes"],
          ["verificado", "Verificados"],
          ["rechazado", "Rechazados"],
        ].map(([value, label]) => (
          <button
            key={value}
            onClick={() => setStatusFilter(value)}
            className={`shrink-0 border px-3 py-2 text-xs font-semibold ${statusFilter === value ? "border-black bg-black text-white" : "border-black/15 bg-white"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {ordersQuery.isLoading ? (
        <CenteredMessage message="Cargando pedidos…" />
      ) : ordersQuery.error ? (
        <CenteredMessage
          message={
            ordersQuery.error instanceof Error && ordersQuery.error.message.includes("JWT")
              ? "Tu sesión administrativa venció. Volvé a iniciar sesión."
              : "No se pudieron cargar los pedidos. Intentá nuevamente."
          }
        />
      ) : filtered.length === 0 ? (
        <CenteredMessage message="No hay pedidos en esta sección." />
      ) : (
        <div className="space-y-3">
          {filtered.map((order) => {
            const items = Array.isArray(order.items)
              ? (order.items as Array<Record<string, unknown>>)
              : [];
            return (
              <article key={order.id} className="border border-black/10 bg-white p-4 sm:p-5">
                <div className="grid gap-5 lg:grid-cols-[1fr_1.3fr_auto] lg:items-start">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-lg font-bold">#{order.order_number}</h3>
                      <StatusBadge status={order.status} />
                    </div>
                    <p className="mt-2 text-sm font-semibold">{order.customer_name}</p>
                    <p className="text-xs leading-5 text-black/50">
                      {order.customer_phone}
                      <br />
                      {order.customer_email}
                    </p>
                    {order.customer_address && (
                      <p className="mt-2 text-xs text-black/60">{order.customer_address}</p>
                    )}
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-black/40">
                      Productos
                    </p>
                    <ul className="mt-2 space-y-1.5 text-sm">
                      {items.map((item, index) => {
                        const quantity = Number(item.quantity ?? 1);
                        const unitPrice = Number(item.unit_price);
                        const originalUnitPrice = Number(item.original_unit_price);
                        const hasFinalPrice = Number.isFinite(unitPrice) && unitPrice >= 0;
                        const finalSubtotal = hasFinalPrice
                          ? unitPrice * quantity
                          : Number(item.subtotal ?? 0);
                        const hasDiscount =
                          hasFinalPrice &&
                          Number.isFinite(originalUnitPrice) &&
                          originalUnitPrice > unitPrice;

                        return (
                          <li key={index} className="flex justify-between gap-4">
                            <span>
                              {quantity}× {String(item.product_name ?? item.name ?? "Producto")}
                              {item.presentation_ml ? ` · ${String(item.presentation_ml)} ml` : ""}
                              {hasFinalPrice && (
                                <span className="mt-0.5 block text-xs text-black/45">
                                  {formatGs(unitPrice)} c/u
                                </span>
                              )}
                            </span>
                            <span className="shrink-0 text-right">
                              {hasDiscount && (
                                <span className="block text-xs text-black/40 line-through">
                                  {formatGs(originalUnitPrice * quantity)}
                                </span>
                              )}
                              <span
                                className={
                                  hasDiscount ? "font-semibold text-red-700" : "text-black/50"
                                }
                              >
                                {formatGs(finalSubtotal)}
                              </span>
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                    <div className="mt-3 flex items-center justify-between border-t border-black/10 pt-3 text-sm font-bold">
                      <span>Total</span>
                      <span>{formatGs(order.total_amount)}</span>
                    </div>
                    <p className="mt-2 text-xs text-black/45">
                      {new Date(order.created_at).toLocaleString("es-PY", {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}{" "}
                      · {order.payment_method}
                    </p>
                  </div>
                  <div className="flex min-w-40 flex-col gap-2">
                    {order.receipt_url ? (
                      <a
                        href={order.receipt_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center justify-center gap-2 border border-black px-3 py-2.5 text-xs font-semibold hover:bg-black hover:text-white"
                      >
                        <ExternalLink className="size-4" /> Ver comprobante
                      </a>
                    ) : (
                      <span className="border border-dashed border-black/20 px-3 py-2.5 text-center text-xs text-black/45">
                        Sin comprobante
                      </span>
                    )}
                    <button
                      disabled={statusMutation.isPending}
                      onClick={() =>
                        statusMutation.mutate({ orderId: order.id, status: "verificado" })
                      }
                      className="inline-flex items-center justify-center gap-2 bg-emerald-700 px-3 py-2.5 text-xs font-semibold text-white disabled:opacity-50"
                    >
                      <CheckCircle2 className="size-4" /> Verificar
                    </button>
                    <button
                      disabled={statusMutation.isPending}
                      onClick={() =>
                        statusMutation.mutate({ orderId: order.id, status: "rechazado" })
                      }
                      className="inline-flex items-center justify-center gap-2 border border-red-200 px-3 py-2.5 text-xs font-semibold text-red-700 disabled:opacity-50"
                    >
                      <XCircle className="size-4" /> Rechazar
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

function SummaryCard({
  label,
  value,
  icon,
  tone,
}: {
  label: string;
  value: number;
  icon: React.ReactNode;
  tone: string;
}) {
  return (
    <div className={`border border-black/10 p-5 ${tone}`}>
      <div className="flex items-center justify-between">
        {icon}
        <span className="font-display text-3xl font-bold">{value}</span>
      </div>
      <p className="mt-4 text-xs font-semibold uppercase tracking-wider">{label}</p>
    </div>
  );
}
function StatusBadge({ status }: { status: string }) {
  const style =
    status === "verificado"
      ? "bg-emerald-100 text-emerald-800"
      : status === "rechazado"
        ? "bg-red-100 text-red-800"
        : "bg-amber-100 text-amber-800";
  return (
    <span className={`px-2 py-1 text-[10px] font-bold uppercase tracking-wider ${style}`}>
      {status}
    </span>
  );
}
