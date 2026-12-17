// Función de Vercel: GET /api/pay-config
// Devuelve la clave pública para dibujar los campos de tarjeta de Paykings.
const { payConfig, handler } = require('../lib/paykings');

module.exports = handler(async () => payConfig(), 'GET');
