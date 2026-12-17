// Lógica compartida de pagos con Paykings (pasarela basada en NMI).
// La usan las funciones de Vercel (api/*.js) y server.js.
// Las claves SIEMPRE vienen de variables de entorno; nunca se escriben aquí.

const crypto = require('crypto');
const catalog = require('../public/products.json');

const COUNTRIES = {
  'Estados Unidos': 'US',
  'Puerto Rico': 'PR',
  'México': 'MX',
  'República Dominicana': 'DO',
  'Canadá': 'CA',
};
const TIMES = ['08:00', '10:00', '12:00', '14:00', '16:00'];
const MAX_QTY = 20;
const MAX_LINES = 20;
const ORDER_MAX_AGE_MS = 6 * 60 * 60 * 1000; // el pedido firmado vale 6 horas

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function env(name, fallback) {
  const v = process.env[name];
  return v === undefined || v === '' ? fallback : v;
}

function gatewayUrl() {
  return env('PAYKINGS_GATEWAY_URL', 'https://secure.nmi.com').replace(/\/+$/, '');
}

function requireEnv(name) {
  const v = env(name);
  if (!v || /REPLACE/i.test(v)) {
    throw new HttpError(500, `Falta configurar la variable de entorno ${name}.`);
  }
  return v;
}

function catalogIndex() {
  const map = new Map();
  for (const s of catalog.services) map.set(s.id, { ...s, kind: 'service' });
  for (const p of catalog.products) map.set(p.id, { ...p, kind: 'product' });
  return map;
}

const clean = (v, max = 120) => String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, max);
const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
const money = (cents) => (cents / 100).toFixed(2);

function todayISO(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

// Valida el carrito y los datos del cliente. Los precios salen de products.json, nunca del navegador.
function buildOrder(body, now = new Date()) {
  if (!body || typeof body !== 'object') throw new HttpError(400, 'Solicitud inválida.');
  const index = catalogIndex();

  if (!Array.isArray(body.items) || body.items.length === 0) throw new HttpError(400, 'El carrito está vacío.');
  if (body.items.length > MAX_LINES) throw new HttpError(400, 'Demasiados artículos en el carrito.');

  const merged = new Map();
  for (const raw of body.items) {
    const item = index.get(String(raw && raw.id));
    if (!item) throw new HttpError(400, 'Hay un artículo que no existe en el catálogo.');
    const qty = Number(raw.quantity);
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) {
      throw new HttpError(400, `La cantidad de "${item.name}" debe estar entre 1 y ${MAX_QTY}.`);
    }
    const prev = merged.get(item.id);
    const total = (prev ? prev.quantity : 0) + qty;
    if (total > MAX_QTY) throw new HttpError(400, `La cantidad de "${item.name}" debe estar entre 1 y ${MAX_QTY}.`);
    merged.set(item.id, { id: item.id, sku: item.sku, name: item.name, kind: item.kind, unitPrice: item.price, quantity: total });
  }
  const items = [...merged.values()];
  const total = items.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0);

  const c = body.customer || {};
  const customer = {
    name: clean(c.name, 80),
    email: clean(c.email, 120).toLowerCase(),
    phone: clean(c.phone, 30),
    address: clean(c.address, 120),
    address2: clean(c.address2, 60),
    city: clean(c.city, 60),
    state: clean(c.state, 60),
    zip: clean(c.zip, 15),
    country: clean(c.country, 40),
  };
// Todos los datos del cliente son opcionales; la tarjeta se pide en la página segura de Paykings.
  if (customer.email && !isEmail(customer.email)) throw new HttpError(400, 'El correo no es válido.');
  if (customer.phone && !/^[0-9+()\-.\s]{7,30}$/.test(customer.phone)) throw new HttpError(400, 'El teléfono no es válido.');
  if (customer.country && !COUNTRIES[customer.country]) throw new HttpError(400, 'Selecciona un país de la lista.');

  // Fecha, hora y notas del servicio también son opcionales.
  let service = null;
  if (items.some((i) => i.kind === 'service')) {
    const s = body.service || {};
    let date = clean(s.date, 10);
    let time = clean(s.time, 5);
    if (date) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) throw new HttpError(400, 'La fecha del servicio no es válida.');
      // El navegador exige "desde mañana"; aquí dejamos un día de margen por zonas horarias.
      const minDate = todayISO(new Date(now.getTime() - 24 * 60 * 60 * 1000));
      const maxDate = todayISO(new Date(now.getTime() + 366 * 24 * 60 * 60 * 1000));
      if (date <= minDate || date > maxDate) throw new HttpError(400, 'La fecha del servicio debe ser a partir de mañana.');
    }
    if (time && !TIMES.includes(time)) throw new HttpError(400, 'Elige una hora válida para el servicio.');
    service = { date, time, notes: clean(s.notes, 500) };
  }

  const orderId = 'VSC-' + now.getTime().toString(36).toUpperCase() + '-' + crypto.randomBytes(3).toString('hex').toUpperCase();
  return { orderId, createdAt: now.getTime(), items, total, currency: catalog.currency || 'usd', customer, service };
}

// Firma el pedido para que el navegador no pueda cambiarlo entre el pago y la confirmación.
function signOrder(order) {
  const secret = requireEnv('ORDER_SIGNING_SECRET');
  const payload = Buffer.from(JSON.stringify(order)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyOrderToken(token, now = Date.now()) {
  const secret = requireEnv('ORDER_SIGNING_SECRET');
  if (typeof token !== 'string' || !token.includes('.')) throw new HttpError(400, 'Pedido inválido.');
  const [payload, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  const a = Buffer.from(sig || '');
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw new HttpError(400, 'Pedido inválido.');
  const order = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  if (now - order.createdAt > ORDER_MAX_AGE_MS) throw new HttpError(400, 'El pedido expiró.');
  return order;
}

function siteOrigin(headers = {}) {
  const fixed = env('SITE_URL');
  if (fixed) return fixed.replace(/\/+$/, '');
  const host = headers['x-forwarded-host'] || headers.host || 'localhost:3000';
  const proto = headers['x-forwarded-proto'] || (/^localhost|^127\./.test(host) ? 'http' : 'https');
  return `${String(proto).split(',')[0]}://${String(host).split(',')[0]}`;
}

// Paso 1: valida el carrito y devuelve lo que el navegador necesita para abrir Paykings Checkout.
function createCheckout(body, headers) {
  const order = buildOrder(body);
  const checkoutKey = requireEnv('PAYKINGS_CHECKOUT_KEY');
  const origin = siteOrigin(headers);
  return {
    orderId: order.orderId,
    orderToken: signOrder(order),
    total: order.total,
    checkoutKey,
    scriptUrl: `${gatewayUrl()}/token/CollectCheckout.js`,
    checkout: {
      type: 'sale',
      // Los precios de cada SKU viven en el Product Manager de Paykings (iguales a products.json).
      lineItems: order.items.map((i) => ({ lineItemType: 'purchase', sku: i.sku, quantity: i.quantity })),
      collectShippingInfo: false,
      successUrl: `${origin}/success.html?tid=(TRANSACTION_ID)`,
      cancelUrl: `${origin}/cancel.html`,
      receipt: { showReceipt: false, redirectToSuccessUrl: true, sendToCustomer: true },
    },
  };
}

async function postGateway(path, params) {
  const res = await fetch(`${gatewayUrl()}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params).toString(),
  });
  if (!res.ok) throw new HttpError(502, `La pasarela respondió ${res.status}.`);
  return res.text();
}

const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`));
  return m ? m[1].trim() : '';
};

// Lee la transacción directamente en Paykings para confirmar que el pago es real.
function parseTransaction(xml) {
  const tx = tag(xml, 'transaction');
  if (!tx) return null;
  const actions = [...tx.matchAll(/<action>([\s\S]*?)<\/action>/g)].map((m) => ({
    type: tag(m[1], 'action_type'),
    amount: Math.round(parseFloat(tag(m[1], 'amount') || '0') * 100),
    success: tag(m[1], 'success') === '1',
    date: tag(m[1], 'date'),
  }));
  return {
    id: tag(tx, 'transaction_id'),
    condition: tag(tx, 'condition'),
    email: tag(tx, 'email'),
    actions,
  };
}

async function queryTransaction(transactionId) {
  const xml = await postGateway('/api/query.php', {
    security_key: requireEnv('PAYKINGS_SECURITY_KEY'),
    transaction_id: transactionId,
  });
  return parseTransaction(xml);
}

function paidAmount(tx) {
  if (!tx) return 0;
  const okConditions = ['pending', 'pendingsettlement', 'complete', 'in_progress'];
  if (!okConditions.includes(tx.condition)) return 0;
  const sale = tx.actions.find((a) => a.success && (a.type === 'sale' || a.type === 'capture'));
  return sale ? sale.amount : 0;
}

function invoiceParams(order, transactionId, fallbackEmail = '') {
  const [first = '', ...rest] = order.customer.name.split(/\s+/).filter(Boolean);
  const c = order.customer;
  const p = {
    security_key: requireEnv('PAYKINGS_SECURITY_KEY'),
    invoicing: 'add_invoice',
    amount: money(order.total),
    currency: String(order.currency).toUpperCase(),
    email: c.email || fallbackEmail,
    payment_terms: 'upon_receipt',
    orderid: order.orderId,
    ponumber: transactionId,
    order_description: [
      `PAGADO - Transacción Paykings #${transactionId}`,
      order.service && (order.service.date || order.service.time) ? `Servicio: ${order.service.date || 'fecha por confirmar'} ${order.service.time}`.trim() : '',
      order.service && order.service.notes ? `Notas: ${order.service.notes}` : '',
    ].filter(Boolean).join(' | ').slice(0, 255),
    first_name: first,
    last_name: rest.join(' '),
    address1: c.address,
    address2: c.address2,
    city: c.city,
    state: c.state,
    zip: c.zip,
    country: COUNTRIES[c.country],
    phone: c.phone,
  };
  // No mandamos campos vacíos a Paykings (todos los datos del cliente son opcionales).
  for (const k of Object.keys(p)) if (p[k] === undefined || p[k] === '') delete p[k];
  order.items.forEach((it, n) => {
    const i = n + 1;
    p[`item_product_code_${i}`] = it.sku;
    p[`item_description_${i}`] = it.name;
    p[`item_unit_cost_${i}`] = money(it.unitPrice);
    p[`item_quantity_${i}`] = String(it.quantity);
    p[`item_total_amount_${i}`] = money(it.unitPrice * it.quantity);
  });
  return p;
}

// Crea la factura en Paykings con el detalle del pedido y la cierra (ya está pagada).
async function createPaidInvoice(order, transactionId, fallbackEmail) {
  const params = invoiceParams(order, transactionId, fallbackEmail);
  if (!params.email) throw new HttpError(400, 'Sin correo del cliente: Paykings exige un correo para crear la factura.');
  const created = new URLSearchParams(await postGateway('/api/transact.php', params));
  if (created.get('response') !== '1') {
    throw new HttpError(502, `Paykings no creó la factura: ${created.get('responsetext') || 'error desconocido'}`);
  }
  const invoiceId = created.get('invoice_id');
  const closed = new URLSearchParams(await postGateway('/api/transact.php', {
    security_key: requireEnv('PAYKINGS_SECURITY_KEY'),
    invoicing: 'close_invoice',
    invoice_id: invoiceId,
  }));
  return { invoiceId, closed: closed.get('response') === '1' };
}

// Datos públicos para dibujar los campos de tarjeta de Paykings (Collect.js) en el carrito.
function payConfig() {
  return {
    tokenizationKey: requireEnv('PAYKINGS_TOKENIZATION_KEY'),
    scriptUrl: `${gatewayUrl()}/token/Collect.js`,
  };
}

function customerParams(order) {
  const c = order.customer;
  const [first = '', ...rest] = c.name.split(/\s+/).filter(Boolean);
  return {
    first_name: first,
    last_name: rest.join(' '),
    email: c.email,
    phone: c.phone,
    address1: c.address,
    address2: c.address2,
    city: c.city,
    state: c.state,
    zip: c.zip,
    country: COUNTRIES[c.country],
  };
}

function describe(order, transactionId) {
  return [
    transactionId ? `PAGADO - Transacción Paykings #${transactionId}` : 'VENTURA SPOTLESS CLEAN',
    order.service && (order.service.date || order.service.time) ? `Servicio: ${order.service.date || 'fecha por confirmar'} ${order.service.time}`.trim() : '',
    order.service && order.service.notes ? `Notas: ${order.service.notes}` : '',
  ].filter(Boolean).join(' | ').slice(0, 255);
}

function addItems(p, order) {
  order.items.forEach((it, n) => {
    const i = n + 1;
    p[`item_product_code_${i}`] = it.sku;
    p[`item_description_${i}`] = it.name;
    p[`item_unit_cost_${i}`] = money(it.unitPrice);
    p[`item_quantity_${i}`] = String(it.quantity);
    p[`item_total_amount_${i}`] = money(it.unitPrice * it.quantity);
  });
  return p;
}

const dropEmpty = (p) => {
  for (const k of Object.keys(p)) if (p[k] === undefined || p[k] === null || p[k] === '') delete p[k];
  return p;
};

function saleParams(order, paymentToken) {
  return addItems(dropEmpty({
    security_key: requireEnv('PAYKINGS_SECURITY_KEY'),
    type: 'sale',
    payment_token: paymentToken,
    amount: money(order.total),
    currency: String(order.currency).toUpperCase(),
    orderid: order.orderId,
    order_description: describe(order),
    customer_receipt: order.customer.email ? 'true' : '',
    ...customerParams(order),
  }), order);
}

// Cobro directo en el carrito: el navegador manda el token de Paykings y aquí se cobra.
// Los precios salen de products.json; el navegador no decide el monto.
async function chargeCard(body, deps = {}) {
  const post = deps.postGateway || postGateway;
  const invoice = deps.createPaidInvoice || createPaidInvoice;
  const order = buildOrder(body);
  const paymentToken = clean(body.paymentToken, 300);
  if (!paymentToken) throw new HttpError(400, 'Faltan los datos de la tarjeta.');

  const r = new URLSearchParams(await post('/api/transact.php', saleParams(order, paymentToken)));
  if (r.get('response') !== '1') {
    const why = r.get('responsetext') || 'la tarjeta fue rechazada';
    throw new HttpError(402, `Pago no aprobado: ${why}. Revisa los datos o usa otra tarjeta.`);
  }
  const transactionId = r.get('transactionid');

  let invoiceResult = { invoiceId: null, skipped: true };
  if (env('PAYKINGS_CREATE_INVOICE', 'true') === 'true' && order.customer.email) {
    try {
      invoiceResult = await invoice(order, transactionId);
    } catch (err) {
      // El cobro ya se hizo: no lo marcamos como fallido, solo avisamos en los registros.
      console.error('[factura]', err.message);
      invoiceResult = { invoiceId: null, error: true };
    }
  }

  return {
    ok: true,
    orderId: order.orderId,
    transactionId,
    total: order.total,
    invoiceId: invoiceResult.invoiceId,
  };
}

// (Flujo anterior con página externa de Paykings; se deja por compatibilidad.)
// Paso 2: tras volver de Paykings, verifica el pago y genera la factura.
async function confirmPayment(body, deps = {}) {
  const query = deps.queryTransaction || queryTransaction;
  const invoice = deps.createPaidInvoice || createPaidInvoice;
  const transactionId = clean(body && body.transactionId, 40);
  if (!/^\d{4,40}$/.test(transactionId)) throw new HttpError(400, 'Número de transacción inválido.');
  const order = verifyOrderToken(body && body.orderToken);

  const tx = await query(transactionId);
  const paid = paidAmount(tx);
  if (!paid) throw new HttpError(402, 'No encontramos un pago aprobado con ese número.');
  if (paid !== order.total) throw new HttpError(409, 'El monto pagado no coincide con el pedido.');

  let invoiceResult = { invoiceId: null, skipped: true };
  if (env('PAYKINGS_CREATE_INVOICE', 'true') === 'true') {
    try {
      invoiceResult = await invoice(order, transactionId, tx.email);
    } catch (err) {
      // El pago ya está hecho: no lo marcamos como fallido, solo avisamos en los registros.
      console.error('[factura]', err.message);
      invoiceResult = { invoiceId: null, error: true };
    }
  }

  return {
    ok: true,
    orderId: order.orderId,
    transactionId,
    total: order.total,
    email: order.customer.email,
    invoiceId: invoiceResult.invoiceId,
    invoiceError: Boolean(invoiceResult.error),
  };
}

// Adaptador común para Vercel y Express.
function handler(fn, method = 'POST') {
  return async (req, res) => {
    if (req.method !== method) {
      res.setHeader('Allow', method);
      return res.status(405).json({ error: 'Método no permitido.' });
    }
    try {
      let body = req.body;
      if (typeof body === 'string') body = JSON.parse(body || '{}');
      const result = await fn(body || {}, req.headers || {});
      res.status(200).json(result);
    } catch (err) {
      const status = err.status || 500;
      if (status >= 500) console.error(err);
      res.status(status).json({ error: status >= 500 && !err.status ? 'Error interno. Intenta de nuevo.' : err.message });
    }
  };
}

module.exports = {
  HttpError,
  payConfig,
  saleParams,
  chargeCard,
  buildOrder,
  signOrder,
  verifyOrderToken,
  createCheckout,
  parseTransaction,
  paidAmount,
  invoiceParams,
  confirmPayment,
  handler,
};
