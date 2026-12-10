// Función de Vercel: POST /api/create-checkout
const { createCheckout, handler } = require('../lib/paykings');

module.exports = handler(async (body, headers) => createCheckout(body, headers));
