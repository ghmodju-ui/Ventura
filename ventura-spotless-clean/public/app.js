// VENTURA SPOTLESS CLEAN · catálogo, carrito y pago con Paykings Checkout
(() => {
  const CART_KEY = 'vsc_cart';
  const ORDER_KEY = 'vsc_pending_order';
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
    $('#cartTotal2').textContent = fmt(total());
    $('#goStep2').disabled = ls.length === 0;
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
    if (!ls.length) showStep(1);
  }

  function openCart() {
    $('#cart').classList.add('open');
    $('#cart').setAttribute('aria-hidden', 'false');
    $('#overlay').classList.add('show');
  }
  function closeCart() {
    $('#cart').classList.remove('open');
    $('#cart').setAttribute('aria-hidden', 'true');
    $('#overlay').classList.remove('show');
  }
  function showStep(n) {
    $('#step1').classList.toggle('hidden', n !== 1);
    $('#step2').classList.toggle('hidden', n !== 2);
    $('#cartTitle').textContent = n === 1 ? 'Tu carrito' : 'Datos para el pago';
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
    const required = ['name', 'email', 'phone', 'address', 'city', 'state', 'zip', 'country'];
    if (hasService()) required.push('date', 'time');
    let bad = null;
    for (const name of required) {
      const el = form.elements[name];
      if (!el.value.trim()) { el.classList.add('invalid'); bad = bad || el; }
    }
    if (bad) { err.textContent = 'Completa los campos marcados.'; bad.focus(); return false; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.elements.email.value.trim())) {
      form.elements.email.classList.add('invalid'); err.textContent = 'Escribe un correo válido.'; return false;
    }
    if (hasService() && form.elements.date.value < tomorrow()) {
      form.elements.date.classList.add('invalid'); err.textContent = 'La fecha debe ser a partir de mañana.'; return false;
    }
    if (!form.elements.acceptTerms.checked) { err.textContent = 'Debes aceptar los términos y la política de cancelación.'; return false; }
    return true;
  }

  function loadCheckoutScript(src, key) {
    return new Promise((resolve, reject) => {
      if (window.CollectCheckout) return resolve();
      const s = document.createElement('script');
      s.src = src;
      s.setAttribute('data-checkout-key', key);
      s.onload = () => (window.CollectCheckout ? resolve() : reject(new Error('Paykings Checkout no cargó.')));
      s.onerror = () => reject(new Error('No se pudo conectar con Paykings.'));
      document.head.appendChild(s);
    });
  }

  async function pay(e) {
    e.preventDefault();
    const form = e.target;
    if (!validate(form)) return;
    const btn = $('#payBtn');
    btn.disabled = true;
    btn.textContent = 'Conectando con Paykings…';
    const f = form.elements;
    const payload = {
      items: lines().map((l) => ({ id: l.id, quantity: l.quantity })),
      customer: {
        name: f.name.value, email: f.email.value, phone: f.phone.value,
        address: f.address.value, address2: f.address2.value, city: f.city.value,
        state: f.state.value, zip: f.zip.value, country: f.country.value,
      },
      service: hasService() ? { date: f.date.value, time: f.time.value, notes: f.notes.value } : null,
      acceptTerms: f.acceptTerms.checked,
    };
    try {
      const res = await fetch('/api/create-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'No se pudo iniciar el pago.');
      localStorage.setItem(ORDER_KEY, JSON.stringify({ orderId: data.orderId, orderToken: data.orderToken, total: data.total }));
      await loadCheckoutScript(data.scriptUrl, data.checkoutKey);
      // Lleva al cliente a la página segura de Paykings (aquí nunca se pide la tarjeta).
      window.CollectCheckout.redirectToCheckout(data.checkout);
    } catch (err) {
      $('#formError').textContent = err.message;
      btn.disabled = false;
      btn.textContent = '🔒 Pagar con Paykings';
    }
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
  $('#goStep2').addEventListener('click', () => showStep(2));
  $('#backStep1').addEventListener('click', () => showStep(1));
  $('#step2').addEventListener('submit', pay);

  const burger = $('#hamburger');
  burger.addEventListener('click', () => {
    const open = $('#navLinks').classList.toggle('open');
    burger.classList.toggle('open', open);
    burger.setAttribute('aria-expanded', String(open));
  });
  $('#navLinks').addEventListener('click', (e) => {
    if (e.target.tagName === 'A') { $('#navLinks').classList.remove('open'); burger.classList.remove('open'); }
  });

  $('#step2').elements.date.min = tomorrow();
  $('#year').textContent = new Date().getFullYear();
  loadCatalog().catch(() => toast('No se pudo cargar el catálogo.'));
})();
