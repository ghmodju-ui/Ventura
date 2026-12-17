# VENTURA SPOTLESS CLEAN

Sitio web en español para la empresa de limpieza **VENTURA SPOTLESS CLEAN**: servicios, productos, carrito de compras y pago seguro con **Paykings Checkout**. Cada pago confirmado genera su **factura automática en Paykings**. Listo para publicarse en **Vercel**.

## Estructura

```
public/                 Página (lo que ve el cliente)
  index.html            Menú, portada, servicios, productos, nosotros, contacto
  styles.css            Diseño (colores al inicio del archivo)
  app.js                Catálogo, carrito, formulario y paso a Paykings
  products.json         Servicios y productos (precios en centavos)
  success.html          "¡Pago recibido!" (vacía el carrito)
  cancel.html           "Pago cancelado, no se realizó ningún cargo"
  logo.svg              Logo (esfera tipo perla naranja)
api/
  pay.js                Función de Vercel: cobra la tarjeta y crea la factura
  pay-config.js         Función de Vercel: clave pública para los campos de tarjeta
  create-checkout.js    (flujo anterior con página externa, ya no se usa)
  confirm-payment.js    (flujo anterior con página externa, ya no se usa)
lib/paykings.js         Lógica compartida con Paykings
server.js               Alternativa con Express para correrlo en tu computadora
vercel.json             Configuración de Vercel
test/                   Pruebas automáticas (npm test)
```

## Cómo funciona el pago

1. El cliente elige su plan y abre el carrito. **Ahí mismo paga**: lo primero que ve son los campos de **número de tarjeta, vencimiento y CVC** (obligatorios). Debajo están el nombre en la tarjeta y "Más datos" (correo, teléfono, dirección, fecha y hora del servicio), todos **opcionales**.
2. Los campos de tarjeta los dibuja Paykings dentro de la página (Collect.js). El número de tarjeta **nunca pasa por nuestro servidor**: Paykings devuelve un token de un solo uso.
3. El servidor (`/api/pay`) toma los precios de `products.json` (nunca del navegador), cobra el token en Paykings y, si el cliente dejó su correo, Paykings le manda el recibo.
4. Si el pago se aprueba y hay correo, se **crea la factura en Paykings** con el detalle de cada servicio/producto, marcada como `PAGADO - Transacción #…`, y se cierra. (Paykings exige correo para crear facturas.)

## Configurar Paykings (una sola vez)

En el panel de comerciante de Paykings:

1. **Settings → Security Keys**: copia la **Private Security Key** (con permisos de API e invoicing) y crea/copia una **Public Tokenization Key** (es la de Collect.js).
2. Pide a Paykings la **URL de su pasarela** (por ejemplo `https://secure.nmi.com` o la de su marca) y confirma que tu cuenta tenga **Collect.js** e **Invoicing** activos.
3. Si en Paykings tienes reglas que exigen dirección o código postal (AVS), quítalas o ponlas en "solo avisar", porque en el sitio esos datos son opcionales.

## Poner las claves en Vercel

Las claves **nunca** se escriben en el código. En Vercel: **Project → Settings → Environment Variables** y agrega:

| Variable | Valor |
|---|---|
| `PAYKINGS_SECURITY_KEY` | Private Security Key de Paykings |
| `PAYKINGS_TOKENIZATION_KEY` | Public Tokenization Key de Paykings (Collect.js) |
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

- **Precios y textos de servicios/productos**: `public/products.json` (precio en centavos: `12000` = $120.00).
- **Teléfono y correo**: en `public/index.html`, sección Contacto, reemplaza `[TELÉFONO]` y `[CORREO]` (también en los enlaces `tel:` y `mailto:`).
- **Colores**: al inicio de `public/styles.css`, variables `--c1`, `--c2` y `--c3`.
- **Logo**: reemplaza `public/logo.svg` (o usa `logo.png` y cambia las rutas en los `.html`).
