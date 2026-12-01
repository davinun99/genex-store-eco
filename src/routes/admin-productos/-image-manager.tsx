import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ImagePlus, Search, Trash2, Upload } from "lucide-react";
import { inventario } from "@/integrations/inventario/client";
import type { AdminProduct } from "./-shared";
import { CenteredMessage } from "./-shared";

function normalizeProductSearch(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function isOneEditAway(first: string, second: string) {
  if (Math.abs(first.length - second.length) > 1) return false;
  let firstIndex = 0;
  let secondIndex = 0;
  let edits = 0;

  while (firstIndex < first.length && secondIndex < second.length) {
    if (first[firstIndex] === second[secondIndex]) {
      firstIndex += 1;
      secondIndex += 1;
      continue;
    }
    edits += 1;
    if (edits > 1) return false;
    if (first.length > second.length) firstIndex += 1;
    else if (second.length > first.length) secondIndex += 1;
    else {
      firstIndex += 1;
      secondIndex += 1;
    }
  }

  return true;
}

function matchesProductSearch(value: string, search: string) {
  const normalizedValue = normalizeProductSearch(value);
  const normalizedSearch = normalizeProductSearch(search);
  if (!normalizedSearch || normalizedValue.includes(normalizedSearch)) return true;

  const valueWords = normalizedValue.split(" ");
  return normalizedSearch
    .split(" ")
    .every((searchWord) =>
      valueWords.some(
        (valueWord) =>
          valueWord.includes(searchWord) ||
          (searchWord.length >= 4 && isOneEditAway(valueWord, searchWord)),
      ),
    );
}

export function ProductImageManager({ email }: { email: string }) {
  const [search, setSearch] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const productsQuery = useQuery({
    queryKey: ["admin-products-images"],
    queryFn: async () => {
      const { data, error } = await inventario
        .from("products")
        .select("id,name,sku,image_url,is_active")
        .order("name", { ascending: true });
      if (error) throw error;
      return (data ?? []) as AdminProduct[];
    },
  });

  const products = useMemo(() => {
    const term = search.trim();
    const filtered = term
      ? (productsQuery.data ?? []).filter(
          (product) =>
            matchesProductSearch(product.name, term) || matchesProductSearch(product.sku, term),
        )
      : (productsQuery.data ?? []);

    return [...filtered].sort(
      (first, second) =>
        Number(Boolean(first.image_url?.trim())) - Number(Boolean(second.image_url?.trim())),
    );
  }, [productsQuery.data, search]);

  const uploadImage = async (product: AdminProduct, file: File) => {
    if (file.size > 2 * 1024 * 1024) {
      setError("La imagen no puede superar los 2 MB.");
      return;
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setError("Formato no permitido. Usá JPG, PNG o WebP.");
      return;
    }
    setBusyId(product.id);
    setError("");
    setNotice("");
    const body = new FormData();
    body.append("file", file);
    body.append("product_id", product.id);
    const { error } = await inventario.functions.invoke("upload-product-image", { body });
    if (error)
      setError(`No se pudo subir la imagen de ${product.name}. Tu usuario debe tener rol admin.`);
    else {
      setNotice(`Imagen de ${product.name} guardada correctamente.`);
      await productsQuery.refetch();
    }
    setBusyId(null);
  };

  const deleteImage = async (product: AdminProduct) => {
    if (!window.confirm(`¿Eliminar la imagen de ${product.name}?`)) return;
    setBusyId(product.id);
    setError("");
    setNotice("");
    const { error } = await inventario.functions.invoke("delete-product-image", {
      body: { product_id: product.id },
    });
    if (error) setError(`No se pudo eliminar la imagen de ${product.name}.`);
    else {
      setNotice(`Imagen de ${product.name} eliminada.`);
      await productsQuery.refetch();
    }
    setBusyId(null);
  };

  return (
    <section>
      <div>
        <h2 className="font-display text-3xl font-bold tracking-tight">Imágenes de productos</h2>
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm text-black/55">Sesión iniciada como {email}</p>
            <p className="mt-1 text-xs text-black/45">
              JPG, PNG o WebP · máximo 2 MB · una imagen por producto
            </p>
          </div>
          <label className="relative block w-full sm:w-80">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-black/40" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Buscar producto o SKU…"
              className="h-11 w-full border border-black/15 bg-white pl-10 pr-3 text-sm outline-none focus:border-black"
            />
          </label>
        </div>
        {notice && (
          <div className="mb-5 border border-green-700/20 bg-green-50 p-3 text-sm text-green-800">
            {notice}
          </div>
        )}
        {error && (
          <div className="mb-5 border border-destructive/25 bg-destructive/5 p-3 text-sm text-destructive">
            {error}
          </div>
        )}
        {productsQuery.isLoading ? (
          <CenteredMessage message="Cargando productos…" />
        ) : productsQuery.error ? (
          <CenteredMessage message="No se pudieron cargar los productos." />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {products.map((product) => (
              <article key={product.id} className="flex gap-4 border border-black/10 bg-white p-4">
                <div className="flex size-24 shrink-0 items-center justify-center overflow-hidden bg-[#f4f4f2]">
                  {product.image_url ? (
                    <img
                      src={product.image_url}
                      alt={product.name}
                      className="h-full w-full object-contain p-1"
                    />
                  ) : (
                    <ImagePlus className="size-8 text-black/20" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="line-clamp-2 text-sm font-semibold leading-snug">
                    {product.name}
                  </h2>
                  <p className="mt-1 text-xs text-black/45">
                    {product.image_url ? "Con imagen" : "Sin imagen"}
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <label
                      className={`inline-flex cursor-pointer items-center gap-1.5 bg-black px-3 py-2 text-xs font-semibold text-white ${busyId === product.id ? "pointer-events-none opacity-50" : ""}`}
                    >
                      {product.image_url ? (
                        <Upload className="size-3.5" />
                      ) : (
                        <ImagePlus className="size-3.5" />
                      )}
                      {product.image_url ? "Reemplazar" : "Subir"}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="sr-only"
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          if (file) void uploadImage(product, file);
                          event.target.value = "";
                        }}
                      />
                    </label>
                    {product.image_url && (
                      <button
                        disabled={busyId === product.id}
                        onClick={() => void deleteImage(product)}
                        className="inline-flex items-center gap-1.5 border border-black/15 px-3 py-2 text-xs font-semibold hover:border-destructive hover:text-destructive disabled:opacity-50"
                      >
                        <Trash2 className="size-3.5" /> Eliminar
                      </button>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
