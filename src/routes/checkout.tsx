import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { z } from "zod";
import { Header } from "@/components/header";
import { StoreSpinner } from "@/components/store-feedback";
import { friendlyErrorMessage } from "@/lib/store-errors";
import { useCart } from "@/contexts/cart-context";
import { formatGs } from "@/lib/format";
import { getCartItemKey } from "@/lib/cart-item";
import { BANK_ACCOUNTS, QUICK_ALIAS, STORE } from "@/lib/store-config";
import {
  createEcommerceOrder,
  sendEcommerceOrderEmails,
  uploadOrderReceipt,
} from "@/integrations/inventario/ecommerce-api";
import { inventario } from "@/integrations/inventario/client";
import { signInWithGoogle } from "@/integrations/inventario/auth";
import {
  ArrowLeft,
  Building2,
  Copy,
  Upload,
  CheckCircle2,
  MessageCircle,
  MapPin,
  Store as StoreIcon,
  Truck,
} from "lucide-react";

export const Route = createFileRoute("/checkout")({
  head: () => ({
    meta: [{ title: `Finalizar pedido — ${STORE.name}` }],
  }),
  component: Checkout,
});

const checkoutSchema = z
  .object({
    name: z.string().trim().min(2, "Ingresá tu nombre completo").max(120),
    email: z.string().trim().email("Correo electrónico inválido").max(160),
    phone: z.string().trim().min(6, "Teléfono inválido").max(40),
    address: z.string().trim().max(300).optional(),
    notes: z.string().trim().max(500).optional(),
    fulfillmentMethod: z.enum(["pickup", "delivery"]),
    paymentMethod: z.enum(["continental", "tufinancia", "alias-telefono", "alias-cedula"]),
  })
  .superRefine((data, ctx) => {
    if (data.fulfillmentMethod === "delivery" && (!data.address || data.address.length < 5)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["address"],
        message: "Ingresá una dirección o referencia para el delivery",
      });
    }
  });

function Checkout() {
  const { items, totalAmount, clear } = useCart();
  const navigate = useNavigate();
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [whatsAppFallbackUrl, setWhatsAppFallbackUrl] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [fulfillmentMethod, setFulfillmentMethod] = useState<"pickup" | "delivery">("pickup");
  const [accountName, setAccountName] = useState("");
  const [accountEmail, setAccountEmail] = useState("");
  const [accountSignedIn, setAccountSignedIn] = useState(false);

  useEffect(() => {
    void inventario.auth.getSession().then(({ data }) => {
      setAccountSignedIn(Boolean(data.session));
    });
    void inventario.auth.getUser().then(({ data }) => {
      const user = data.user;
      if (!user) return;
      setAccountEmail(user.email ?? "");
      setAccountName(String(user.user_metadata.full_name ?? user.user_metadata.name ?? ""));
    });
    const { data } = inventario.auth.onAuthStateChange((_event, session) => {
      setAccountSignedIn(Boolean(session));
      if (session?.user) {
        setAccountEmail(session.user.email ?? "");
        setAccountName(
          String(session.user.user_metadata.full_name ?? session.user.user_metadata.name ?? ""),
        );
      }
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const signInForOrderHistory = async () => {
    try {
      await signInWithGoogle("/checkout");
    } catch (err) {
      window.alert(err instanceof Error ? err.message : "No pudimos iniciar sesión con Google.");
    }
  };

  const copy = (v: string) => {
    navigator.clipboard?.writeText(v);
    setCopied(v);
    setTimeout(() => setCopied(null), 1500);
  };

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrorMsg(null);
    setWhatsAppFallbackUrl(null);
    if (items.length === 0) {
      setErrorMsg("Tu carrito está vacío.");
      return;
    }
    if (file && !["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(file.type)) {
      setErrorMsg("El comprobante debe ser JPG, PNG, WEBP o PDF.");
      return;
    }
    if (file && file.size > 5 * 1024 * 1024) {
      setErrorMsg("El comprobante no puede superar 5 MB.");
      return;
    }

    const formData = new FormData(e.currentTarget);
    const parsed = checkoutSchema.safeParse({
      name: formData.get("name"),
      email: formData.get("email"),
      phone: formData.get("phone"),
      address: formData.get("address") || undefined,
      notes: formData.get("notes") || undefined,
      fulfillmentMethod: formData.get("fulfillmentMethod"),
      paymentMethod: formData.get("paymentMethod"),
    });
    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message ?? "Revisá los datos del formulario.");
      return;
    }

    setSubmitting(true);
    let orderFallbackUrl: string | null = null;
    try {
      const receiptPath = file
        ? await uploadOrderReceipt(file).catch((error: unknown) => {
            const detail = error instanceof Error ? error.message : "";
            throw new Error(`No pudimos subir el comprobante: ${detail}`);
          })
        : undefined;
      const { data: sessionData } = await inventario.auth.getSession();

      orderFallbackUrl = `https://wa.me/${STORE.whatsapp}?text=${encodeURIComponent(
        `¡Hola! Tuve un problema al registrar mi pedido en ${STORE.name}.${file ? " El comprobante se subió correctamente." : ""}\n\n` +
          `Nombre: ${parsed.data.name}\n` +
          `Teléfono: ${parsed.data.phone}\n` +
          `Correo electrónico: ${parsed.data.email}\n` +
          `Entrega: ${parsed.data.fulfillmentMethod === "delivery" ? "Delivery" : "Retiro en tienda"}\n` +
          (parsed.data.address ? `Dirección: ${parsed.data.address}\n` : "") +
          `Total: ${formatGs(totalAmount)}\n\n` +
          `Productos:\n${items.map((i) => `• ${i.quantity}x ${i.name}${i.variantName ? ` (${i.variantName})` : ""}${i.sizeMl ? ` (${i.sizeMl} ml)` : ""}`).join("\n")}\n\n` +
          (file
            ? "Voy a adjuntar nuevamente el comprobante en este chat."
            : "No adjunté comprobante."),
      )}`;

      const order = await createEcommerceOrder(
        {
          customer_name: parsed.data.name,
          customer_email: parsed.data.email,
          customer_phone: parsed.data.phone,
          customer_address:
            parsed.data.fulfillmentMethod === "delivery" ? (parsed.data.address ?? null) : null,
          customer_notes: [
            `Medio de transferencia: ${parsed.data.paymentMethod}`,
            `Modalidad de entrega: ${parsed.data.fulfillmentMethod === "delivery" ? "Delivery" : "Retiro en tienda"}`,
            parsed.data.notes,
          ]
            .filter(Boolean)
            .join("\n"),
          payment_method: "transferencia",
          ...(receiptPath ? { receipt_path: receiptPath } : {}),
          idempotency_key: crypto.randomUUID(),
          items: items.map((i) => ({
            product_id: i.id,
            ...(i.variantId ? { variant_id: i.variantId } : {}),
            ...(i.sizeMl ? { presentation_ml: i.sizeMl } : {}),
            quantity: i.quantity,
            unit_price: i.price,
            ...(i.originalPrice ? { original_unit_price: i.originalPrice } : {}),
            promotion: "PRODUCT_DISCOUNT",
          })),
        },
        sessionData.session ?? undefined,
      ).catch((error: unknown) => {
        const detail = error instanceof Error ? error.message : "";
        throw new Error(`No pudimos registrar el pedido: ${detail}`);
      });

      if (order.id) {
        // El endpoint de correo puede estar desplegándose; no invalida la compra.
        await sendEcommerceOrderEmails(order.id).catch((emailError: unknown) => {
          console.warn("No se pudieron enviar los correos del pedido:", emailError);
        });
      }

      try {
        sessionStorage.setItem(
          `genex_order_${order.order_number}`,
          JSON.stringify({
            customer_name: parsed.data.name,
            customer_email: parsed.data.email,
            items: items.map((item) => ({
              name: item.name,
              variant_name: item.variantName,
              quantity: item.quantity,
              unit_price: item.price,
              presentation_ml: item.sizeMl,
            })),
            total_amount: totalAmount,
            payment_method: "Transferencia",
            receipt_uploaded: Boolean(receiptPath),
            created_at: new Date().toISOString(),
          }),
        );
      } catch {
        // La confirmación no depende del almacenamiento local.
      }

      clear();
      navigate({ to: "/gracias/$orderNumber", params: { orderNumber: order.order_number } });
    } catch (err: unknown) {
      const detail = err instanceof Error ? err.message : "";
      if (detail.includes("subir el comprobante")) {
        setErrorMsg("No pudimos subir tu comprobante. Revisá tu conexión y volvé a seleccionarlo.");
      } else if (detail.includes("registrar el pedido")) {
        setErrorMsg(
          "El comprobante se subió, pero tuvimos un problema al registrar el pedido. Continuá por WhatsApp para que podamos procesarlo.",
        );
        setWhatsAppFallbackUrl(orderFallbackUrl);
      } else {
        setErrorMsg(friendlyErrorMessage(err));
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-background">
      <Header />
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        <Link
          to="/"
          replace
          className="mb-6 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" /> Seguir comprando
        </Link>
        <h1 className="font-display text-3xl font-bold sm:text-4xl">Finalizar pedido</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Transferí el importe, adjuntá el comprobante y nosotros confirmamos.
        </p>

        {items.length === 0 ? (
          <div className="mt-10 rounded-2xl border border-border bg-[var(--color-surface)] p-10 text-center">
            <p className="text-sm text-muted-foreground">Tu carrito está vacío.</p>
            <Link
              to="/"
              replace
              className="mt-4 inline-flex rounded-full bg-[var(--color-primary)] px-5 py-2.5 text-sm font-semibold text-[var(--color-primary-foreground)]"
            >
              Ver catálogo
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-8 grid gap-8 lg:grid-cols-[1fr_400px]">
            {/* Left: form */}
            <div className="space-y-6">
              {/* Datos */}
              <section className="rounded-2xl border border-border bg-[var(--color-surface)] p-6">
                <h2 className="font-display text-lg font-bold">1. Tus datos</h2>
                {!accountSignedIn && (
                  <p className="mt-2 text-sm text-muted-foreground">
                    <button
                      type="button"
                      onClick={() => void signInForOrderHistory()}
                      className="font-semibold text-foreground underline underline-offset-4"
                    >
                      Ingresá con Google
                    </button>{" "}
                    para guardar esta compra en tu historial.
                  </p>
                )}
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <Field
                    label="Nombre completo *"
                    name="name"
                    required
                    maxLength={120}
                    value={accountName}
                    onChange={(event) => setAccountName(event.target.value)}
                  />
                  <Field
                    label="Correo electrónico *"
                    name="email"
                    type="email"
                    required
                    maxLength={160}
                    value={accountEmail}
                    onChange={(event) => setAccountEmail(event.target.value)}
                  />
                  <Field label="Teléfono / WhatsApp *" name="phone" required maxLength={40} />
                  <div className="sm:col-span-2">
                    <div className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                      ¿Cómo querés recibir tu pedido? *
                    </div>
                    <div className="mt-2 grid gap-3 sm:grid-cols-2">
                      <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border p-4 transition has-[:checked]:border-[var(--color-primary)] has-[:checked]:bg-[var(--color-surface-strong)]">
                        <input
                          type="radio"
                          name="fulfillmentMethod"
                          value="pickup"
                          checked={fulfillmentMethod === "pickup"}
                          onChange={() => setFulfillmentMethod("pickup")}
                          className="mt-1 size-4 accent-[var(--color-primary)]"
                        />
                        <div>
                          <div className="flex items-center gap-2 font-semibold">
                            <StoreIcon className="size-4" /> Retiro en tienda
                          </div>
                          <p className="mt-1 text-xs text-muted-foreground">
                            Coordinamos con vos cuando el pedido esté listo.
                          </p>
                        </div>
                      </label>
                      <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border p-4 transition has-[:checked]:border-[var(--color-primary)] has-[:checked]:bg-[var(--color-surface-strong)]">
                        <input
                          type="radio"
                          name="fulfillmentMethod"
                          value="delivery"
                          checked={fulfillmentMethod === "delivery"}
                          onChange={() => setFulfillmentMethod("delivery")}
                          className="mt-1 size-4 accent-[var(--color-primary)]"
                        />
                        <div>
                          <div className="flex items-center gap-2 font-semibold">
                            <Truck className="size-4" /> Delivery
                          </div>
                          <p className="mt-1 text-xs text-muted-foreground">
                            El costo se confirma según tu ubicación.
                          </p>
                        </div>
                      </label>
                    </div>
                  </div>
                  {fulfillmentMethod === "delivery" && (
                    <div className="sm:col-span-2">
                      <Field
                        label="Dirección o referencia para el delivery *"
                        name="address"
                        required
                        maxLength={300}
                        placeholder="Barrio, calle, número o referencia"
                      />
                      <div className="mt-3 flex gap-2 rounded-lg border border-[var(--color-primary)]/30 bg-[var(--color-primary)]/5 p-3 text-xs text-muted-foreground">
                        <MapPin className="mt-0.5 size-4 shrink-0 text-[var(--color-primary)]" />
                        <p>
                          Después de confirmar el pedido, mandanos tu ubicación exacta por WhatsApp.
                          El precio del delivery está sujeto a la zona de entrega y se confirma
                          antes del envío.
                        </p>
                      </div>
                    </div>
                  )}
                  <div className="sm:col-span-2">
                    <label className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                      Notas (opcional)
                    </label>
                    <textarea name="notes" maxLength={500} rows={3} className={inputCls} />
                  </div>
                </div>
              </section>

              {/* Pago */}
              <section className="rounded-2xl border border-border bg-[var(--color-surface)] p-6">
                <h2 className="font-display text-lg font-bold">2. Elegí dónde transferir</h2>
                <div className="mt-4 space-y-3">
                  {BANK_ACCOUNTS.map((acc, idx) => {
                    const id = idx === 0 ? "continental" : "tufinancia";
                    return (
                      <label
                        key={acc.number}
                        className="flex cursor-pointer items-start gap-3 rounded-xl border border-border p-4 transition has-[:checked]:border-[var(--color-primary)] has-[:checked]:bg-[var(--color-surface-strong)]"
                      >
                        <input
                          type="radio"
                          name="paymentMethod"
                          value={id}
                          defaultChecked={idx === 0}
                          className="mt-1 size-4 accent-[var(--color-primary)]"
                        />
                        <div className="flex-1">
                          <div className="flex items-center gap-2 font-semibold">
                            <Building2 className="size-4" /> {acc.entity}
                          </div>
                          <div className="mt-2 grid gap-1 text-sm text-muted-foreground sm:grid-cols-2">
                            <div>
                              <div className="text-[11px] uppercase tracking-widest">Cuenta</div>
                              <div className="flex items-center gap-2 font-mono text-foreground">
                                {acc.number}
                                <button
                                  type="button"
                                  onClick={() => copy(acc.number)}
                                  className="rounded p-1 hover:bg-[var(--color-surface)]"
                                  aria-label="Copiar"
                                >
                                  {copied === acc.number ? (
                                    <CheckCircle2 className="size-3.5 text-green-600" />
                                  ) : (
                                    <Copy className="size-3.5" />
                                  )}
                                </button>
                              </div>
                            </div>
                            <div>
                              <div className="text-[11px] uppercase tracking-widest">Titular</div>
                              <div className="text-foreground">{acc.holder}</div>
                              <div>{acc.document}</div>
                            </div>
                          </div>
                        </div>
                      </label>
                    );
                  })}

                  <div className="rounded-xl border border-dashed border-border p-4">
                    <div className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                      Cuentas rápidas (alias)
                    </div>
                    <div className="mt-2 grid gap-3 sm:grid-cols-2">
                      {QUICK_ALIAS.map((a, idx) => {
                        const id = idx === 0 ? "alias-telefono" : "alias-cedula";
                        return (
                          <label
                            key={a.value}
                            className="flex cursor-pointer items-start gap-2 rounded-lg border border-border bg-[var(--color-surface)] p-3 transition has-[:checked]:border-[var(--color-primary)]"
                          >
                            <input
                              type="radio"
                              name="paymentMethod"
                              value={id}
                              className="mt-1 size-4 accent-[var(--color-primary)]"
                            />
                            <div className="flex-1">
                              <div className="text-xs uppercase tracking-widest text-muted-foreground">
                                {a.label}
                              </div>
                              <div className="mt-1 text-sm font-semibold text-foreground">
                                {a.name}
                              </div>
                              <div className="flex items-center gap-2 font-mono text-sm font-semibold">
                                {a.value}
                                <button
                                  type="button"
                                  onClick={() => copy(a.value)}
                                  className="rounded p-1 hover:bg-[var(--color-surface-strong)]"
                                  aria-label="Copiar"
                                >
                                  {copied === a.value ? (
                                    <CheckCircle2 className="size-3.5 text-green-600" />
                                  ) : (
                                    <Copy className="size-3.5" />
                                  )}
                                </button>
                              </div>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </section>

              {/* Comprobante */}
              <section className="rounded-2xl border border-border bg-[var(--color-surface)] p-6">
                <h2 className="font-display text-lg font-bold">3. Comprobante (opcional)</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Podés adjuntar una captura o PDF de hasta 5 MB, ahora o después.
                </p>
                <label className="mt-4 flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-border p-8 text-center transition hover:border-[var(--color-primary)] hover:bg-[var(--color-surface-strong)]">
                  <Upload className="size-6 text-muted-foreground" />
                  {file ? (
                    <div className="text-sm">
                      <div className="font-semibold">{file.name}</div>
                      <div className="text-xs text-muted-foreground">
                        {(file.size / 1024).toFixed(1)} KB · Hacé clic para cambiar
                      </div>
                    </div>
                  ) : (
                    <div className="text-sm">
                      <div className="font-semibold">Subir comprobante (opcional)</div>
                      <div className="text-xs text-muted-foreground">JPG, PNG, WEBP o PDF</div>
                    </div>
                  )}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    className="hidden"
                    onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                  />
                </label>
              </section>
            </div>

            {/* Right: summary */}
            <aside className="lg:sticky lg:top-20 lg:self-start">
              <div className="rounded-2xl border border-border bg-[var(--color-surface)] p-6">
                <h2 className="font-display text-lg font-bold">Resumen</h2>
                <ul className="mt-4 divide-y divide-border">
                  {items.map((i) => (
                    <li
                      key={getCartItemKey(i)}
                      className="flex items-start justify-between gap-3 py-3 text-sm"
                    >
                      <div>
                        <div className="font-semibold leading-snug">{i.name}</div>
                        {i.variantName && (
                          <div className="text-xs font-medium text-muted-foreground">
                            Sabor / tipo: {i.variantName}
                          </div>
                        )}
                        {i.sizeMl && (
                          <div className="text-xs font-medium text-muted-foreground">
                            {i.sizeMl} ml
                          </div>
                        )}
                        <div className="text-xs text-muted-foreground">
                          {i.quantity} × {formatGs(i.price)}
                        </div>
                      </div>
                      <div className="font-semibold">{formatGs(i.price * i.quantity)}</div>
                    </li>
                  ))}
                </ul>
                <div className="mt-4 flex items-center justify-between border-t border-border pt-4">
                  <span className="text-sm text-muted-foreground">Total</span>
                  <span className="font-display text-2xl font-bold">{formatGs(totalAmount)}</span>
                </div>
                <div className="mt-2 text-right text-xs font-semibold text-black">
                  Promoción aplicada
                </div>

                {errorMsg && (
                  <div className="mt-4 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
                    {errorMsg}
                    {whatsAppFallbackUrl && (
                      <a
                        href={whatsAppFallbackUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-3 flex w-full items-center justify-center gap-2 rounded-full bg-green-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-green-700"
                      >
                        <MessageCircle className="size-4" /> Continuar por WhatsApp
                      </a>
                    )}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="mt-4 w-full rounded-full bg-[var(--color-primary)] py-3 text-sm font-semibold text-[var(--color-primary-foreground)] transition hover:opacity-90 disabled:opacity-60"
                >
                  {submitting ? (
                    <span className="inline-flex items-center justify-center gap-2">
                      <StoreSpinner /> Confirmando tu pedido
                    </span>
                  ) : (
                    "Confirmar pedido"
                  )}
                </button>
                <a
                  href={`https://wa.me/${STORE.whatsapp}?text=${encodeURIComponent(
                    `¡Hola! Quiero hacer un pedido en ${STORE.name} por ${formatGs(totalAmount)}:\n` +
                      items
                        .map(
                          (i) =>
                            `• ${i.quantity}x ${i.name}${i.variantName ? ` (${i.variantName})` : ""}${i.sizeMl ? ` (${i.sizeMl} ml)` : ""}`,
                        )
                        .join("\n"),
                  )}`}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2 flex w-full items-center justify-center gap-2 rounded-full border border-border py-3 text-sm font-semibold transition hover:bg-[var(--color-surface-strong)]"
                >
                  <MessageCircle className="size-4" /> Pedir por WhatsApp
                </a>
              </div>
            </aside>
          </form>
        )}
      </div>
    </div>
  );
}

const inputCls =
  "mt-1 w-full rounded-lg border border-border bg-background px-3 py-2.5 text-sm outline-none transition focus:border-[var(--color-ring)] focus:ring-2 focus:ring-[var(--color-ring)]/30";

function Field(props: React.InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  const { label, ...rest } = props;
  return (
    <div>
      <label className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
        {label}
      </label>
      <input {...rest} className={inputCls} />
    </div>
  );
}
