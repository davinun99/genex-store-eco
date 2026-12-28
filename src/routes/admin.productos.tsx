import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Session } from "@supabase/supabase-js";
import { ArrowLeft, Images, LayoutDashboard, LogOut, Percent, RefreshCw } from "lucide-react";
import { inventario } from "@/integrations/inventario/client";
import { getEcommerceMe } from "@/integrations/inventario/ecommerce-api";
import { OrdersDashboard } from "./admin-productos/-orders-dashboard";
import { ProductDiscountManager } from "./admin-productos/-discount-manager";
import { ProductImageManager } from "./admin-productos/-image-manager";
import { ProductSyncManager } from "./admin-productos/-sync-manager";
import { CenteredMessage } from "./admin-productos/-shared";

type AdminSection = "orders" | "discounts" | "images" | "sync";

export const Route = createFileRoute("/admin/productos")({
  component: AdminProductsPage,
});

function AdminProductsPage() {
  const [session, setSession] = useState<Session | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);

  useEffect(() => {
    void inventario.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setCheckingSession(false);
    });
    const { data } = inventario.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setCheckingSession(false);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  if (checkingSession) {
    return <CenteredMessage message="Verificando sesión…" />;
  }

  if (!session) {
    return <AdminLogin />;
  }

  return <AdminPanel session={session} />;
}

function AdminLogin() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const login = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    const { error } = await inventario.auth.signInWithPassword({ email, password });
    if (error) setError("No pudimos iniciar sesión. Verificá tu correo y contraseña.");
    setSubmitting(false);
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f4f4f2] px-4">
      <div className="w-full max-w-md border border-black/10 bg-white p-7 shadow-sm sm:p-10">
        <Link
          to="/"
          className="mb-8 inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-black/55 hover:text-black"
        >
          <ArrowLeft className="size-4" /> Volver a la tienda
        </Link>
        <p className="text-[10px] font-semibold uppercase tracking-[0.28em] text-black/45">
          Acceso privado
        </p>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-tight">
          Panel administrativo
        </h1>
        <p className="mt-2 text-sm text-black/55">Ingresá con tu usuario de Inventario Amigo.</p>
        <form onSubmit={login} className="mt-7 space-y-4">
          <label className="block text-xs font-semibold uppercase tracking-wider">
            Correo
            <input
              type="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="mt-2 h-11 w-full border border-black/20 px-3 text-sm font-normal normal-case tracking-normal outline-none focus:border-black"
            />
          </label>
          <label className="block text-xs font-semibold uppercase tracking-wider">
            Contraseña
            <input
              type="password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="mt-2 h-11 w-full border border-black/20 px-3 text-sm font-normal normal-case tracking-normal outline-none focus:border-black"
            />
          </label>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <button
            disabled={submitting}
            className="h-11 w-full bg-black text-sm font-semibold text-white transition hover:bg-black/80 disabled:opacity-50"
          >
            {submitting ? "Ingresando…" : "Ingresar"}
          </button>
        </form>
      </div>
    </main>
  );
}

function AdminPanel({ session }: { session: Session }) {
  const [section, setSection] = useState<AdminSection>("orders");
  const permissionsQuery = useQuery({
    queryKey: ["ecommerce-me", session.user.id],
    queryFn: () => getEcommerceMe(session),
  });
  const access = permissionsQuery.data;
  const canManageOrders = Boolean(
    access?.roles.some((role) => ["admin", "ecommerce_manager"].includes(role)) ||
    access?.permissions.includes("ecommerce.orders.read") ||
    access?.sections.some((value) => /pedido|order/i.test(value)),
  );
  const canManageImages = Boolean(
    access?.roles.some((role) =>
      ["admin", "ecommerce_manager", "supervisor", "vendedor", "seller"].includes(role),
    ) ||
    access?.permissions.includes("products.images.manage") ||
    access?.sections.some((value) => /imagen|image|foto|product/i.test(value)),
  );
  const canManageDiscounts = Boolean(
    access?.roles.some((role) => ["admin", "ecommerce_manager"].includes(role)) ||
    access?.permissions.some((value) => /product.*(price|discount|update)/i.test(value)) ||
    access?.sections.some((value) => /precio|descuento|discount/i.test(value)),
  );
  const canManageSync = Boolean(
    access?.roles.some((role) => ["admin", "ecommerce_manager"].includes(role)),
  );

  useEffect(() => {
    if (!access || canManageOrders) return;
    if (canManageDiscounts) setSection("discounts");
    else if (canManageImages) setSection("images");
    else if (canManageSync) setSection("sync");
  }, [access, canManageDiscounts, canManageImages, canManageOrders, canManageSync]);

  if (permissionsQuery.isLoading) return <CenteredMessage message="Cargando permisos…" />;
  if (
    permissionsQuery.error ||
    (!canManageOrders && !canManageDiscounts && !canManageImages && !canManageSync)
  ) {
    return (
      <CenteredMessage message="Tu usuario no tiene permisos para acceder al panel del e-commerce." />
    );
  }

  return (
    <main className="min-h-screen bg-[#f4f4f2]">
      <header className="border-b border-black/10 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-5 sm:px-6 lg:px-8">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.25em] text-black/45">
              Panel administrativo
            </p>
            <h1 className="font-display text-2xl font-bold">GENEX Store</h1>
          </div>
          <button
            onClick={() => void inventario.auth.signOut()}
            className="inline-flex items-center gap-2 border border-black/20 px-3 py-2 text-xs font-semibold hover:border-black"
          >
            <LogOut className="size-4" /> Salir
          </button>
        </div>
      </header>
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        <nav
          className="mb-7 grid grid-cols-2 gap-2 border border-black/10 bg-white p-1.5 sm:flex sm:w-fit"
          aria-label="Secciones administrativas"
        >
          {canManageOrders && (
            <AdminNavButton
              active={section === "orders"}
              onClick={() => setSection("orders")}
              icon={<LayoutDashboard className="size-4" />}
              label="Pedidos"
            />
          )}
          {canManageImages && (
            <AdminNavButton
              active={section === "images"}
              onClick={() => setSection("images")}
              icon={<Images className="size-4" />}
              label="Cargar fotos"
            />
          )}
          {canManageDiscounts && (
            <AdminNavButton
              active={section === "discounts"}
              onClick={() => setSection("discounts")}
              icon={<Percent className="size-4" />}
              label="Descuentos"
            />
          )}
          {canManageSync && (
            <AdminNavButton
              active={section === "sync"}
              onClick={() => setSection("sync")}
              icon={<RefreshCw className="size-4" />}
              label="Sincronizar"
            />
          )}
        </nav>
        {section === "orders" && canManageOrders ? (
          <OrdersDashboard session={session} />
        ) : section === "discounts" && canManageDiscounts ? (
          <ProductDiscountManager
            session={session}
            isAdmin={access?.roles.some((role) => role.toLowerCase() === "admin")}
          />
        ) : section === "sync" && canManageSync ? (
          <ProductSyncManager session={session} />
        ) : (
          <ProductImageManager email={session.user.email ?? "Admin"} session={session} />
        )}
      </div>
    </main>
  );
}

function AdminNavButton({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      onClick={onClick}
      className={`inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold transition ${active ? "bg-black text-white" : "text-black/55 hover:bg-black/5 hover:text-black"}`}
    >
      {icon}
      {label}
    </button>
  );
}
