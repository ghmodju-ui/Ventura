// VENTURA SPOTLESS CLEAN · catálogo, carrito y pago con Paykings Checkout
(() => {
  const CART_KEY = 'vsc_cart';
  const $ = (s) => document.querySelector(s);
  const fmt = (cents) => '$' + (cents / 100).toFixed(2);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let catalog = new Map();
  let cart = load();

  function load() {
    try { return JSON.parse(localStorage.getItem(CART_KEY)) || {}; } catch { return {}; }
  }
  function save() { localStorage.setItem(CART_KEY, JSON.stringify(cart)); render(); }

  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => t.classList.remove('show'), 2200);
  }

  // ---------- Catálogo ----------
  function card(item, label) {
    return `
      <article class="card">
        <div class="card-icon">${esc(item.icon)}</div>
        <h3>${esc(item.name)}</h3>
        <p>${esc(item.description)}</p>
        <div class="card-bottom">
          <div class="price">${fmt(item.price)}<span class="unit">${esc(item.unit)}</span></div>
          <button class="btn btn-primary btn-sm" data-add="${esc(item.id)}">${label}</button>
        </div>
      </article>`;
  }

  async function loadCatalog() {
    const res = await fetch('products.json');
    const data = await res.json();
    data.services.forEach((s) => catalog.set(s.id, { ...s, kind: 'service' }));
    data.products.forEach((p) => catalog.set(p.id, { ...p, kind: 'product' }));
    $('#servicesGrid').innerHTML = data.services.map((s) => card(s, 'Reservar')).join('');
    $('#productsGrid').innerHTML = data.products.map((p) => card(p, 'Agregar')).join('');
    // Quita del carrito lo que ya no exista en el catálogo
    Object.keys(cart).forEach((id) => { if (!catalog.has(id)) delete cart[id]; });
    render();
  }

  function add(id) {
    const item = catalog.get(id);
    if (!item) return;
    cart[id] = Math.min((cart[id] || 0) + 1, 20);
    save();
    toast(`${item.name} agregado al carrito`);
    if (item.kind === 'service') openCart();
  }

  function change(id, delta) {
    const q = (cart[id] || 0) + delta;
    if (q <= 0) delete cart[id];
    else cart[id] = Math.min(q, 20);
    save();
  }

  // ---------- Carrito ----------
  function lines() {
    return Object.entries(cart)
      .filter(([id]) => catalog.has(id))
      .map(([id, quantity]) => ({ ...catalog.get(id), quantity }));
  }
  const total = () => lines().reduce((s, l) => s + l.price * l.quantity, 0);
  const hasService = () => lines().some((l) => l.kind === 'service');

  function render() {
    const ls = lines();
    $('#cartCount').textContent = ls.reduce((s, l) => s + l.quantity, 0);
    $('#cartTotal').textContent = fmt(total());
    $('#payBtn').disabled = ls.length === 0;
    $('#payBtn').textContent = ls.length ? `🔒 Pagar ${fmt(total())}` : '🔒 Pagar';
    $('#payBox').classList.toggle('hidden', ls.length === 0);
    $('#cartItems').innerHTML = ls.length
      ? ls.map((l) => `
        <div class="cart-item">
          <div class="ci-icon">${esc(l.icon)}</div>
          <div><h5>${esc(l.name)}</h5><small>${fmt(l.price)} ${esc(l.unit)}</small></div>
          <div class="qty">
            <button data-minus="${esc(l.id)}" aria-label="Quitar uno">−</button>
            <span>${l.quantity}</span>
            <button data-plus="${esc(l.id)}" aria-label="Agregar uno">+</button>
          </div>
        </div>`).join('')
      : '<p class="cart-empty">Tu carrito está vacío.<br>Agrega un servicio o producto ✨</p>';
    $('#serviceFields').classList.toggle('hidden', !hasService());
  }

  function openCart() {
    setupCardFields();
    $('#cart').classList.add('open');
    $('#cart').setAttribute('aria-hidden', 'false');
    $('#overlay').classList.add('show');
  }
  function closeCart() {
    $('#cart').classList.remove('open');
    $('#cart').setAttribute('aria-hidden', 'true');
    $('#overlay').classList.remove('show');
  }
  // ---------- Formulario y pago ----------
  function tomorrow() {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function validate(form) {
    const err = $('#formError');
    err.textContent = '';
    form.querySelectorAll('.invalid').forEach((el) => el.classList.remove('invalid'));
    // Lo único obligatorio es la tarjeta (lo valida Paykings). Aquí solo revisamos el formato de lo opcional.
    if (form.elements.email.value.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.elements.email.value.trim())) {
      form.elements.email.classList.add('invalid'); err.textContent = 'Escribe un correo válido o déjalo vacío.'; return false;
    }
    if (hasService() && form.elements.date.value && form.elements.date.value < tomorrow()) {
      form.elements.date.classList.add('invalid'); err.textContent = 'La fecha debe ser a partir de mañana.'; return false;
    }
    return true;
  }

  // ---------- Campos de tarjeta de Paykings (Collect.js) ----------
  // Paykings dibuja los campos de tarjeta, vencimiento y CVC dentro de la página.
  // Nosotros solo recibimos un "token" de un solo uso; el número nunca toca nuestro servidor.
  let cardSetup = null;
  const cardValid = { ccnumber: false, ccexp: false, cvv: false };

  function setupCardFields() {
    if (cardSetup) return cardSetup;
    cardSetup = (async () => {
      const res = await fetch('/api/pay-config');
      const cfg = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(cfg.error || 'El pago no está configurado todavía.');
      await new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = cfg.scriptUrl;
        s.setAttribute('data-tokenization-key', cfg.tokenizationKey);
        s.onload = resolve;
        s.onerror = () => reject(new Error('No se pudo conectar con Paykings.'));
        document.head.appendChild(s);
      });
      window.CollectJS.configure({
        variant: 'inline',
        styleSniffer: false,
        customCss: { 'font-size': '15px', color: '#2a1606' },
        invalidCss: { color: '#c0392b' },
        placeholderCss: { color: '#b3a497' },
        fields: {
          ccnumber: { selector: '#ccnumber', title: 'Número de tarjeta', placeholder: '1234 5678 9012 3456' },
          ccexp: { selector: '#ccexp', title: 'Vencimiento', placeholder: 'MM / AA' },
          cvv: { selector: '#cvv', title: 'CVC', placeholder: '123', display: 'required' },
        },
        validationCallback: (field, valid) => {
          cardValid[field] = valid;
          const box = document.getElementById(field);
          if (box) box.classList.toggle('invalid', !valid);
        },
        timeoutDuration: 15000,
        timeoutCallback: () => failPay('Paykings tardó demasiado. Revisa los datos de la tarjeta e intenta otra vez.'),
        callback: (response) => charge(response.token),
      });
    })().catch((e) => { cardSetup = null; $('#formError').textContent = e.message; throw e; });
    return cardSetup;
  }

  function failPay(msg) {
    $('#formError').textContent = msg;
    $('#payBtn').disabled = false;
    $('#payBtn').textContent = `🔒 Pagar ${fmt(total())}`;
  }

  function payload(token) {
    const f = $('#payForm').elements;
    return {
      paymentToken: token,
      items: lines().map((l) => ({ id: l.id, quantity: l.quantity })),
      customer: {
        name: f.name.value, email: f.email.value, phone: f.phone.value,
        address: f.address.value, address2: f.address2.value, city: f.city.value,
        state: f.state.value, zip: f.zip.value, country: f.country.value,
      },
      service: hasService() ? { date: f.date.value, time: f.time.value, notes: f.notes.value } : null,
    };
  }

  async function charge(token) {
    try {
      const res = await fetch('/api/pay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload(token)),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'No se pudo completar el pago.');
      cart = {};
      localStorage.removeItem(CART_KEY);
      const q = new URLSearchParams({ order: data.orderId, tid: data.transactionId, total: (data.total / 100).toFixed(2) });
      if (data.invoiceId) q.set('invoice', data.invoiceId);
      location.href = `success.html?${q}`;
    } catch (err) {
      if (window.CollectJS && window.CollectJS.clearInputs) window.CollectJS.clearInputs();
      failPay(err.message);
    }
  }

  async function pay(e) {
    e.preventDefault();
    const form = e.target;
    if (!lines().length || !validate(form)) return;
    try { await setupCardFields(); } catch { return; }
    const missing = Object.entries(cardValid).filter(([, ok]) => !ok).map(([k]) => k);
    if (missing.length) {
      missing.forEach((k) => document.getElementById(k).classList.add('invalid'));
      $('#formError').textContent = 'Escribe el número de tarjeta, la fecha de vencimiento y el CVC.';
      return;
    }
    const btn = $('#payBtn');
    btn.disabled = true;
    btn.textContent = 'Procesando pago…';
    window.CollectJS.startPaymentRequest();
  }

  // ---------- Eventos ----------
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-add],[data-plus],[data-minus]');
    if (!t) return;
    if (t.dataset.add) add(t.dataset.add);
    if (t.dataset.plus) change(t.dataset.plus, 1);
    if (t.dataset.minus) change(t.dataset.minus, -1);
  });
  $('#openCart').addEventListener('click', openCart);
  $('#closeCart').addEventListener('click', closeCart);
  $('#overlay').addEventListener('click', closeCart);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeCart(); });
  $('#payForm').addEventListener('submit', pay);

  const burger = $('#hamburger');
  burger.addEventListener('click', () => {
    const open = $('#navLinks').classList.toggle('open');
    burger.classList.toggle('open', open);
    burger.setAttribute('aria-expanded', String(open));
  });
  $('#navLinks').addEventListener('click', (e) => {
    if (e.target.tagName === 'A') { $('#navLinks').classList.remove('open'); burger.classList.remove('open'); }
  });

  $('#payForm').elements.date.min = tomorrow();
  $('#year').textContent = new Date().getFullYear();
  loadCatalog().catch(() => toast('No se pudo cargar el catálogo.'));
})();
