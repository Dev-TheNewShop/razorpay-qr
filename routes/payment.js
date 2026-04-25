/**
 * Payment routes
 *
 * POST /api/payment/create          — generate a UPI QR code
 * POST /api/payment/cancel/:qrId    — cancel (close) a QR code
 * GET  /api/payment/status/:qrId    — poll current QR + payment status
 */

const express = require('express');
const router  = express.Router();
const {
  createQRCode,
  closeQRCode,
  fetchQRCode,
  fetchQRPayments,
} = require('../services/razorpay');

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Extracts a human-readable error message from a Razorpay SDK error object.
 * The SDK wraps HTTP errors in `err.error` with `description`, `reason`, `code`.
 */
function razorpayError(err) {
  const inner = err?.error;
  if (!inner) return null;
  return {
    message: inner.description || inner.reason || 'Razorpay error',
    code:    inner.code,
  };
}

// ─── POST /api/payment/create ─────────────────────────────────────────────────

router.post('/create', async (req, res, next) => {
  try {
    const { amount, description } = req.body;

    // Validate — do this before hitting the API to give instant feedback
    const parsed = parseFloat(amount);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return res.status(400).json({ success: false, error: 'amount must be a positive number.' });
    }

    const qr = await createQRCode(parsed, description || 'Payment');
    console.log(`[payment] QR created: ${qr.id} ₹${parsed}`);

    res.json({
      success:      true,
      qrId:         qr.id,
      imageUrl:     qr.image_url,
      amount:       parsed,
      amountPaise:  qr.payment_amount,
      // Multiply by 1000: Razorpay gives seconds, JS Date expects milliseconds
      expiresAt:    qr.close_by * 1000,
      status:       qr.status,
    });
  } catch (err) {
    const rz = razorpayError(err);
    if (rz) {
      console.error('[payment] Razorpay error on create:', JSON.stringify(err?.error, null, 2));
      return res.status(400).json({ success: false, error: rz.message, code: rz.code });
    }
    next(err);
  }
});

// ─── POST /api/payment/cancel/:qrId ──────────────────────────────────────────

router.post('/cancel/:qrId', async (req, res, next) => {
  try {
    const { qrId } = req.params;
    if (!qrId) return res.status(400).json({ success: false, error: 'qrId is required.' });

    const result = await closeQRCode(qrId);

    res.json({
      success:  true,
      message:  'QR code cancelled successfully.',
      status:   result.status,
      closedAt: result.closed_at ? new Date(result.closed_at * 1000).toISOString() : null,
    });
  } catch (err) {
    const rz = razorpayError(err);
    // Razorpay returns 400 if the QR is already closed — surface that clearly
    if (rz) return res.status(400).json({ success: false, error: rz.message, code: rz.code });
    next(err);
  }
});

// ─── GET /api/payment/status/:qrId ───────────────────────────────────────────

router.get('/status/:qrId', async (req, res, next) => {
  try {
    const { qrId } = req.params;
    if (!qrId) return res.status(400).json({ success: false, error: 'qrId is required.' });

    // Fetch QR state and its payments in parallel
    const [qr, paymentsResp] = await Promise.all([
      fetchQRCode(qrId),
      fetchQRPayments(qrId),
    ]);

    const payments = (paymentsResp?.items || []).map(p => ({
      id:        p.id,
      amount:    p.amount / 100,        // convert paise → rupees
      currency:  p.currency,
      status:    p.status,
      method:    p.method,
      vpa:       p.vpa || null,         // payer's UPI ID, present for UPI payments
      createdAt: new Date(p.created_at * 1000).toISOString(),
    }));

    res.json({
      success:          true,
      qrId:             qr.id,
      status:           qr.status,       // "active" | "closed"
      closeReason:      qr.close_reason, // "on_demand" | "expired" | null
      amountPaise:      qr.payment_amount,
      paymentsReceived: payments.length,
      payments,
    });
  } catch (err) {
    const rz = razorpayError(err);
    if (rz) return res.status(400).json({ success: false, error: rz.message, code: rz.code });
    next(err);
  }
});

module.exports = router;
