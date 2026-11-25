import type { CartItem } from "@/contexts/cart-context";

const API_BASE = "https://www.tiendy.com.py/api/storefront/v1";
const PUBLISHABLE_KEY = import.meta.env.VITE_TIENDY_PUBLISHABLE_KEY?.trim() ?? "";
const PRODUCT_MAP_SOURCE = import.meta.env.VITE_TIENDY_PRODUCT_MAP?.trim() ?? "";

export type TiendyPaymentOption = {
  id: string;
  kind: "stripe" | "manual" | "standard" | "pagopar";
  label: string;
  requireProof: boolean;
  fields?: TiendyStore["checkout"]["fields"];
  request: {
    paymentMethod: "TARJETA" | "EFECTIVO" | "TRANSFERENCIA";
    customPaymentMethodId?: string;
    viaPagopar: false;
    viaStripe?: true;
  };
  manual?: {
    name: string;
    type?: string | null;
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
  };
  stripe?: { maxTotal: number };
};

export type TiendyShippingMethod = {
  id: string;
  name: string;
  description?: string | null;
  type: "DOMICILIO" | "RETIRO" | "ENCOMIENDA" | "UMBRAL";
  price: number;
  cityIds: string[];
  recommended: boolean;
};

export type TiendyStore = {
  name: string;
  currency: string;
  checkout: {
    fields: {
      name: "hidden" | "optional" | "required";
      lastName: "hidden" | "optional" | "required";
      email: "hidden" | "optional" | "required";
      address: "hidden" | "optional" | "required";
      city: "hidden" | "optional" | "required";
      document: "hidden" | "optional" | "required";
    };
    offersNoShipping: boolean;
    requiresShippingMethod: boolean;
  };
  shippingMethods: TiendyShippingMethod[];
  paymentOptions: TiendyPaymentOption[];
};

export type TiendyCityCatalog = {
  departments: Array<{ code: string; name: string }>;
  cities: Array<{ code: string; departmentCode: string; name: string }>;
};

export type TiendyQuote = {
  currency: string;
  lines: Array<{
    productId: string;
    skuId: string | null;
    productName: string;
    variantLabel: string | null;
    quantity: number;
    unitPrice: number;
    listTotal: number;
    bundleDiscount: number;
    total: number;
  }>;
  listSubtotal: number;
  bundleSavings: number;
  subtotal: number;
  couponDiscount: number;
  paymentAdjustment: { amount: number; bps: number; label: string | null };
  shippingPrice: number;
  total: number;
  availableShippingMethodIds: string[];
  stockIssues: Array<{ label: string; requested: number; available: number }>;
};

export type TiendyOrder = {
  publicToken: string;
  id?: number;
  status?: string;
  paymentStatus?: string;
  payment?: {
    method?: "TARJETA" | "EFECTIVO" | "TRANSFERENCIA" | null;
    customPaymentMethodId?: string | null;
    customPaymentMethodName?: string | null;
    gateway?: "stripe" | null;
  };
  proof?: { requested: boolean; uploaded: boolean };
  total?: number;
  currency?: string;
};

export type TiendyCartLine = { productId: string; skuId?: string; quantity: number };

type ProductReference = { productId: string; skuId?: string };

function getProductMap(): Record<string, ProductReference> {
  if (!PRODUCT_MAP_SOURCE) return {};
  try {
    const parsed: unknown = JSON.parse(PRODUCT_MAP_SOURCE);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return parsed as Record<string, ProductReference>;
  } catch {
    return {};
  }
}

export function isTiendyConfigured() {
  return PUBLISHABLE_KEY.startsWith("pk_");
}

export function mapCartToTiendy(items: CartItem[]): TiendyCartLine[] {
  const productMap = getProductMap();
  return items.map((item) => {
    const key = `${item.id}:${item.sizeMl ?? "full"}`;
    const reference = productMap[key];
    if (!reference?.productId) {
      throw new Error(
        `Falta vincular “${item.name}${item.sizeMl ? ` ${item.sizeMl} ml` : ""}” con su producto de Tiendy.`,
      );
    }
    return {
      productId: reference.productId,
      ...(reference.skuId ? { skuId: reference.skuId } : {}),
      quantity: item.quantity,
    };
  });
}

async function tiendyRequest<T>(
  path: string,
  options: { method?: "GET" | "POST"; body?: unknown; idempotencyKey?: string } = {},
): Promise<T> {
  if (!isTiendyConfigured()) {
    throw new Error("Falta configurar VITE_TIENDY_PUBLISHABLE_KEY.");
  }

  const headers = new Headers({ Authorization: `Bearer ${PUBLISHABLE_KEY}` });
  if (options.body !== undefined && !(options.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }
  if (options.idempotencyKey) headers.set("Idempotency-Key", options.idempotencyKey);

  const response = await fetch(`${API_BASE}${path}`, {
    method: options.method ?? "GET",
    headers,
    body:
      options.body instanceof FormData
        ? options.body
        : options.body === undefined
          ? undefined
          : JSON.stringify(options.body),
    cache: "no-store",
  });
  const payload = (await response.json().catch(() => null)) as unknown;

  if (!response.ok) {
    const data = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
    const code = typeof data.code === "string" ? data.code : "";
    const message = typeof data.message === "string" ? data.message : "";
    const fallback = typeof data.error === "string" ? data.error : `Error ${response.status}`;
    throw new Error(message || (code ? `${code}: ${fallback}` : fallback));
  }

  return payload as T;
}

export function getTiendyStore() {
  return tiendyRequest<TiendyStore>("/store");
}

export function getTiendyCities() {
  return tiendyRequest<TiendyCityCatalog>("/geo/cities");
}

export function quoteTiendyCart(body: {
  items: TiendyCartLine[];
  shippingMethodId?: string;
  cityId?: string;
  customPaymentMethodId?: string;
  viaStripe?: boolean;
}) {
  return tiendyRequest<TiendyQuote>("/cart/quote", { method: "POST", body });
}

export function createTiendyCheckout(body: Record<string, unknown>, idempotencyKey: string) {
  return tiendyRequest<TiendyOrder>("/checkout", {
    method: "POST",
    body,
    idempotencyKey,
  });
}

export function startTiendyCardPayment(publicToken: string, returnUrl: string) {
  return tiendyRequest<{ url: string }>(`/orders/${encodeURIComponent(publicToken)}/pay`, {
    method: "POST",
    body: { returnUrl },
  });
}

export function getTiendyOrder(publicToken: string) {
  return tiendyRequest<TiendyOrder>(`/orders/${encodeURIComponent(publicToken)}`);
}

export async function uploadTiendyProof(publicToken: string, file: File) {
  const form = new FormData();
  form.append("file", file);
  const uploaded = await tiendyRequest<{ key: string }>(
    `/orders/${encodeURIComponent(publicToken)}/proof/upload`,
    { method: "POST", body: form },
  );
  await tiendyRequest<{ ok: true }>(`/orders/${encodeURIComponent(publicToken)}/proof`, {
    method: "POST",
    body: { proofUrl: uploaded.key },
  });
}
