/**
 * Entry point — Express server
 *
 * Routes:
 *   /api/payment/*        — QR create / cancel / status
 *   /health               — Health check
 *   /*                    — Static files from /public
 */

require('dotenv').config();

const express = require('express');
const helmet  = require('helmet');
const morgan  = require('morgan');

const paymentRoutes = require('./routes/payment');

const app  = express();
const PORT = process.env.PORT || 3000;

// ─── Security headers ─────────────────────────────────────────────────────────
app.use(helmet({ contentSecurityPolicy: false }));

// ─── Logging ──────────────────────────────────────────────────────────────────
app.use(morgan('dev'));

// ─── Body parsers ─────────────────────────────────────────────────────────────
app.use(express.json());

// ─── Static files ────────────────────────────────────────────────────────────
app.use(express.static('public'));

// ─── API routes ──────────────────────────────────────────────────────────────
app.use('/api/payment', paymentRoutes);

// ─── Health check ─────────────────────────────────────────────────────────────
app.get('/health', (_req, res) =>
  res.json({
    status:      'ok',
    razorpayKey: process.env.RAZORPAY_KEY_ID ? 'set' : 'MISSING',
  })
);

// ─── Global error handler ─────────────────────────────────────────────────────
// Catches anything passed to next(err) in route handlers
// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  console.error('[server] Unhandled error:', err);
  res.status(500).json({ success: false, error: 'Internal server error.' });
});

// ─── Start ────────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\nRazorpay QR server running at http://localhost:${PORT}`);
  console.log(`  Razorpay key : ${process.env.RAZORPAY_KEY_ID || '⚠  NOT SET'}`);
  console.log(`  QR expiry    : ${process.env.QR_EXPIRY_MINUTES || 10} min\n`);
});
