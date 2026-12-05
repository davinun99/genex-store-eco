import { createFileRoute, Link } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { zodValidator, fallback } from "@tanstack/zod-adapter";
import { z } from "zod";
import { useState, useEffect, useRef } from "react";
import {
  inventario,
  type InventarioCategory,
  type InventarioProduct,
} from "@/integrations/inventario/client";
import { getEcommerceProducts } from "@/integrations/inventario/ecommerce-api";
import { Header } from "@/components/header";
import { ProductCard } from "@/components/product-card";
import { StoreError, StoreLoader } from "@/components/store-feedback";
import { friendlyErrorMessage } from "@/lib/store-errors";
import { STORE } from "@/lib/store-config";
import { isChristmasTheme } from "@/lib/store-theme";
import { getProductAvailableStock, isStorefrontProduct } from "@/lib/storefront-product";
import { getPromotionPrice, PROMOTION } from "@/lib/promotion";
import {
  ArrowRight,
  MessageCircle,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  MapPin,
  TreePine,
  Gift,
} from "lucide-react";

const PAGE_SIZE = 12;

const OTROS_IDS = ["684e85ce-139e-4272-8251-b08150768e3a", "35995509-7b9d-48e8-a00d-6d63bbd02fd4"];
const OTROS_PRIMARY_ID = "684e85ce-139e-4272-8251-b08150768e3a";
const FEATURED_CATEGORY_NAMES = ["perfume", "tecnologia"];
const MAX_FEATURED_PRODUCTS = 15;

function normalizeSearchText(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("es");
}

function matchesSearch(product: InventarioProduct, search: string) {
  const term = normalizeSearchText(search.trim());
  if (!term) return true;

  return [product.name, product.sku, product.description ?? ""].some((value) =>
    normalizeSearchText(value).includes(term),
  );
}

function isFeaturedCategory(category: InventarioCategory) {
  const name = normalizeSearchText(category.name);
  return FEATURED_CATEGORY_NAMES.some((featuredName) => name.includes(featuredName));
}

async function fetchAllProducts(categoryId?: string) {
  const limit = 100;
  const firstPage = await getEcommerceProducts({ categoryId, page: 1, limit });
  const totalPages = Math.ceil(firstPage.total / limit);

  if (totalPages <= 1) return firstPage.items;

  const remainingPages = await Promise.all(
    Array.from({ length: totalPages - 1 }, (_, index) =>
      getEcommerceProducts({ categoryId, page: index + 2, limit }),
    ),
  );

  return [firstPage, ...remainingPages].flatMap((result) => result.items);
}

async function fetchProductsPage(cat: string, page: number, search: string) {
  if (OTROS_IDS.includes(cat)) {
    const results = await Promise.all(OTROS_IDS.map((categoryId) => fetchAllProducts(categoryId)));
    const all = results
      .flat()
      .filter(
        (product) =>
          getProductAvailableStock(product) > 0 &&
          isStorefrontProduct(product) &&
          matchesSearch(product, search),
      );
    const from = (page - 1) * PAGE_SIZE;
    return { items: all.slice(from, from + PAGE_SIZE), total: all.length };
  }

  const products = await fetchAllProducts(cat === "all" ? undefined : cat);
  const all = products.filter(
    (product) =>
      getProductAvailableStock(product) > 0 &&
      isStorefrontProduct(product) &&
      matchesSearch(product, search),
  );
  const from = (page - 1) * PAGE_SIZE;
  return { items: all.slice(from, from + PAGE_SIZE), total: all.length };
}

const searchSchema = z.object({
  cat: fallback(z.string(), "all").default("all"),
  page: fallback(z.number().int().min(1), 1).default(1),
  q: fallback(z.string(), "").default(""),
});
type SearchParams = z.infer<typeof searchSchema>;

export const Route = createFileRoute("/")({
  validateSearch: zodValidator(searchSchema),
  loader: async () => {
    const [categoriesResult, productsResult] = await Promise.all([
      inventario
        .from("categories")
        .select("id,name,description,is_active")
        .eq("is_active", true)
        .order("name", { ascending: true }),
      fetchProductsPage("all", 1, ""),
    ]);
    if (categoriesResult.error) throw categoriesResult.error;
    return {
      categories: (categoriesResult.data ?? []) as InventarioCategory[],
      products: productsResult,
    };
  },
  head: () => ({
    meta: [
      { title: `${STORE.name} — Ofertas en Paraguay` },
      {
        name: "description",
        content: `Hasta ${PROMOTION.discountPercent}% OFF en productos seleccionados de ${STORE.name}. Explorá tecnología, perfumes, accesorios y más en Paraguay.`,
      },
      { property: "og:title", content: `${STORE.name} · Ofertas en Paraguay` },
      {
        property: "og:description",
        content: `Hasta ${PROMOTION.discountPercent}% OFF en productos seleccionados. Ofertas por tiempo limitado.`,
      },
    ],
    links: [{ rel: "canonical", href: `${STORE.url}/` }],
  }),
  component: Home,
});

function Home() {
  const { cat, page, q } = Route.useSearch();
  const navigate = Route.useNavigate();
  const loaderData = Route.useLoaderData();
  const isDefaultView = cat === "all" && page === 1 && q === "";
  const [searchInput, setSearchInput] = useState(q);

  useEffect(() => {
    setSearchInput(q);
  }, [q]);

  const submitSearch = () => {
    const search = searchInput.trim();
    setSearchInput(search);
    if (search !== q) {
      navigate({
        search: (prev: SearchParams) => ({ ...prev, q: search, page: 1 }),
        resetScroll: false,
      });
    }
    if (search !== "") {
      document.getElementById("catalogo")?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }
  };

  const categoriesQuery = useQuery({
    queryKey: ["categories"],
    staleTime: 5 * 60_000,
    initialData: loaderData.categories,
    queryFn: async () => {
      const { data, error } = await inventario
        .from("categories")
        .select("id,name,description,is_active")
        .eq("is_active", true)
        .order("name", { ascending: true });
      if (error) throw error;
      return (data ?? []) as InventarioCategory[];
    },
  });

  const productsQuery = useQuery({
    queryKey: ["products", cat, page, q],
    placeholderData: keepPreviousData,
    initialData: isDefaultView ? loaderData.products : undefined,
    queryFn: async () => {
      return fetchProductsPage(cat, page, q.trim());
    },
  });

  const categories = categoriesQuery.data ?? [];
  const featuredCategoryIds = categories.filter(isFeaturedCategory).map((category) => category.id);
  const featuredProductsQuery = useQuery({
    queryKey: ["featured-products-by-discount", featuredCategoryIds],
    enabled: featuredCategoryIds.length > 0,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const results = await Promise.all(featuredCategoryIds.map(fetchAllProducts));
      return results
        .flat()
        .filter(
          (product) =>
            getProductAvailableStock(product) > 0 &&
            isStorefrontProduct(product) &&
            Boolean(
              product.image_url?.trim() ||
                product.variants?.some((variant) => Boolean(variant.image_url?.trim())),
            ) &&
            getPromotionPrice(product).isPromoted,
        )
        .sort(
          (first, second) =>
            getPromotionPrice(second).discountPercent - getPromotionPrice(first).discountPercent,
        )
        .slice(0, MAX_FEATURED_PRODUCTS);
    },
  });

  const total = productsQuery.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const categoryName = (id: string) => categories.find((c) => c.id === id)?.name;
  const error = productsQuery.error || categoriesQuery.error;

  const setCat = (newCat: string) =>
    navigate({
      search: (prev: SearchParams) => ({ ...prev, cat: newCat, page: 1 }),
      resetScroll: false,
    });
  const setPage = (newPage: number) => {
    navigate({
      search: (prev: SearchParams) => ({ ...prev, page: newPage }),
      resetScroll: false,
    });
    window.setTimeout(() => {
      document.getElementById("catalogo")?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }, 100);
  };
  const selectShowcaseCategory = (newCat: string) => {
    setCat(newCat);
    window.setTimeout(() => {
      document.getElementById("catalogo")?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }, 100);
  };

  return (
    <div className="min-h-screen bg-background">
      <Header onSearch={setSearchInput} onSearchSubmit={submitSearch} searchValue={searchInput} />

      <section
        className={`relative isolate overflow-hidden border-b border-black text-white ${isChristmasTheme ? "bg-[#07130d]" : "bg-[#080808]"}`}
      >
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute -right-40 -top-40 size-[30rem] rounded-full blur-3xl ${isChristmasTheme ? "bg-[#1f6b45]/25" : "bg-brand/[0.12]"}`}
        />
        {isChristmasTheme && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-48 -left-40 size-[28rem] rounded-full bg-[#8d1f2d]/20 blur-3xl"
          />
        )}
        <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-4 py-14 sm:px-6 sm:py-20 lg:grid-cols-[1.2fr_0.8fr] lg:px-8 lg:py-24">
          <div>
            <p
              className={`mb-5 inline-flex items-center gap-2 border px-3 py-2 text-[10px] font-bold uppercase tracking-[0.22em] text-white sm:text-xs ${isChristmasTheme ? "border-[#f1cf80]/45" : "border-brand/45"}`}
            >
              {isChristmasTheme ? (
                <TreePine className="size-4 text-[#f1cf80]" aria-hidden="true" />
              ) : (
                <span className="size-1.5 bg-brand" />
              )}
              {isChristmasTheme
                ? "Temporada de regalos · Paraguay"
                : "Ofertas especiales · Paraguay"}
            </p>
            <h1 className="font-display text-[clamp(2.45rem,8vw,5.75rem)] font-bold leading-[0.9] tracking-[-0.065em]">
              {isChristmasTheme ? "NAVIDAD GENEX." : "OFERTAS ESPECIALES."}
              <span className={`mt-2 block ${isChristmasTheme ? "text-[#f1cf80]" : "text-white"}`}>
                HASTA {PROMOTION.discountPercent}% OFF.
              </span>
            </h1>
            <p className="mt-7 max-w-xl text-sm leading-relaxed text-white/65 sm:text-base">
              {isChristmasTheme
                ? "Encontrá el regalo ideal entre tecnología, perfumes y accesorios. Aprovechá los descuentos en productos seleccionados; el precio final ya aparece en cada producto."
                : "Aprovechá precios especiales en productos seleccionados de tecnología, perfumes y accesorios. El descuento ya aparece aplicado en cada producto."}
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <a
                href="#ofertas"
                className={`inline-flex items-center gap-2 border px-5 py-3 text-sm font-bold text-white transition ${isChristmasTheme ? "border-[#f1cf80] bg-[#a92132] hover:border-[#ffe4a3] hover:bg-[#861a28]" : "border-brand bg-brand hover:border-[#003a8c] hover:bg-[#003a8c]"}`}
              >
                {isChristmasTheme && <Gift className="size-4" aria-hidden="true" />}
                {isChristmasTheme ? "Ver regalos" : "Ver ofertas"}
                <ArrowRight className="size-4" />
              </a>
              <a
                href={`https://wa.me/${STORE.whatsapp}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 border border-white/35 px-5 py-3 text-sm font-semibold transition hover:border-white"
              >
                <MessageCircle className="size-4" /> Consultar por WhatsApp
              </a>
            </div>
          </div>

          <div
            role="img"
            aria-label={`Ofertas en Genex Store: hasta ${PROMOTION.discountPercent}% de descuento`}
            className={`relative flex min-h-64 flex-col justify-between overflow-hidden border p-6 sm:min-h-80 sm:p-9 lg:min-h-[22rem] ${isChristmasTheme ? "border-[#f1cf80]/45 bg-[#0d2117]" : "border-brand/40 bg-[#111]"}`}
          >
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute -right-12 -top-12 size-48 rounded-full border-[24px] sm:size-64 ${isChristmasTheme ? "border-[#f1cf80]/10" : "border-brand/[0.12]"}`}
            />
            <div className="relative flex items-center justify-between gap-4">
              <p className="text-[10px] font-semibold uppercase tracking-[0.28em] text-white/65 sm:text-xs">
                {isChristmasTheme ? "Edición de Navidad · Genex Store" : "Genex Store · Paraguay"}
              </p>
              {isChristmasTheme && (
                <Gift className="size-6 shrink-0 text-[#f1cf80]" aria-hidden="true" />
              )}
            </div>
            <div className="relative">
              <div
                className={`font-display text-[clamp(6rem,18vw,11rem)] font-bold leading-[0.75] tracking-[-0.1em] ${isChristmasTheme ? "text-[#f1cf80]" : "text-white"}`}
              >
                {PROMOTION.discountPercent}
                <span className="ml-1 text-[0.58em]">%</span>
              </div>
              <p className="mt-5 text-xs font-bold uppercase tracking-[0.22em] text-white sm:text-sm">
                De descuento
              </p>
            </div>
            <div
              className={`relative flex items-center justify-between border-t border-white/15 pt-4 text-[9px] font-semibold uppercase tracking-[0.2em] sm:text-[10px] ${isChristmasTheme ? "text-white/55" : "text-white/45"}`}
            >
              <span>Productos seleccionados</span>
              <span>{isChristmasTheme ? "Ideas para regalar" : "Por tiempo limitado"}</span>
            </div>
          </div>
        </div>
      </section>

      <CategoryShowcase
        categories={categories}
        isLoading={categoriesQuery.isLoading}
        activeCategory={cat}
        onSelect={selectShowcaseCategory}
        products={featuredProductsQuery.data ?? []}
        productsLoading={categoriesQuery.isLoading || featuredProductsQuery.isLoading}
      />

      {/* Catalog */}
      <section
        id="catalogo"
        className="mx-auto max-w-7xl scroll-mt-20 px-4 py-14 sm:px-6 sm:py-20 lg:px-8"
      >
        <div className="flex flex-wrap items-end justify-between gap-5 border-b border-black/10 pb-6">
          <div>
            <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.25em] text-muted-foreground">
              {cat === "all" ? "Todos los productos" : "Categoría seleccionada"}
            </p>
            <h2 className="font-display text-3xl font-bold uppercase tracking-[-0.045em] sm:text-4xl">
              {cat === "all" ? "Catálogo" : (categoryName(cat) ?? "Catálogo")}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {productsQuery.isLoading
                ? "Cargando productos…"
                : `${total} ${total === 1 ? "producto" : "productos"} con stock · página ${page} de ${totalPages}`}
            </p>
          </div>
          <a
            href="#categorias"
            className="inline-flex items-center gap-2 border border-black bg-white px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.12em] transition hover:bg-black hover:text-white"
          >
            {cat === "all" ? "Explorar categorías" : "Cambiar categoría"}
            <ArrowRight className="size-3.5" />
          </a>
        </div>

        {error && (
          <div className="mt-6">
            <StoreError
              title="El catálogo no está disponible"
              message={friendlyErrorMessage(error)}
              onRetry={() => {
                void categoriesQuery.refetch();
                void productsQuery.refetch();
              }}
            />
          </div>
        )}

        {productsQuery.isLoading ? (
          <StoreLoader message="Cargando productos" />
        ) : (productsQuery.data?.items.length ?? 0) === 0 ? (
          <div className="mt-6 rounded-2xl border border-border bg-[var(--color-surface)] p-10 text-center text-sm text-muted-foreground">
            No encontramos productos para tu búsqueda.
          </div>
        ) : (
          <>
            <div
              className={`mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 ${productsQuery.isFetching ? "opacity-60" : ""}`}
            >
              {productsQuery.data!.items.map((p) => (
                <ProductCard key={p.id} product={p} />
              ))}
            </div>

            {totalPages > 1 && (
              <Pagination page={page} totalPages={totalPages} onChange={setPage} />
            )}
          </>
        )}
      </section>

      <footer className="border-t border-white/10 bg-black py-14 text-white sm:py-16">
        <div className="mx-auto grid max-w-7xl gap-10 px-4 sm:px-6 md:grid-cols-2 md:items-end lg:px-8">
          <div className="text-center md:text-left">
            <div className="font-display text-3xl font-bold tracking-[-0.06em] text-white">
              GENEX STORE
            </div>
            <p className="mt-2 text-sm text-white/55 sm:text-base">{STORE.tagline}</p>
            <a
              href={`https://wa.me/${STORE.whatsapp}`}
              target="_blank"
              rel="noreferrer"
              className="mt-5 inline-flex items-center gap-2 text-sm text-white/75 transition hover:text-white sm:text-base"
            >
              <MessageCircle className="size-4" />
              <span>WhatsApp</span>
              <span className="font-medium text-white">0991 314 773</span>
            </a>
            <div className="mt-5">
              <Link
                to="/checkout"
                className="text-sm text-white/60 underline decoration-white/25 underline-offset-4 transition hover:text-white sm:text-base"
              >
                Finalizar compra
              </Link>
            </div>
          </div>

          <div className="text-center md:text-right">
            <p className="mb-3 text-xs font-semibold uppercase tracking-[0.22em] text-white/45">
              Ubicación de la tienda
            </p>
            <a
              href={STORE.mapsUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex max-w-md items-center justify-center gap-3 text-base font-medium leading-relaxed text-white transition hover:text-white/65 sm:text-lg md:justify-end"
            >
              <MapPin className="size-6 shrink-0" />
              <span className="underline decoration-white/30 underline-offset-4">
                {STORE.address}
              </span>
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}

function CategoryShowcase({
  categories,
  isLoading,
  activeCategory,
  onSelect,
  products,
  productsLoading,
}: {
  categories: InventarioCategory[];
  isLoading: boolean;
  activeCategory: string;
  onSelect: (category: string) => void;
  products: InventarioProduct[];
  productsLoading: boolean;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const productTrackRef = useRef<HTMLDivElement>(null);
  const visibleCategories = categories.filter(
    (category) => category.id !== "35995509-7b9d-48e8-a00d-6d63bbd02fd4",
  );
  const scroll = (direction: -1 | 1) => {
    trackRef.current?.scrollBy({
      left: direction * Math.min(trackRef.current.clientWidth * 0.8, 720),
      behavior: "smooth",
    });
  };
  const scrollProducts = (direction: -1 | 1) => {
    productTrackRef.current?.scrollBy({
      left: direction * Math.min(productTrackRef.current.clientWidth * 0.8, 720),
      behavior: "smooth",
    });
  };

  return (
    <section className="overflow-hidden border-b border-black bg-white py-12 sm:py-16">
      <div className="mx-auto flex max-w-7xl flex-col px-4 sm:px-6 lg:px-8">
        <div
          id="categorias"
          className="order-4 mb-7 mt-12 flex scroll-mt-20 items-end justify-between gap-4 border-t border-black/10 pt-10"
        >
          <div>
            <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.25em] text-muted-foreground">
              Explorá por categoría
            </p>
            <h2 className="font-display text-3xl font-bold uppercase tracking-[-0.045em] sm:text-4xl">
              Encontrá lo tuyo
            </h2>
          </div>
          <div className="hidden gap-2 sm:flex">
            <button
              type="button"
              onClick={() => scroll(-1)}
              className="grid size-11 place-items-center border border-black bg-white transition hover:bg-black hover:text-white"
              aria-label="Ver categorías anteriores"
            >
              <ChevronLeft className="size-5" />
            </button>
            <button
              type="button"
              onClick={() => scroll(1)}
              className="grid size-11 place-items-center border border-black bg-black text-white transition hover:bg-white hover:text-black"
              aria-label="Ver categorías siguientes"
            >
              <ChevronRight className="size-5" />
            </button>
          </div>
        </div>

        <div
          ref={trackRef}
          className="category-track order-5 -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-3 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8"
          aria-label="Categorías de productos"
        >
          {isLoading ? (
            <div className="w-full">
              <StoreLoader message="Cargando categorías" compact />
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onSelect("all")}
                className={`group relative flex h-44 w-[78vw] max-w-[300px] shrink-0 snap-start flex-col justify-between overflow-hidden border p-5 text-left transition sm:h-48 ${
                  activeCategory === "all"
                    ? "border-black bg-black text-white"
                    : "border-black bg-white hover:bg-black hover:text-white"
                }`}
              >
                <LayoutGrid className="size-6" strokeWidth={1.5} />
                <div>
                  <span className="font-display text-2xl font-bold uppercase tracking-[-0.04em]">
                    Todos
                  </span>
                  <span className="mt-1 flex items-center gap-2 text-xs opacity-60">
                    Ver catálogo completo <ArrowRight className="size-3.5" />
                  </span>
                </div>
              </button>

              {visibleCategories.map((category, index) => {
                const isActive =
                  (OTROS_IDS.includes(activeCategory) && category.id === OTROS_PRIMARY_ID) ||
                  activeCategory === category.id;
                return (
                  <button
                    key={category.id}
                    type="button"
                    onClick={() => onSelect(category.id)}
                    className={`group relative flex h-44 w-[78vw] max-w-[300px] shrink-0 snap-start flex-col justify-between overflow-hidden border p-5 text-left transition sm:h-48 ${
                      isActive
                        ? "border-black bg-black text-white"
                        : "border-black bg-white hover:bg-black hover:text-white"
                    }`}
                  >
                    <span className="font-display text-5xl font-bold tracking-[-0.08em] opacity-15">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <div>
                      <span className="line-clamp-2 font-display text-2xl font-bold uppercase leading-none tracking-[-0.04em]">
                        {category.name}
                      </span>
                      <span className="mt-2 flex items-center gap-2 text-xs opacity-60">
                        Ver productos{" "}
                        <ArrowRight className="size-3.5 transition group-hover:translate-x-1" />
                      </span>
                    </div>
                  </button>
                );
              })}
            </>
          )}
        </div>
        <p className="order-6 mt-2 text-[10px] uppercase tracking-[0.18em] text-muted-foreground sm:hidden">
          Deslizá para explorar
        </p>

        <div
          id="ofertas"
          className="order-1 mb-6 flex scroll-mt-24 items-end justify-between gap-4"
        >
          <div>
            <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.25em] text-muted-foreground">
              Descuentos activos
            </p>
            <h3 className="font-display text-2xl font-bold uppercase tracking-[-0.04em] sm:text-3xl">
              Ofertas destacadas
            </h3>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => scrollProducts(-1)}
              className="grid size-10 place-items-center border border-black bg-white transition hover:bg-black hover:text-white"
              aria-label="Ver productos anteriores"
            >
              <ChevronLeft className="size-5" />
            </button>
            <button
              type="button"
              onClick={() => scrollProducts(1)}
              className="grid size-10 place-items-center border border-black bg-black text-white transition hover:bg-white hover:text-black"
              aria-label="Ver productos siguientes"
            >
              <ChevronRight className="size-5" />
            </button>
          </div>
        </div>

        <div
          ref={productTrackRef}
          className="category-track order-2 -mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-3 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8"
          aria-label="Productos destacados"
        >
          {productsLoading ? (
            <div className="w-full">
              <StoreLoader message="Buscando destacados" compact />
            </div>
          ) : products.length > 0 ? (
            products.map((product) => (
              <div
                key={product.id}
                className="w-[72vw] max-w-[270px] shrink-0 snap-start sm:w-[260px]"
              >
                <ProductCard product={product} />
              </div>
            ))
          ) : (
            <div className="w-full border border-black/10 p-8 text-center text-sm text-muted-foreground">
              No hay productos disponibles en esta categoría.
            </div>
          )}
        </div>

        <div className="order-3 mt-5 flex justify-end">
          <a
            href="#catalogo"
            className="inline-flex items-center gap-2 border-b border-black pb-1 text-xs font-semibold uppercase tracking-[0.14em]"
          >
            Ver catálogo completo <ArrowRight className="size-4" />
          </a>
        </div>
      </div>
    </section>
  );
}

function Pagination({
  page,
  totalPages,
  onChange,
}: {
  page: number;
  totalPages: number;
  onChange: (p: number) => void;
}) {
  const pages: (number | "...")[] = [];
  const push = (n: number | "...") => pages.push(n);
  const window = 1;
  for (let i = 1; i <= totalPages; i++) {
    if (i === 1 || i === totalPages || (i >= page - window && i <= page + window)) {
      push(i);
    } else if (pages[pages.length - 1] !== "...") {
      push("...");
    }
  }

  return (
    <nav className="mt-8 flex items-center justify-center gap-1.5" aria-label="Paginación">
      <button
        onClick={() => onChange(Math.max(1, page - 1))}
        disabled={page === 1}
        className="inline-flex h-9 items-center gap-1 rounded-full border border-border bg-[var(--color-surface)] px-3 text-xs font-semibold transition hover:bg-[var(--color-surface-strong)] disabled:cursor-not-allowed disabled:opacity-50"
      >
        <ChevronLeft className="size-3.5" /> Anterior
      </button>
      {pages.map((p, idx) =>
        p === "..." ? (
          <span key={`e-${idx}`} className="px-2 text-xs text-muted-foreground">
            …
          </span>
        ) : (
          <button
            key={p}
            onClick={() => onChange(p)}
            className={`h-9 min-w-9 rounded-full border px-3 text-xs font-semibold transition ${
              p === page
                ? "border-transparent bg-[var(--color-primary)] text-[var(--color-primary-foreground)]"
                : "border-border bg-[var(--color-surface)] hover:bg-[var(--color-surface-strong)]"
            }`}
          >
            {p}
          </button>
        ),
      )}
      <button
        onClick={() => onChange(Math.min(totalPages, page + 1))}
        disabled={page === totalPages}
        className="inline-flex h-9 items-center gap-1 rounded-full border border-border bg-[var(--color-surface)] px-3 text-xs font-semibold transition hover:bg-[var(--color-surface-strong)] disabled:cursor-not-allowed disabled:opacity-50"
      >
        Siguiente <ChevronRight className="size-3.5" />
      </button>
    </nav>
  );
}
