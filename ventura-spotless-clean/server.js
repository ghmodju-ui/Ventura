// Alternativa para correr el sitio en tu computadora: npm install && npm start
require('dotenv').config();
const path = require('path');
const express = require('express');
const createCheckout = require('./api/create-checkout');
const confirmPayment = require('./api/confirm-payment');
const pay = require('./api/pay');
const payConfig = require('./api/pay-config');

const app = express();
app.use(express.json({ limit: '50kb' }));
app.all('/api/create-checkout', createCheckout);
app.all('/api/confirm-payment', confirmPayment);
app.all('/api/pay', pay);
app.all('/api/pay-config', payConfig);
app.use(express.static(path.join(__dirname, 'public')));

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`VENTURA SPOTLESS CLEAN en http://localhost:${port}`));
