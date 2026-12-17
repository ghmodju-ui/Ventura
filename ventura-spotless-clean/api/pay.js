// Función de Vercel: POST /api/pay
// Cobra con el token de tarjeta de Paykings y crea la factura automática.
const { chargeCard, handler } = require('../lib/paykings');

module.exports = handler(async (body) => chargeCard(body));
