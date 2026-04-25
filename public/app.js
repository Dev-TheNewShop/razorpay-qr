/**
 * Frontend logic for the Razorpay UPI QR payment flow.
 *
 * Flow:
 *   1. User enters amount → POST /api/payment/create → receive QR image + expiry
 *   2. QR is displayed with a live countdown timer
 *   3. Status polled every 5 s via GET /api/payment/status/:qrId
 *   4. On payment success / cancel / expiry → show result screen
 */

'use strict';

// ── DOM references ────────────────────────────────────────────────────────────
const $ = id => document.getElementById(id);

const formSection   = $('form-section');
const qrSection     = $('qr-section');
const resultSection = $('result-section');

const amountInput   = $('amount');
const descInput     = $('description');
const generateBtn   = $('generate-btn');
const formError     = $('form-error');

const qrImage       = $('qr-image');
const qrAmountEl    = $('qr-amount');
const timerEl       = $('timer');
const qrOverlay     = $('qr-overlay');
const overlayIcon   = $('overlay-icon');
const overlayText   = $('overlay-text');
const cancelBtn     = $('cancel-btn');
const qrError       = $('qr-error');

const resultIcon    = $('result-icon');
const resultTitle   = $('result-title');
const resultMessage = $('result-message');
const paymentDL     = $('payment-details');
const newPaymentBtn = $('new-payment-btn');

// ── State ─────────────────────────────────────────────────────────────────────
let currentQrId       = null;
let countdownInterval = null;
let pollInterval      = null;
let eventHandled      = false; // guard: only handle first terminal event per QR
let closedRetryCount  = 0;     // retries when QR closed but no payments yet

// ── Utilities ─────────────────────────────────────────────────────────────────

function show(el) { el.classList.remove('hidden'); }
function hide(el) { el.classList.add('hidden'); }

function showAlert(el, msg) { el.textContent = msg; show(el); }
function hideAlert(el)      { el.textContent = '';  hide(el); }

function fmt(amount) {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(amount);
}

function fmtTime(ms) {
  const s   = Math.max(0, Math.floor(ms / 1000));
  const min = Math.floor(s / 60);
  const sec = s % 60;
  return `${min}:${sec.toString().padStart(2, '0')}`;
}

// Stops all background tasks and clears the active QR reference.
// Called once a terminal event (success / cancel / expiry) is handled.
function cleanup() {
  clearInterval(countdownInterval);
  clearInterval(pollInterval);
  countdownInterval = null;
  pollInterval      = null;
  currentQrId       = null;
  // eventHandled is intentionally NOT reset here — the guard must stay true
  // after a terminal event so that a pending countdown tick or in-flight poll
  // cannot overwrite the result screen.
}

// ── Step 1: Generate QR ───────────────────────────────────────────────────────

generateBtn.addEventListener('click', generateQR);
amountInput.addEventListener('keydown', e => { if (e.key === 'Enter') generateQR(); });

async function generateQR() {
  hideAlert(formError);

  const amount = parseFloat(amountInput.value);
  if (!Number.isFinite(amount) || amount <= 0) {
    showAlert(formError, 'Please enter a valid amount greater than ₹0.');
    return;
  }
  if (amount > 500_000) {
    showAlert(formError, 'Maximum allowed amount is ₹5,00,000.');
    return;
  }

  setLoading(generateBtn, true, 'Generating…');

  try {
    const res  = await fetch('/api/payment/create', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({
        amount,
        description: descInput.value.trim() || undefined,
      }),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Failed to generate QR code.');

    openQRScreen(data);
  } catch (err) {
    showAlert(formError, err.message);
  } finally {
    setLoading(generateBtn, false, 'Generate QR Code');
  }
}

// ── Step 2: Show QR ───────────────────────────────────────────────────────────

function openQRScreen(data) {
  currentQrId      = data.qrId;
  eventHandled     = false;
  closedRetryCount = 0;

  qrImage.src = data.imageUrl;
  qrAmountEl.textContent = `Pay ${fmt(data.amount)}`;
  hide(qrOverlay);
  hideAlert(qrError);
  cancelBtn.disabled = false;
  cancelBtn.textContent = 'Cancel Payment';

  show(qrSection);
  hide(formSection);
  hide(resultSection);

  startCountdown(data.expiresAt);
  startPolling(data.qrId);
}

// ── Countdown timer ───────────────────────────────────────────────────────────

function startCountdown(expiresAt) {
  clearInterval(countdownInterval);

  function tick() {
    const remaining = expiresAt - Date.now();

    if (remaining <= 0) {
      clearInterval(countdownInterval);
      timerEl.textContent = 'Expired';
      timerEl.className   = 'timer expired';
      handleExpired();
      return;
    }

    timerEl.textContent = `Expires in ${fmtTime(remaining)}`;
    timerEl.className   = remaining < 60_000 ? 'timer urgent' : 'timer';
  }

  tick();
  countdownInterval = setInterval(tick, 1000);
}

// ── Polling ───────────────────────────────────────────────────────────────────

function startPolling(qrId) {
  clearInterval(pollInterval);

  pollInterval = setInterval(async () => {
    if (!currentQrId) { clearInterval(pollInterval); return; }

    try {
      const res  = await fetch(`/api/payment/status/${qrId}`);
      const data = await res.json();
      if (!data.success) return;

      if (data.paymentsReceived > 0 && data.payments[0]) {
        closedRetryCount = 0;
        const p = data.payments[0];
        handleEvent({
          type:      'payment_success',
          paymentId: p.id,
          amount:    p.amount,
          currency:  p.currency,
          method:    p.method,
          vpa:       p.vpa,
          status:    p.status,
        });
      } else if (data.status === 'closed') {
        // Razorpay closes the QR the instant payment is received, but
        // fetchAllPayments can lag by a few seconds. Retry up to 3 times
        // before concluding there was no payment.
        if (data.closeReason !== 'on_demand' && closedRetryCount < 3) {
          closedRetryCount++;
          return;
        }
        closedRetryCount = 0;
        handleEvent({
          type:   'qr_closed',
          reason: data.closeReason || 'expired',
        });
      }
    } catch {
      // Network hiccup during poll — swallow silently; will retry next interval
    }
  }, 5_000);
}

// ── Event handler ─────────────────────────────────────────────────────────────

function handleEvent(event) {
  switch (event.type) {

    case 'payment_success':
      if (eventHandled) return;
      eventHandled = true;
      cleanup();
      showResult('success', 'Payment Received!', `₹${event.amount} received successfully.`, event);
      break;

    case 'qr_closed':
      if (eventHandled) return;
      eventHandled = true;
      cleanup();
      if (event.reason === 'on_demand') {
        showResult('cancelled', 'Payment Cancelled', 'You cancelled this payment request.');
      } else {
        showResult('expired', 'QR Code Expired', 'This QR code has expired. Generate a new one to try again.');
      }
      break;

    default:
      console.log('[app] Unhandled event type:', event.type);
  }
}

function handleExpired() {
  if (eventHandled) return;
  eventHandled = true;
  cancelBtn.disabled = true;
  cleanup();
  showResult('expired', 'QR Code Expired', 'This QR code has expired. Generate a new one to try again.');
}

// ── Cancel ────────────────────────────────────────────────────────────────────

cancelBtn.addEventListener('click', async () => {
  if (!currentQrId) return;

  hideAlert(qrError);
  setLoading(cancelBtn, true, 'Cancelling…');

  try {
    const res  = await fetch(`/api/payment/cancel/${currentQrId}`, { method: 'POST' });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Failed to cancel.');

    handleEvent({ type: 'qr_closed', reason: 'on_demand' });
  } catch (err) {
    setLoading(cancelBtn, false, 'Cancel Payment');
    showAlert(qrError, err.message);
  }
});

// ── Result screen ─────────────────────────────────────────────────────────────

const RESULT_CONFIG = {
  success:   { icon: '✅', titleColor: 'var(--green)' },
  cancelled: { icon: '❌', titleColor: 'var(--red)'   },
  expired:   { icon: '⏰', titleColor: 'var(--amber)'  },
  failed:    { icon: '⚠️', titleColor: 'var(--red)'   },
};

function showResult(type, title, message, extra = {}) {
  const cfg = RESULT_CONFIG[type] || { icon: 'ℹ️', titleColor: 'var(--text)' };

  resultIcon.textContent  = cfg.icon;
  resultTitle.textContent = title;
  resultTitle.style.color = cfg.titleColor;
  resultMessage.textContent = message;

  // Show payment breakdown only on success
  if (type === 'success' && extra.paymentId) {
    paymentDL.innerHTML = [
      ['Payment ID', extra.paymentId],
      ['Amount',     fmt(extra.amount)],
      ['Method',     (extra.method || 'UPI').toUpperCase()],
      extra.vpa ? ['UPI ID', extra.vpa] : null,
      ['Status',     extra.status || 'captured'],
    ]
      .filter(Boolean)
      .map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`)
      .join('');
    show(paymentDL);
  } else {
    hide(paymentDL);
  }

  hide(formSection);
  hide(qrSection);
  show(resultSection);
}

// ── New payment ───────────────────────────────────────────────────────────────

newPaymentBtn.addEventListener('click', () => {
  amountInput.value  = '';
  descInput.value    = '';
  hideAlert(formError);

  hide(resultSection);
  hide(qrSection);
  show(formSection);
  amountInput.focus();
});

// ── Helpers ───────────────────────────────────────────────────────────────────

function setLoading(btn, loading, label) {
  btn.disabled    = loading;
  btn.textContent = label;
}

function showOverlay(icon, text) {
  overlayIcon.textContent = icon;
  overlayText.textContent = text;
  show(qrOverlay);
}
