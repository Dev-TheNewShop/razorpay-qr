/**
 * Thin wrapper around the Razorpay Node SDK.
 *
 * All amounts going INTO Razorpay are in paise (1 INR = 100 paise).
 * All amounts coming OUT are also in paise — callers must divide by 100 for display.
 *
 * Razorpay QR Code docs:
 *   https://razorpay.com/docs/payments/qr-codes/apis/
 */

const Razorpay = require('razorpay');

if (!process.env.RAZORPAY_KEY_ID || process.env.RAZORPAY_KEY_ID.includes('PLACEHOLDER')) {
  console.warn('[razorpay] WARNING: RAZORPAY_KEY_ID is not set. Copy .env.example → .env and fill in real keys.');
}
if (!process.env.RAZORPAY_KEY_SECRET || process.env.RAZORPAY_KEY_SECRET.includes('PLACEHOLDER')) {
  console.warn('[razorpay] WARNING: RAZORPAY_KEY_SECRET is not set.');
}

const client = new Razorpay({
  key_id:     process.env.RAZORPAY_KEY_ID     || 'rzp_test_PLACEHOLDER',
  key_secret: process.env.RAZORPAY_KEY_SECRET || 'PLACEHOLDER',
});

// Expiry window in seconds, sourced from env (default 10 min).
// Razorpay requires close_by to be at least 1 minute in the future.
const QR_EXPIRY_SECONDS = Math.max(
  60,
  (parseInt(process.env.QR_EXPIRY_MINUTES, 10) || 10) * 60
);

// ─── QR Code Operations ───────────────────────────────────────────────────────

/**
 * Creates a single-use UPI QR code for an exact amount.
 *
 * @param {number} amountINR  - Amount in rupees (e.g. 149.50)
 * @param {string} [description]
 * @returns {Promise<RazorpayQRCode>}
 *
 * Key response fields:
 *   id         — QR code ID, used for all subsequent operations
 *   image_url  — PNG image URL to display to the user
 *   status     — "active" initially
 *   payment_amount — amount in paise (same as what was sent)
 *   close_by   — Unix timestamp of scheduled expiry
 */
async function createQRCode(amountINR, description = 'Payment') {
  const amountPaise = Math.round(amountINR * 100);

  if (amountPaise < 100)       throw new Error('Minimum payment amount is ₹1.');
  if (amountPaise > 50_000_000) throw new Error('Maximum payment amount is ₹5,00,000.');

  const closeBy = Math.floor(Date.now() / 1000) + QR_EXPIRY_SECONDS;

  return client.qrCode.create({
    type:           'upi_qr',
    name:           process.env.MERCHANT_NAME || 'My Store',
    usage:          'single_use',   // invalidated after first successful payment
    fixed_amount:   true,
    payment_amount: amountPaise,
    description:    description.slice(0, 255),
    close_by:       closeBy,
  });
}

/**
 * Closes (cancels) a QR code immediately so it no longer accepts payments.
 *
 * @param {string} qrId
 * @returns {Promise<RazorpayQRCode>}
 */
async function closeQRCode(qrId) {
  return client.qrCode.close(qrId);
}

/**
 * Fetches the current state of a QR code.
 * Useful for polling and to verify status before acting.
 *
 * @param {string} qrId
 * @returns {Promise<RazorpayQRCode>}  status is "active" | "closed"
 */
async function fetchQRCode(qrId) {
  return client.qrCode.fetch(qrId);
}

/**
 * Lists all payments credited to a QR code.
 * For a single_use QR this will have at most one entry after payment succeeds.
 *
 * @param {string} qrId
 * @returns {Promise<{ items: RazorpayPayment[], count: number }>}
 */
async function fetchQRPayments(qrId) {
  return client.qrCode.fetchAllPayments(qrId);
}

module.exports = {
  createQRCode,
  closeQRCode,
  fetchQRCode,
  fetchQRPayments,
};
