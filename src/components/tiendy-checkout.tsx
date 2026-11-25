import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  Copy,
  CreditCard,
  Store,
  Truck,
  Upload,
} from "lucide-react";
import { useCart } from "@/contexts/cart-context";
import { Header } from "@/components/header";
import { StoreSpinner } from "@/components/store-feedback";
import { formatGs } from "@/lib/format";
import { getCartItemKey } from "@/lib/cart-item";
import { STORE } from "@/lib/store-config";
import {
  createTiendyCheckout,
  getTiendyCities,
  getTiendyStore,
  mapCartToTiendy,
  quoteTiendyCart,
  startTiendyCardPayment,
  uploadTiendyProof,
  type TiendyCityCatalog,
  type TiendyQuote,
  type TiendyStore,
} from "@/integrations/tiendy/storefront";

const inputClass =
  "mt-1 w-full rounded-lg border border-border bg-background px-3 py-2.5 text-sm outline-none transition focus:border-[var(--color-ring)] focus:ring-2 focus:ring-[var(--color-ring)]/30";

export function TiendyCheckout() {
  const { items, clear } = useCart();
  const navigate = useNavigate();
  const [store, setStore] = useState<TiendyStore | null>(null);
  const [cities, setCities] = useState<TiendyCityCatalog | null>(null);
  const [selectedPaymentId, setSelectedPaymentId] = useState("");
  const [fulfillment, setFulfillment] = useState<"pickup" | "delivery">("pickup");
  const [cityId, setCityId] = useState("");
  const [shippingMethodId, setShippingMethodId] = useState("");
  const [quote, setQuote] = useState<TiendyQuote | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [proofMessage, setProofMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const idempotencyKey = useRef<string | null>(null);
  const checkoutFingerprint = useRef<string | null>(null);

  const selectedPayment = useMemo(
    () => store?.paymentOptions.find((option) => option.id === selectedPaymentId) ?? null,
    [store, selectedPaymentId],
  );
  const effectiveFields = selectedPayment?.fields ?? store?.checkout.fields;
  const showEmail = !effectiveFields || effectiveFields.email !== "hidden";
  const showCity =
    fulfillment === "delivery" || Boolean(effectiveFields && effectiveFields.city !== "hidden");
  const cityRequired = fulfillment === "delivery" || effectiveFields?.city === "required";
  const showAddress =
    fulfillment === "delivery" || Boolean(effectiveFields && effectiveFields.address !== "hidden");
  const addressRequired = fulfillment === "delivery" || effectiveFields?.address === "required";
  const showDocument = Boolean(effectiveFields && effectiveFields.document !== "hidden");
  const documentRequired = effectiveFields?.document === "required";

  const mappedItems = useMemo(() => {
    if (!items.length) return { lines: [], error: null as string | null };
    try {
      return { lines: mapCartToTiendy(items), error: null };
    } catch (error) {
      return {
        lines: [],
        error: error instanceof Error ? error.message : "Falta vincular productos con Tiendy.",
      };
    }
  }, [items]);

  const shippingChoices = useMemo(() => {
    if (!store) return [];
    if (fulfillment === "pickup") {
      return store.shippingMethods.filter((method) => method.type === "RETIRO");
    }
    return store.shippingMethods.filter((method) => {
      if (method.type === "RETIRO") return false;
      if (!cityId || method.cityIds.length === 0) return true;
      return method.cityIds.includes(cityId);
    });
  }, [store, fulfillment, cityId]);

  const selectedShipping = useMemo(
    () => shippingChoices.find((method) => method.id === shippingMethodId) ?? null,
    [shippingChoices, shippingMethodId],
  );
  const supportsPickup = Boolean(
    store?.checkout.offersNoShipping ||
    store?.shippingMethods.some((method) => method.type === "RETIRO"),
  );
  const supportsDelivery = Boolean(
    store?.shippingMethods.some((method) => method.type !== "RETIRO"),
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    Promise.all([getTiendyStore(), getTiendyCities()])
      .then(([storeData, cityData]) => {
        if (cancelled) return;
        const paymentOptions = storeData.paymentOptions.filter(
          (option) => option.kind !== "pagopar",
        );
        setStore({ ...storeData, paymentOptions });
        setCities(cityData);
        setSelectedPaymentId(
          paymentOptions.find((option) => option.kind === "manual")?.id ??
            paymentOptions[0]?.id ??
            "",
        );
        const supportsPickup =
          storeData.checkout.offersNoShipping ||
          storeData.shippingMethods.some((method) => method.type === "RETIRO");
        setFulfillment(supportsPickup ? "pickup" : "delivery");
        if (!storeData.checkout.offersNoShipping) {
          const pickup = storeData.shippingMethods.find((method) => method.type === "RETIRO");
          setShippingMethodId(pickup?.id ?? "");
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setErrorMessage(
            error instanceof Error
              ? error.message
              : "No pudimos cargar las opciones de pago de Tiendy. Revisá la clave y el origen autorizado.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!store) return;
    if (fulfillment === "pickup" && store.checkout.offersNoShipping) {
      setShippingMethodId("NINGUNO");
      return;
    }
    const candidate = shippingChoices.find((method) => method.id === shippingMethodId);
    if (candidate) return;
    const recommended = shippingChoices.find((method) => method.recommended) ?? shippingChoices[0];
    setShippingMethodId(recommended?.id ?? "");
  }, [store, fulfillment, shippingChoices, shippingMethodId]);

  useEffect(() => {
    if (
      !store ||
      !selectedPayment ||
      !mappedItems.lines.length ||
      mappedItems.error ||
      (!shippingMethodId && (store.checkout.requiresShippingMethod || fulfillment === "delivery"))
    ) {
      setQuote(null);
      setQuoteLoading(false);
      return;
    }
    if (fulfillment === "delivery" && !cityId) {
      setQuote(null);
      setQuoteLoading(false);
      return;
    }

    let cancelled = false;
    setQuoteLoading(true);
    setQuote(null);
    setErrorMessage(null);
    quoteTiendyCart({
      items: mappedItems.lines,
      ...(shippingMethodId ? { shippingMethodId } : {}),
      ...(cityId ? { cityId } : {}),
      ...(selectedPayment.kind === "stripe"
        ? { viaStripe: true }
        : selectedPayment.kind === "manual"
          ? { customPaymentMethodId: selectedPayment.id }
          : {}),
    })
      .then((result) => {
        if (!cancelled) setQuote(result);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setQuote(null);
          setErrorMessage(
            error instanceof Error ? error.message : "No pudimos cotizar el carrito.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setQuoteLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [store, selectedPayment, mappedItems, shippingMethodId, cityId, fulfillment]);

  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(value);
      window.setTimeout(() => setCopied(null), 1500);
    } catch {
      setErrorMessage("No pudimos copiar el dato. Podés seleccionarlo y copiarlo manualmente.");
    }
  };

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setProofMessage(null);
    if (!store || !selectedPayment || !quote || mappedItems.error) return;
    if (quote.stockIssues.length) {
      setErrorMessage(
        "Hay productos sin stock suficiente. Actualizá el carrito antes de continuar.",
      );
      return;
    }
    if (
      file &&
      !["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"].includes(file.type)
    ) {
      setErrorMessage("El comprobante debe ser JPG, PNG, WEBP, GIF o PDF.");
      return;
    }
    if (file && file.size > 10 * 1024 * 1024) {
      setErrorMessage("El comprobante no puede superar 10 MB.");
      return;
    }

    const form = new FormData(event.currentTarget);
    const fullName = String(form.get("fullName") ?? "").trim();
    const nameParts = fullName.split(/\s+/).filter(Boolean);
    const name = nameParts.shift() ?? "";
    const lastName = nameParts.join(" ");
    const phone = String(form.get("phone") ?? "").trim();
    const email = String(form.get("email") ?? "").trim();
    const address = String(form.get("address") ?? "").trim();
    const direction2 = String(form.get("direction2") ?? "").trim();
    const document = String(form.get("document") ?? "").trim();
    const documentType = String(form.get("taxIdType") ?? "").trim();
    const businessName = String(form.get("rucName") ?? "").trim();

    if (fullName.length < 2 || (effectiveFields?.lastName === "required" && !lastName)) {
      setErrorMessage(
        effectiveFields?.lastName === "required"
          ? "Ingresá nombre y apellido para registrar el pedido."
          : "Ingresá tu nombre para registrar el pedido.",
      );
      return;
    }
    if (phone.length < 6) {
      setErrorMessage("Ingresá un teléfono o WhatsApp válido.");
      return;
    }
    if (showEmail && effectiveFields?.email === "required" && !email.includes("@")) {
      setErrorMessage("Ingresá un correo electrónico válido.");
      return;
    }
    if (showEmail && email && !email.includes("@")) {
      setErrorMessage("Ingresá un correo electrónico válido.");
      return;
    }
    if (addressRequired && !address) {
      setErrorMessage("Completá la dirección que solicita la tienda.");
      return;
    }
    if (cityRequired && !cityId) {
      setErrorMessage("Completá la dirección y la ciudad para calcular el envío.");
      return;
    }
    if (documentRequired && (!document || !documentType)) {
      setErrorMessage("Completá el documento que solicita la tienda.");
      return;
    }
    if (
      selectedPayment.kind === "stripe" &&
      quote.total > (selectedPayment.stripe?.maxTotal ?? 0)
    ) {
      setErrorMessage(
        "El total supera el límite para pagar con tarjeta. Elegí otro medio de pago.",
      );
      return;
    }

    setSubmitting(true);
    try {
      const checkoutBody = {
        items: mappedItems.lines,
        name,
        ...(lastName ? { lastName } : {}),
        ...(showEmail && email ? { email } : {}),
        tel: phone,
        ...(cityId ? { cityId } : {}),
        ...(address ? { direction1: address } : {}),
        ...(direction2 ? { direction2 } : {}),
        ...(document && documentType
          ? { ruc: document, taxIdCountry: "PY", taxIdType: documentType }
          : {}),
        ...(businessName ? { rucName: businessName } : {}),
        ...(shippingMethodId ? { shippingMethodId } : {}),
        ...selectedPayment.request,
      };
      const fingerprint = JSON.stringify(checkoutBody);
      if (checkoutFingerprint.current !== fingerprint) {
        checkoutFingerprint.current = fingerprint;
        idempotencyKey.current = crypto.randomUUID();
      }
      const order = await createTiendyCheckout(checkoutBody, idempotencyKey.current!);
      if (!order.publicToken)
        throw new Error("Tiendy no devolvió el identificador público del pedido.");

      const returnUrl = `${window.location.origin}/pago/retorno`;
      try {
        sessionStorage.setItem(
          `tiendy_order_${order.publicToken}`,
          JSON.stringify({
            total: quote.total,
            currency: quote.currency,
            paymentLabel: selectedPayment.label,
            paymentOption: selectedPayment.manual ?? null,
          }),
        );
      } catch {
        // La consulta del pedido sigue funcionando aunque sessionStorage esté bloqueado.
      }
      if (selectedPayment.kind === "stripe") {
        idempotencyKey.current = null;
        checkoutFingerprint.current = null;
        clear();
        try {
          const payment = await startTiendyCardPayment(order.publicToken, returnUrl);
          window.location.assign(payment.url);
        } catch (paymentError) {
          const message =
            paymentError instanceof Error
              ? `El pedido se creó, pero no pudimos iniciar el pago: ${paymentError.message}`
              : "El pedido se creó, pero no pudimos iniciar el pago. Podés reintentarlo en esta página.";
          try {
            sessionStorage.setItem(`tiendy_payment_error_${order.publicToken}`, message);
          } catch {
            // La página de retorno todavía permite reintentar el pago.
          }
          await navigate({ to: "/pago/retorno", search: { order: order.publicToken } });
        }
        return;
      }

      if (file) {
        try {
          await uploadTiendyProof(order.publicToken, file);
          try {
            sessionStorage.setItem(`tiendy_proof_uploaded_${order.publicToken}`, "true");
            sessionStorage.removeItem(`tiendy_proof_error_${order.publicToken}`);
          } catch {
            // Tiendy ya asoció el comprobante al pedido.
          }
        } catch (uploadError) {
          const message =
            uploadError instanceof Error
              ? `El pedido se creó, pero no se adjuntó el comprobante: ${uploadError.message}`
              : "El pedido se creó, pero no se adjuntó el comprobante. Podés intentarlo de nuevo en la confirmación.";
          setProofMessage(message);
          try {
            sessionStorage.setItem(`tiendy_proof_error_${order.publicToken}`, message);
          } catch {
            // La confirmación del pedido no depende del almacenamiento local.
          }
        }
      }
      idempotencyKey.current = null;
      checkoutFingerprint.current = null;
      clear();
      await navigate({ to: "/pago/retorno", search: { order: order.publicToken } });
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "No pudimos crear el pedido en Tiendy.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  const citiesByDepartment = useMemo(() => {
    if (!cities) return [];
    const departmentNames = new Map(
      cities.departments.map((department) => [department.code, department.name]),
    );
    return [...cities.cities]
      .sort((a, b) => a.name.localeCompare(b.name, "es"))
      .map((city) => ({
        ...city,
        department: departmentNames.get(city.departmentCode) ?? "Paraguay",
      }));
  }, [cities]);

  const canSubmit = Boolean(
    !loading &&
    !submitting &&
    quote &&
    !quoteLoading &&
    !mappedItems.error &&
    !quote.stockIssues.length &&
    (fulfillment === "delivery"
      ? Boolean(cityId && selectedShipping)
      : Boolean(
          store?.checkout.offersNoShipping ||
          selectedShipping ||
          !store?.checkout.requiresShippingMethod,
        )),
  );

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
          Elegí cómo recibirlo y pagarlo. Tiendy confirma los importes del pedido.
        </p>

        {!items.length ? (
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
            <div className="space-y-6">
              <section className="rounded-2xl border border-border bg-[var(--color-surface)] p-6">
                <h2 className="font-display text-lg font-bold">1. Tus datos</h2>
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <Field
                    label="Nombre y apellido *"
                    name="fullName"
                    autoComplete="name"
                    required
                    maxLength={120}
                  />
                  {showEmail && (
                    <Field
                      label={`Correo electrónico${effectiveFields?.email === "required" ? " *" : " (opcional)"}`}
                      name="email"
                      type="email"
                      autoComplete="email"
                      required={effectiveFields?.email === "required"}
                      maxLength={160}
                    />
                  )}
                  <Field
                    label="Teléfono / WhatsApp *"
                    name="phone"
                    type="tel"
                    autoComplete="tel"
                    required
                    maxLength={40}
                  />
                  {showCity && (
                    <div>
                      <label className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                        Ciudad{cityRequired ? " *" : " (opcional)"}
                      </label>
                      <select
                        className={inputClass}
                        value={cityId}
                        onChange={(event) => setCityId(event.target.value)}
                        required={cityRequired}
                      >
                        <option value="">Seleccioná una ciudad</option>
                        {citiesByDepartment.map((city) => (
                          <option key={city.code} value={city.code}>
                            {city.name} · {city.department}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  {showAddress && (
                    <Field
                      label={`Dirección${addressRequired ? " *" : " (opcional)"}`}
                      name="address"
                      autoComplete="street-address"
                      required={addressRequired}
                      maxLength={300}
                      placeholder="Barrio, calle y número"
                    />
                  )}
                  {showAddress && (
                    <Field
                      label="Referencia (opcional)"
                      name="direction2"
                      maxLength={300}
                      placeholder="Casa con portón negro"
                    />
                  )}
                  {showDocument && (
                    <div>
                      <label className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                        Documento{documentRequired ? " *" : " (opcional)"}
                      </label>
                      <div className="mt-1 grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-2">
                        <select
                          name="taxIdType"
                          className={inputClass.replace("mt-1 ", "")}
                          required={documentRequired}
                          defaultValue=""
                        >
                          <option value="">Tipo</option>
                          <option value="CI">Cédula</option>
                          <option value="RUC">RUC</option>
                          <option value="PASSPORT">Pasaporte</option>
                          <option value="FOREIGN_ID">Documento extranjero</option>
                        </select>
                        <input
                          name="document"
                          className={inputClass.replace("mt-1 ", "")}
                          placeholder="Número"
                          required={documentRequired}
                          maxLength={40}
                        />
                      </div>
                      <input
                        name="rucName"
                        className={inputClass}
                        placeholder="Razón social (solo si corresponde)"
                        maxLength={160}
                      />
                    </div>
                  )}
                </div>
                <div className="mt-5">
                  <div className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                    ¿Cómo querés recibir tu pedido? *
                  </div>
                  <div className="mt-2 grid gap-3 sm:grid-cols-2">
                    {supportsPickup && (
                      <ChoiceCard
                        checked={fulfillment === "pickup"}
                        onClick={() => setFulfillment("pickup")}
                        icon={<Store className="size-4" />}
                        title="Retiro en tienda"
                        description="Coordinamos el retiro cuando el pedido esté listo."
                      />
                    )}
                    {supportsDelivery && (
                      <ChoiceCard
                        checked={fulfillment === "delivery"}
                        onClick={() => setFulfillment("delivery")}
                        icon={<Truck className="size-4" />}
                        title="Envío"
                        description="El costo se calcula según la ciudad y el método disponible."
                      />
                    )}
                  </div>
                </div>
                {fulfillment === "delivery" && (
                  <div className="mt-4">
                    <label className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                      Método de envío *
                    </label>
                    {shippingChoices.length ? (
                      <select
                        className={inputClass}
                        value={shippingMethodId}
                        onChange={(event) => setShippingMethodId(event.target.value)}
                        required
                      >
                        <option value="">Seleccioná un método</option>
                        {shippingChoices.map((method) => (
                          <option key={method.id} value={method.id}>
                            {method.name}
                            {method.recommended ? " · recomendado" : ""}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <p className="mt-2 rounded-lg border border-border p-3 text-sm text-muted-foreground">
                        {cityId
                          ? "No hay métodos de envío configurados para esta ciudad."
                          : "Elegí una ciudad para ver los métodos disponibles."}
                      </p>
                    )}
                  </div>
                )}
                {fulfillment === "pickup" && !store?.checkout.offersNoShipping && (
                  <div className="mt-4 rounded-lg border border-border p-3 text-sm text-muted-foreground">
                    {selectedShipping?.name ?? "Tiendy no tiene un método de retiro activo."}
                  </div>
                )}
              </section>

              <section className="rounded-2xl border border-border bg-[var(--color-surface)] p-6">
                <h2 className="font-display text-lg font-bold">2. Medio de pago</h2>
                {loading ? (
                  <div className="mt-4">
                    <StoreSpinner />
                  </div>
                ) : (
                  <div className="mt-4 space-y-3">
                    {(store?.paymentOptions ?? []).map((option) => (
                      <ChoiceCard
                        key={option.id}
                        checked={selectedPaymentId === option.id}
                        onClick={() => setSelectedPaymentId(option.id)}
                        icon={
                          option.kind === "stripe" ? (
                            <CreditCard className="size-4" />
                          ) : (
                            <Building2 className="size-4" />
                          )
                        }
                        title={option.label}
                        description={
                          option.kind === "stripe"
                            ? "Pago con tarjeta mediante Stripe."
                            : (option.manual?.instructions ??
                              "Pago manual según las indicaciones de la tienda.")
                        }
                      />
                    ))}
                    {!store?.paymentOptions.length && !loading && (
                      <p className="text-sm text-muted-foreground">
                        La tienda Tiendy no tiene medios de pago activos.
                      </p>
                    )}
                  </div>
                )}

                {selectedPayment?.kind === "manual" && selectedPayment.manual && (
                  <div className="mt-4 rounded-xl border border-border bg-background p-4">
                    <h3 className="font-semibold">{selectedPayment.manual.name}</h3>
                    {selectedPayment.manual.instructions && (
                      <p className="mt-1 text-sm text-muted-foreground">
                        {selectedPayment.manual.instructions}
                      </p>
                    )}
                    {selectedPayment.manual.accounts?.map((account, index) => (
                      <div
                        key={`${account.accountNumber ?? account.alias ?? account.label}-${index}`}
                        className="mt-3 border-t border-border pt-3 text-sm"
                      >
                        <div className="font-semibold">
                          {account.label ?? account.bank ?? "Cuenta para transferencia"}
                        </div>
                        {account.bank && (
                          <div className="text-muted-foreground">{account.bank}</div>
                        )}
                        {account.holder && <div className="mt-1">Titular: {account.holder}</div>}
                        {account.accountNumber && (
                          <CopyableValue
                            label="Cuenta"
                            value={account.accountNumber}
                            copied={copied}
                            onCopy={copy}
                          />
                        )}
                        {account.ruc && (
                          <CopyableValue
                            label="RUC"
                            value={account.ruc}
                            copied={copied}
                            onCopy={copy}
                          />
                        )}
                        {account.alias && (
                          <CopyableValue
                            label={account.aliasType ? `Alias (${account.aliasType})` : "Alias"}
                            value={account.alias}
                            copied={copied}
                            onCopy={copy}
                          />
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {selectedPayment?.kind === "manual" && selectedPayment.requireProof && (
                <section className="rounded-2xl border border-border bg-[var(--color-surface)] p-6">
                  <h2 className="font-display text-lg font-bold">3. Comprobante (opcional)</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Podés adjuntarlo ahora o después desde la confirmación del pedido. Máximo 10 MB.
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
                        <div className="font-semibold">Subir comprobante</div>
                        <div className="text-xs text-muted-foreground">
                          JPG, PNG, WEBP, GIF o PDF
                        </div>
                      </div>
                    )}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif,application/pdf"
                      className="hidden"
                      onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                    />
                  </label>
                </section>
              )}
            </div>

            <aside className="lg:sticky lg:top-20 lg:self-start">
              <div className="rounded-2xl border border-border bg-[var(--color-surface)] p-6">
                <h2 className="font-display text-lg font-bold">Resumen cotizado por Tiendy</h2>
                {quoteLoading && (
                  <p className="mt-3 text-sm text-muted-foreground">Actualizando total…</p>
                )}
                <ul className="mt-4 divide-y divide-border">
                  {(quote?.lines ?? []).map((line, index) => (
                    <li
                      key={`${line.productId}:${line.skuId ?? "default"}:${index}`}
                      className="flex items-start justify-between gap-3 py-3 text-sm"
                    >
                      <div>
                        <div className="font-semibold leading-snug">{line.productName}</div>
                        {line.variantLabel && (
                          <div className="text-xs text-muted-foreground">{line.variantLabel}</div>
                        )}
                        <div className="text-xs text-muted-foreground">
                          {line.quantity} × {formatGs(line.unitPrice)}
                        </div>
                      </div>
                      <div className="font-semibold">{formatGs(line.total)}</div>
                    </li>
                  ))}
                  {!quote &&
                    items.map((item) => (
                      <li
                        key={getCartItemKey(item)}
                        className="flex justify-between gap-3 py-3 text-sm"
                      >
                        <span>
                          {item.quantity} × {item.name}
                          {item.sizeMl ? ` · ${item.sizeMl} ml` : ""}
                        </span>
                        <span>{formatGs(item.price * item.quantity)}</span>
                      </li>
                    ))}
                </ul>
                {quote && (
                  <div className="mt-3 space-y-2 border-t border-border pt-3 text-sm">
                    <MoneyRow label="Productos" value={quote.listSubtotal} />
                    {quote.bundleSavings > 0 && (
                      <MoneyRow label="Promociones" value={-quote.bundleSavings} />
                    )}
                    {quote.couponDiscount > 0 && (
                      <MoneyRow label="Cupón" value={-quote.couponDiscount} />
                    )}
                    {quote.paymentAdjustment.amount !== 0 && (
                      <MoneyRow
                        label={quote.paymentAdjustment.label ?? "Ajuste por pago"}
                        value={quote.paymentAdjustment.amount}
                      />
                    )}
                    <MoneyRow label="Envío" value={quote.shippingPrice} />
                  </div>
                )}
                <div className="mt-4 flex items-center justify-between border-t border-border pt-4">
                  <span className="text-sm text-muted-foreground">Total</span>
                  <span className="font-display text-2xl font-bold">
                    {formatGs(quote?.total ?? 0)}
                  </span>
                </div>
                {quote?.stockIssues.length ? (
                  <div className="mt-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
                    {quote.stockIssues
                      .map(
                        (issue) =>
                          `${issue.label}: disponibles ${issue.available}, solicitados ${issue.requested}`,
                      )
                      .join(" · ")}
                  </div>
                ) : null}
                {(mappedItems.error || errorMessage || proofMessage) && (
                  <div className="mt-4 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
                    {mappedItems.error ?? errorMessage ?? proofMessage}
                  </div>
                )}
                <button
                  type="submit"
                  disabled={!canSubmit}
                  className="mt-4 w-full rounded-full bg-[var(--color-primary)] py-3 text-sm font-semibold text-[var(--color-primary-foreground)] transition hover:opacity-90 disabled:opacity-60"
                >
                  {submitting ? (
                    <span className="inline-flex items-center justify-center gap-2">
                      <StoreSpinner /> Procesando pedido
                    </span>
                  ) : selectedPayment?.kind === "stripe" ? (
                    "Continuar al pago con tarjeta"
                  ) : (
                    "Confirmar pedido"
                  )}
                </button>
                <a
                  href={`https://wa.me/${STORE.whatsapp}`}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2 flex w-full items-center justify-center gap-2 rounded-full border border-border py-3 text-sm font-semibold transition hover:bg-[var(--color-surface-strong)]"
                >
                  Consultar por WhatsApp
                </a>
                {store?.name && (
                  <p className="mt-3 text-center text-[11px] text-muted-foreground">
                    Pedido procesado por {store.name} vía Tiendy.
                  </p>
                )}
              </div>
            </aside>
          </form>
        )}
      </div>
    </div>
  );
}

function Field(props: React.InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  const { label, ...inputProps } = props;
  return (
    <div>
      <label className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
        {label}
      </label>
      <input {...inputProps} className={inputClass} />
    </div>
  );
}

function ChoiceCard(props: {
  checked: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  title: string;
  description: string;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border p-4 transition has-[:checked]:border-[var(--color-primary)] has-[:checked]:bg-[var(--color-surface-strong)]">
      <input
        type="radio"
        checked={props.checked}
        onChange={props.onClick}
        className="mt-1 size-4 accent-[var(--color-primary)]"
      />
      <span className="mt-0.5">{props.icon}</span>
      <span>
        <span className="block font-semibold">{props.title}</span>
        <span className="mt-1 block text-xs text-muted-foreground">{props.description}</span>
      </span>
    </label>
  );
}

function CopyableValue(props: {
  label: string;
  value: string;
  copied: string | null;
  onCopy: (value: string) => void;
}) {
  return (
    <div className="mt-1">
      <span className="text-muted-foreground">{props.label}: </span>
      <span className="font-mono">{props.value}</span>
      <button
        type="button"
        onClick={() => void props.onCopy(props.value)}
        className="ml-2 inline-flex items-center gap-1 rounded p-1 text-xs hover:bg-[var(--color-surface-strong)]"
        aria-label={`Copiar ${props.label}`}
      >
        {props.copied === props.value ? (
          <CheckCircle2 className="size-3.5 text-green-600" />
        ) : (
          <Copy className="size-3.5" />
        )}{" "}
        Copiar
      </button>
    </div>
  );
}

function MoneyRow(props: { label: string; value: number }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-muted-foreground">{props.label}</span>
      <span>{props.value < 0 ? `−${formatGs(Math.abs(props.value))}` : formatGs(props.value)}</span>
    </div>
  );
}
