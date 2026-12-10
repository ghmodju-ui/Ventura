// Función de Vercel: POST /api/confirm-payment
// Verifica el pago en Paykings y genera la factura automática.
const { confirmPayment, handler } = require('../lib/paykings');

module.exports = handler(async (body) => confirmPayment(body));
