const test = require('node:test');
const assert = require('node:assert');
process.env.ORDER_SIGNING_SECRET = 'test-secret-test-secret-test-secret';
process.env.PAYKINGS_CHECKOUT_KEY = 'checkout_public_test';
process.env.PAYKINGS_SECURITY_KEY = 'sk_test';
process.env.PAYKINGS_TOKENIZATION_KEY = 'tok_test';
const pk = require('../lib/paykings');

const now = new Date();
const plusDays = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const base = () => ({
  items: [{ id: 'srv-residencial', quantity: 1 }, { id: 'prd-kit-hogar', quantity: 2 }],
  customer: { name: 'Ana Pérez', email: 'ana@example.com', phone: '787-555-1234', address: 'Calle 1', city: 'San Juan', state: 'PR', zip: '00901', country: 'Puerto Rico' },
  service: { date: plusDays(2), time: '10:00', notes: 'Perro amable' },
  acceptTerms: true,
});

test('precios salen del catálogo, no del navegador', () => {
  const b = base();
  b.items[0].price = 1;
  const o = pk.buildOrder(b, now);
  assert.strictEqual(o.total, 12000 + 2 * 3999);
});

test('valida cantidades 1..20 y artículos inexistentes', () => {
  for (const q of [0, 21, 1.5, -1, 'x']) {
    const b = base(); b.items[0].quantity = q;
    assert.throws(() => pk.buildOrder(b, now), /entre 1 y 20/);
  }
  const b = base(); b.items.push({ id: 'hack', quantity: 1 });
  assert.throws(() => pk.buildOrder(b, now), /no existe/);
});

test('valida formato si se escribe, pero todo es opcional', () => {
  let b = base(); b.customer.email = 'malo'; assert.throws(() => pk.buildOrder(b, now), /correo/);
  b = base(); b.customer = {}; b.service = null; delete b.acceptTerms;
  const o = pk.buildOrder(b, now);
  assert.deepStrictEqual(o.service, { date: '', time: '', notes: '' });
  const p = pk.invoiceParams(o, '9', 'paykings@example.com');
  assert.strictEqual(p.email, 'paykings@example.com');
  assert.ok(!('country' in p) && !('first_name' in p) && !('phone' in p));
  b = base(); b.customer.country = 'Marte'; assert.throws(() => pk.buildOrder(b, now), /país/);
  b = base(); b.service.date = plusDays(-1); assert.throws(() => pk.buildOrder(b, now), /mañana/);
  b = base(); b.service.time = '09:00'; assert.throws(() => pk.buildOrder(b, now), /hora/);
  b = base(); b.items = [{ id: 'prd-kit-hogar', quantity: 1 }]; b.service = null;
  assert.strictEqual(pk.buildOrder(b, now).service, null);
});

test('createCheckout arma lineItems con SKU y URLs', () => {
  const r = pk.createCheckout(base(), { host: 'ventura.vercel.app', 'x-forwarded-proto': 'https' });
  assert.deepStrictEqual(r.checkout.lineItems, [
    { lineItemType: 'purchase', sku: 'VSC-RES', quantity: 1 },
    { lineItemType: 'purchase', sku: 'VSC-KIT', quantity: 2 },
  ]);
  assert.strictEqual(r.checkout.successUrl, 'https://ventura.vercel.app/success.html?tid=(TRANSACTION_ID)');
  assert.strictEqual(r.checkoutKey, 'checkout_public_test');
});

test('el token firmado no se puede alterar', () => {
  const tok = pk.signOrder(pk.buildOrder(base()));
  const [p, s] = tok.split('.');
  const o = JSON.parse(Buffer.from(p, 'base64url').toString());
  o.total = 1;
  const forged = Buffer.from(JSON.stringify(o)).toString('base64url') + '.' + s;
  assert.throws(() => pk.verifyOrderToken(forged), /inválido/);
  assert.ok(pk.verifyOrderToken(tok).orderId);
});

const xml = (amount, cond = 'pendingsettlement', ok = '1') => `<?xml version="1.0"?><nm_response><transaction>
<transaction_id>123456789</transaction_id><condition>${cond}</condition><email>ana@example.com</email>
<action><amount>${amount}</amount><action_type>sale</action_type><date>20261210120000</date><success>${ok}</success></action>
</transaction></nm_response>`;

test('lee la respuesta XML de la consulta', () => {
  assert.strictEqual(pk.paidAmount(pk.parseTransaction(xml('199.98'))), 19998);
  assert.strictEqual(pk.paidAmount(pk.parseTransaction(xml('199.98', 'failed'))), 0);
  assert.strictEqual(pk.paidAmount(pk.parseTransaction(xml('199.98', 'pendingsettlement', '0'))), 0);
  assert.strictEqual(pk.parseTransaction('<nm_response></nm_response>'), null);
});

test('confirmPayment verifica monto y crea factura', async () => {
  const order = pk.buildOrder(base());
  const orderToken = pk.signOrder(order);
  let invoiced = null;
  const deps = {
    queryTransaction: async () => pk.parseTransaction(xml((order.total / 100).toFixed(2))),
    createPaidInvoice: async (o, tid) => { invoiced = { o, tid }; return { invoiceId: '777', closed: true }; },
  };
  const r = await pk.confirmPayment({ transactionId: '123456789', orderToken }, deps);
  assert.strictEqual(r.invoiceId, '777');
  assert.strictEqual(invoiced.tid, '123456789');

  const wrong = { ...deps, queryTransaction: async () => pk.parseTransaction(xml('1.00')) };
  await assert.rejects(pk.confirmPayment({ transactionId: '123456789', orderToken }, wrong), /no coincide/);
  await assert.rejects(pk.confirmPayment({ transactionId: 'abc', orderToken }, deps), /inválido/);
});

test('parámetros de factura incluyen detalle de cada artículo', () => {
  const o = pk.buildOrder(base());
  const p = pk.invoiceParams(o, '123');
  assert.strictEqual(p.invoicing, 'add_invoice');
  assert.strictEqual(p.amount, '199.98');
  assert.strictEqual(p.item_product_code_1, 'VSC-RES');
  assert.strictEqual(p.item_quantity_2, '2');
  assert.strictEqual(p.country, 'PR');
  assert.match(p.order_description, /PAGADO - Transacción Paykings #123/);
});

test('cobro en el carrito: solo token obligatorio, monto del catálogo', async () => {
  let sent = null;
  const ok = { postGateway: async (path, p) => { sent = p; return 'response=1&responsetext=SUCCESS&transactionid=555'; },
    createPaidInvoice: async () => ({ invoiceId: '42' }) };
  const b = { paymentToken: 'tok-abc', items: [{ id: 'srv-residencial', quantity: 1, price: 1 }] };
  const r = await pk.chargeCard(b, ok);
  assert.strictEqual(r.transactionId, '555');
  assert.strictEqual(r.invoiceId, null); // sin correo no hay factura
  assert.strictEqual(sent.amount, '120.00');
  assert.strictEqual(sent.payment_token, 'tok-abc');
  assert.strictEqual(sent.type, 'sale');
  assert.ok(!('email' in sent) && !('first_name' in sent));

  const r2 = await pk.chargeCard({ ...b, customer: { name: 'Ana Pérez', email: 'ana@example.com' } }, ok);
  assert.strictEqual(r2.invoiceId, '42');
  assert.strictEqual(sent.first_name, 'Ana');
  assert.strictEqual(sent.customer_receipt, 'true');

  await assert.rejects(pk.chargeCard({ items: b.items }, ok), /tarjeta/);
  const declined = { postGateway: async () => 'response=2&responsetext=DECLINE' };
  await assert.rejects(pk.chargeCard(b, declined), /no aprobado: DECLINE/);
});

test('payConfig devuelve la clave pública y Collect.js', () => {
  const c = pk.payConfig();
  assert.strictEqual(c.tokenizationKey, 'tok_test');
  assert.match(c.scriptUrl, /\/token\/Collect\.js$/);
});
