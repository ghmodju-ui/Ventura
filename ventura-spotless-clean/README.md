# VENTURA SPOTLESS CLEAN

Sitio web en español para la empresa de limpieza **VENTURA SPOTLESS CLEAN**: servicios, productos, carrito de compras y pago seguro con **Paykings Checkout**. Cada pago confirmado genera su **factura automática en Paykings**. Listo para publicarse en **Vercel**.

## Estructura

```
public/                 Página (lo que ve el cliente)
  index.html            Menú, portada, servicios, productos, nosotros, contacto
  styles.css            Diseño (colores al inicio del archivo)
  app.js                Catálogo, carrito, formulario y paso a Paykings
  products.json         Servicios y productos (precios en centavos)
  success.html          "¡Pago recibido!" (verifica el pago y vacía el carrito)
  cancel.html           "Pago cancelado, no se realizó ningún cargo"
  logo.svg              Logo (esfera tipo perla naranja)
api/
  create-checkout.js    Función de Vercel: valida el carrito y prepara el pago
  confirm-payment.js    Función de Vercel: verifica el pago y crea la factura
lib/paykings.js         Lógica compartida con Paykings
server.js               Alternativa con Express para correrlo en tu computadora
vercel.json             Configuración de Vercel
test/                   Pruebas automáticas (npm test)
```

## Cómo funciona el pago

1. El cliente llena el carrito y sus datos. El botón **🔒 Pagar con Paykings** llama a `/api/create-checkout`.
2. El servidor toma los precios de `products.json` (nunca del navegador), valida cantidades (1 a 20), correo y campos obligatorios, y firma el pedido.
3. El cliente pasa a la **página segura de Paykings** (Collect Checkout). Nuestra página **nunca pide el número de tarjeta**. Paykings envía el recibo al correo del cliente.
4. Paykings regresa a `success.html?tid=…`. La página llama a `/api/confirm-payment`, que **consulta la transacción en Paykings**, comprueba que el monto coincide con el pedido y entonces **crea la factura** en Paykings con el detalle de cada servicio/producto, los datos del cliente, la fecha, la hora y las notas, marcada como `PAGADO - Transacción #…`, y la cierra.

## Configurar Paykings (una sola vez)

En el panel de comerciante de Paykings:

1. **Product Manager**: crea un producto por cada artículo con **el mismo SKU y precio** de `products.json`:

   | SKU | Artículo | Precio |
   |---|---|---|
   | VSC-RES | Limpieza Residencial | 120.00 |
   | VSC-PRO | Limpieza Profunda | 220.00 |
   | VSC-OFI | Limpieza de Oficinas | 180.00 |
   | VSC-MUD | Limpieza de Mudanza | 280.00 |
   | VSC-ALF | Alfombras y Tapicería | 95.00 |
   | VSC-POS | Post-Construcción | 350.00 |
   | VSC-KIT | Kit Hogar | 39.99 |
   | VSC-MIC | Paños Microfibra (12) | 18.99 |
   | VSC-ARO | Aromatizante | 14.99 |

2. **Collect Checkout → URL Allowlist**: agrega `https://TU-DOMINIO/success.html` y `https://TU-DOMINIO/cancel.html`.
3. **Settings → Security Keys**: copia la **Private Security Key** (con permisos de API e invoicing) y la **Checkout Public Key**.
4. Pide a Paykings la **URL de su pasarela** (por ejemplo `https://secure.nmi.com` o la de su marca) y confirma que tu cuenta tenga **Collect Checkout** e **Invoicing** activos.

## Poner las claves en Vercel

Las claves **nunca** se escriben en el código. En Vercel: **Project → Settings → Environment Variables** y agrega:

| Variable | Valor |
|---|---|
| `PAYKINGS_SECURITY_KEY` | Private Security Key de Paykings |
| `PAYKINGS_CHECKOUT_KEY` | Checkout Public Key de Paykings |
| `PAYKINGS_GATEWAY_URL` | URL de la pasarela (sin `/` al final) |
| `ORDER_SIGNING_SECRET` | Un texto largo y aleatorio inventado por ti (32+ caracteres) |
| `PAYKINGS_CREATE_INVOICE` | `true` (pon `false` si no quieres facturas automáticas) |
| `SITE_URL` | Opcional: `https://tu-dominio.com` |

Después ve a **Deployments → Redeploy** para que tome las variables.

## Publicar en Vercel

1. Sube este proyecto a tu repositorio de GitHub.
2. En [vercel.com](https://vercel.com) → **Add New → Project** → importa el repositorio.
3. Framework Preset: **Other**. No cambies nada más (`vercel.json` ya indica la carpeta `public` y las funciones en `api/`).
4. Agrega las variables de entorno y publica.

## Probar

- Pide a Paykings una **cuenta de prueba (sandbox)** y usa su URL y claves de prueba en las variables. Usa las tarjetas de prueba que te den (en pasarelas NMI suele ser `4111 1111 1111 1111`, cualquier fecha futura y CVV).
- En tu computadora: copia `.env.example` a `.env`, llena los valores, y corre `npm install` y `npm start`. Abre http://localhost:3000.
- Pruebas automáticas: `npm test`.

## Cambiar precios, contacto y colores

- **Precios y textos de servicios/productos**: `public/products.json` (precio en centavos: `12000` = $120.00). Si cambias un precio, cámbialo también en el Product Manager de Paykings con el mismo SKU; si no coinciden, el pago no se confirma.
- **Teléfono y correo**: en `public/index.html`, sección Contacto, reemplaza `[TELÉFONO]` y `[CORREO]` (también en los enlaces `tel:` y `mailto:`).
- **Colores**: al inicio de `public/styles.css`, variables `--c1`, `--c2` y `--c3`.
- **Logo**: reemplaza `public/logo.svg` (o usa `logo.png` y cambia las rutas en los `.html`).
