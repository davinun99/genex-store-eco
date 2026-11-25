# Activar el checkout de Tiendy

El checkout consulta a Tiendy por medios de pago, cuentas, métodos de envío,
ciudades y totales. Las órdenes se crean en Tiendy; las transferencias permiten
adjuntar comprobante y los pagos con tarjeta redirigen a Stripe. El estado de
tarjeta se consulta a Tiendy al volver al sitio.

## Requisitos de la tienda Tiendy

1. Tener el plan Tiendy AI (PRO), que incluye la API de storefront.
2. Crear una clave publicable `pk_` en **Configuración → API**.
3. Registrar el origen exacto del sitio, por ejemplo `https://genexstore.com.py`.
   Para desarrollo, registrar también el origen local que se vaya a usar.
4. Configurar en Tiendy los métodos de pago, los métodos de envío, los datos de
   las cuentas y el catálogo que corresponde a los productos publicados aquí.

La clave secreta `sk_` no hace falta para el checkout de navegador y no debe
ponerse en variables `VITE_` ni en el frontend.

## Variables de entorno

Agregá las siguientes variables a `.env.local` para desarrollo, conservando las
variables que ya usa el proyecto:

- `VITE_TIENDY_PUBLISHABLE_KEY`: clave `pk_` de la tienda.
- `VITE_TIENDY_PRODUCT_MAP`: objeto JSON que relaciona cada producto de Inventario
  Amigo con su producto/SKU de Tiendy.

En producción, cargá esas mismas variables como variables de build del proyecto
en Cloudflare Pages/Lovable y volvé a desplegar.

Ejemplo de mapeo:

```json
{
  "id-del-producto-local:full": {
    "productId": "id-del-producto-tiendy"
  },
  "id-del-producto-local:5": {
    "productId": "id-del-producto-tiendy",
    "skuId": "id-del-sku-tiendy-5ml"
  }
}
```

La clave usa el `id` local del producto más `:full` para el producto completo o
`:<ml>` para una presentación de decant. Para productos con variantes, cada
entrada lleva el `skuId` correspondiente de Tiendy. Los ids de Tiendy se pueden
consultar en `GET /products`; no son los ids de Inventario Amigo.

Mientras no se configure una clave `pk_`, el checkout actual de transferencias
sigue activo. Cuando se configura la clave, el checkout de Tiendy toma su lugar;
si falta el mapeo para algún producto del carrito, se muestra un error antes de
crear el pedido.

## Límites importantes

- Tiendy vuelve a calcular el precio, las promociones, el envío y el total al
  cotizar y al crear el pedido. El sitio muestra el total de esa cotización.
- El pedido no reserva stock al cotizar; Tiendy valida el stock al finalizar.
- Stripe aparece solo si la tienda lo tiene disponible para la moneda y el monto.
- Una transferencia queda pendiente hasta que el pago se confirme desde Tiendy;
  subir el comprobante no marca la orden como pagada.
- Las órdenes nuevas se crean en Tiendy. La lista de pedidos local de Inventario
  Amigo no las recibe; para verlas ahí también habría que sumar una sincronización
  de pedidos por webhook.
- La URL de retorno debe conservar el mismo origen autorizado. La página consulta
  el estado real con Tiendy; el parámetro `status=success` por sí solo no confirma
  el pago.
