import { createFileRoute, Link } from "@tanstack/react-router";
import { zodValidator } from "@tanstack/zod-adapter";
import { useEffect, useState } from "react";
import { z } from "zod";
import { Header } from "@/components/header";
import { StoreSpinner } from "@/components/store-feedback";
import {
  getTiendyOrder,
  getTiendyStore,
  startTiendyCardPayment,
  uploadTiendyProof,
  type TiendyOrder,
  type TiendyStore,
} from "@/integrations/tiendy/storefront";
import { STORE } from "@/lib/store-config";
import { formatGs } from "@/lib/format";
import { CheckCircle2, CircleAlert, Home, MessageCircle, Upload } from "lucide-react";

const searchSchema = z.object({
  order: z.string().optional().default(""),
  status: z.enum(["success", "cancelled"]).optional(),
});

type SavedOrderInfo = {
  total?: number;
  currency?: string;
  paymentLabel?: string;
  paymentOption?: {
    name?: string;
    instructions?: string | null;
    accounts?: Array<{
      label?: string;
      bank?: string;
      holder?: string;
      accountNumber?: string;
      ruc?: string;
      alias?: string;
      aliasType?: string;
    }>;
  } | null;
};

export const Route = createFileRoute("/pago/retorno")({
  validateSearch: zodValidator(searchSchema),
  head: () => ({ meta: [{ title: `Estado del pedido — ${STORE.name}` }] }),
  component: PaymentReturn,
});

function PaymentReturn() {
  const { order: token, status: returnStatus } = Route.useSearch();
  const [order, setOrder] = useState<TiendyOrder | null>(null);
  const [store, setStore] = useState<TiendyStore | null>(null);
  const [savedInfo, setSavedInfo] = useState<SavedOrderInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [proofUploaded, setProofUploaded] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function refreshOrder(showSpinner = false) {
    if (!token) {
      setErrorMessage("No encontramos el identificador del pedido en el enlace de retorno.");
      setLoading(false);
      return;
    }
    if (showSpinner) setRefreshing(true);
    try {
      const result = await getTiendyOrder(token);
      setOrder(result);
      setErrorMessage(null);
      if (result.paymentStatus === "PAGADO") {
        setNotice(null);
        try {
          sessionStorage.removeItem(`tiendy_payment_error_${token}`);
          sessionStorage.removeItem(`tiendy_proof_error_${token}`);
        } catch {
          // La confirmación del pago no depende del almacenamiento local.
        }
      }
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "No pudimos consultar el estado del pedido.",
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(`tiendy_order_${token}`);
      if (saved) setSavedInfo(JSON.parse(saved) as SavedOrderInfo);
      setProofUploaded(sessionStorage.getItem(`tiendy_proof_uploaded_${token}`) === "true");
      const uploadError = sessionStorage.getItem(`tiendy_proof_error_${token}`);
      if (uploadError) setNotice(uploadError);
      const paymentError = sessionStorage.getItem(`tiendy_payment_error_${token}`);
      if (paymentError) setNotice(paymentError);
    } catch {
      // El estado real del pedido se consulta directamente con Tiendy.
    }
    void refreshOrder();
    void getTiendyStore()
      .then(setStore)
      .catch(() => {
        // Si no carga el método de pago, la confirmación del pedido sigue disponible.
      });
    // Solo debe consultar al cargar o cuando cambia el token.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const isPaid = order?.paymentStatus === "PAGADO";
  const isCardOrder = order?.payment?.gateway === "stripe" || order?.payment?.method === "TARJETA";
  const hasProof = proofUploaded || order?.proof?.uploaded === true;
  const paymentDetails =
    savedInfo?.paymentOption ??
    store?.paymentOptions.find((option) => option.id === order?.payment?.customPaymentMethodId)
      ?.manual ??
    null;

  async function retryCardPayment() {
    if (!token) return;
    setRefreshing(true);
    setErrorMessage(null);
    try {
      const payment = await startTiendyCardPayment(token, `${window.location.origin}/pago/retorno`);
      try {
        sessionStorage.removeItem(`tiendy_payment_error_${token}`);
      } catch {
        // Reintentar no depende de sessionStorage.
      }
      window.location.assign(payment.url);
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "No pudimos reiniciar el pago con tarjeta.",
      );
      setRefreshing(false);
    }
  }

  async function submitProof(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || !file) return;
    if (
      !["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"].includes(file.type)
    ) {
      setErrorMessage("El comprobante debe ser JPG, PNG, WEBP, GIF o PDF.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setErrorMessage("El comprobante no puede superar 10 MB.");
      return;
    }
    setUploading(true);
    setErrorMessage(null);
    try {
      await uploadTiendyProof(token, file);
      setProofUploaded(true);
      setNotice("Comprobante adjuntado al pedido.");
      try {
        sessionStorage.setItem(`tiendy_proof_uploaded_${token}`, "true");
        sessionStorage.removeItem(`tiendy_proof_error_${token}`);
      } catch {
        // El servidor ya recibió el comprobante.
      }
      setFile(null);
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "No pudimos adjuntar el comprobante.",
      );
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="min-h-screen bg-background">
      <Header />
      <main className="mx-auto max-w-2xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="rounded-2xl border border-border bg-[var(--color-surface)] p-6 sm:p-8">
          <div
            className={`mx-auto inline-flex size-16 items-center justify-center rounded-full ${isPaid ? "bg-green-100" : "bg-[var(--color-brand)]/30"}`}
          >
            {isPaid ? (
              <CheckCircle2 className="size-9 text-green-700" />
            ) : (
              <CircleAlert className="size-9 text-[var(--color-ink)]" />
            )}
          </div>
          <h1 className="mt-6 text-center font-display text-3xl font-bold sm:text-4xl">
            {loading ? "Consultando tu pedido" : isPaid ? "Pago confirmado" : "Pedido registrado"}
          </h1>
          <p className="mt-2 text-center text-sm text-muted-foreground">
            {token ? (
              <>
                Referencia:{" "}
                <span className="font-mono font-semibold text-foreground">
                  {order?.id ?? token}
                </span>
              </>
            ) : (
              "No se recibió la referencia del pedido."
            )}
          </p>

          {loading && (
            <div className="mt-8 flex justify-center">
              <StoreSpinner />
            </div>
          )}
          {!loading && order && (
            <>
              <p className="mx-auto mt-6 max-w-md text-center text-sm text-muted-foreground">
                {isPaid
                  ? "Tiendy confirmó el pago. Guardá la referencia para consultar tu pedido."
                  : isCardOrder && returnStatus === "cancelled"
                    ? "El pago con tarjeta no se completó. Podés volver a intentarlo cuando quieras."
                    : isCardOrder
                      ? "El pedido está pendiente del pago con tarjeta. Podés iniciar el pago desde esta página."
                      : "El pedido quedó pendiente de pago. Realizá la transferencia y adjuntá el comprobante."}
              </p>
              <div className="mt-6 flex items-center justify-between border-y border-border py-4 text-sm">
                <span className="text-muted-foreground">Estado del pago</span>
                <span className="font-semibold">{order.paymentStatus ?? "PENDIENTE"}</span>
              </div>
              {(typeof order.total === "number" || typeof savedInfo?.total === "number") && (
                <div className="flex items-center justify-between border-b border-border py-4">
                  <span className="text-sm text-muted-foreground">Total del pedido</span>
                  <span className="font-display text-xl font-bold">
                    {formatGs(order.total ?? savedInfo?.total ?? 0)}
                  </span>
                </div>
              )}

              {paymentDetails && !isCardOrder && (
                <section className="mt-6 rounded-xl border border-border p-4">
                  <h2 className="font-semibold">
                    {paymentDetails.name ?? savedInfo?.paymentLabel ?? "Datos para pagar"}
                  </h2>
                  {paymentDetails.instructions && (
                    <p className="mt-1 text-sm text-muted-foreground">
                      {paymentDetails.instructions}
                    </p>
                  )}
                  {paymentDetails.accounts?.map((account, index) => (
                    <div
                      key={`${account.accountNumber ?? account.alias ?? account.label}-${index}`}
                      className="mt-3 border-t border-border pt-3 text-sm"
                    >
                      <div className="font-semibold">
                        {account.label ?? account.bank ?? "Cuenta para transferencia"}
                      </div>
                      {account.bank && <div className="text-muted-foreground">{account.bank}</div>}
                      {account.holder && <div className="mt-1">Titular: {account.holder}</div>}
                      {account.accountNumber && (
                        <div>
                          Cuenta: <span className="font-mono">{account.accountNumber}</span>
                        </div>
                      )}
                      {account.ruc && (
                        <div>
                          RUC: <span className="font-mono">{account.ruc}</span>
                        </div>
                      )}
                      {account.alias && (
                        <div>
                          Alias {account.aliasType ? `(${account.aliasType})` : ""}:{" "}
                          <span className="font-mono">{account.alias}</span>
                        </div>
                      )}
                    </div>
                  ))}
                </section>
              )}

              {!isPaid && !isCardOrder && order.proof?.requested && !hasProof && (
                <form onSubmit={submitProof} className="mt-6 rounded-xl border border-border p-4">
                  <h2 className="font-semibold">Adjuntar comprobante</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Podés subir JPG, PNG, WEBP, GIF o PDF de hasta 10 MB.
                  </p>
                  <label className="mt-3 flex cursor-pointer items-center gap-3 rounded-lg border border-dashed border-border p-3 text-sm">
                    <Upload className="size-4 shrink-0" />
                    <span className="min-w-0 truncate">{file?.name ?? "Elegir archivo"}</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif,application/pdf"
                      className="hidden"
                      onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={!file || uploading}
                    className="mt-3 w-full rounded-full border border-border py-2.5 text-sm font-semibold disabled:opacity-50"
                  >
                    {uploading ? "Adjuntando…" : "Subir comprobante"}
                  </button>
                </form>
              )}

              {isCardOrder && !isPaid && (
                <button
                  type="button"
                  disabled={refreshing}
                  onClick={() => void retryCardPayment()}
                  className="mt-6 w-full rounded-full bg-[var(--color-primary)] py-3 text-sm font-semibold text-[var(--color-primary-foreground)] disabled:opacity-60"
                >
                  {refreshing ? "Abriendo pago…" : "Reintentar pago con tarjeta"}
                </button>
              )}
            </>
          )}

          {(errorMessage || notice) && (
            <div
              className={`mt-5 rounded-lg border p-3 text-sm ${errorMessage ? "border-destructive/30 bg-destructive/5 text-destructive" : "border-green-700/20 bg-green-50 text-green-800"}`}
            >
              {errorMessage ?? notice}
            </div>
          )}
          {!loading && token && (
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void refreshOrder(true)}
              className="mt-4 w-full rounded-full border border-border py-2.5 text-sm font-semibold disabled:opacity-50"
            >
              {refreshing ? "Actualizando…" : "Actualizar estado del pago"}
            </button>
          )}

          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link
              to="/"
              replace
              className="inline-flex items-center gap-2 rounded-full bg-[var(--color-primary)] px-5 py-3 text-sm font-semibold text-[var(--color-primary-foreground)]"
            >
              <Home className="size-4" /> Volver al inicio
            </Link>
            {token && (
              <a
                href={`https://wa.me/${STORE.whatsapp}?text=${encodeURIComponent(`Hola, consulto por mi pedido de Tiendy ${order?.id ?? token}.`)}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-full border border-border px-5 py-3 text-sm font-semibold"
              >
                <MessageCircle className="size-4" /> Consultar por WhatsApp
              </a>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
