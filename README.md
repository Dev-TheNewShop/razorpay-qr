# Razorpay UPI QR Payment

A Node.js/Express app that generates a UPI QR code for any amount and handles the full payment lifecycle — confirmation, cancellation, and expiry — using Razorpay APIs with frontend polling.

---

## Features

| Feature | How it works |
|---|---|
| Dynamic QR generation | `POST /v1/payments/qr-codes` — single-use, fixed-amount UPI QR |
| Payment confirmation | Frontend polls `/api/payment/status/:qrId` every 5 s |
| Cancel transaction | `POST /v1/payments/qr-codes/:id/close` |
| QR expiry | `close_by` timestamp on creation; countdown timer in UI |
| Error reporting | Razorpay SDK error codes surfaced to UI; server-side logging |

---

## Project structure

```
razorpay-qr/
├── server.js               # Express entry point
├── routes/
│   └── payment.js          # /api/payment/* (create, cancel, status)
├── services/
│   └── razorpay.js         # Razorpay SDK wrapper
├── public/
│   ├── index.html
│   ├── style.css
│   └── app.js              # Frontend: form → QR → result flow
├── .env
└── package.json
```

---

## Setup

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment

Fill in `.env`:

```bash
RAZORPAY_KEY_ID=rzp_live_xxxxxxxxxxxx
RAZORPAY_KEY_SECRET=your_secret_here
MERCHANT_NAME=YourStoreName
QR_EXPIRY_MINUTES=10
PORT=3000
```

Get your keys from [dashboard.razorpay.com](https://dashboard.razorpay.com) → Settings → API Keys.

> Make sure **QR Codes** is activated on your live account (Dashboard → Products → QR Codes), otherwise the create call returns `400`.

### 3. Run

```bash
npm run dev   # auto-reload via nodemon
# or
npm start
```

Open [http://localhost:3000](http://localhost:3000).

---

## API reference

### `POST /api/payment/create`

Creates a UPI QR code.

**Request body**
```json
{ "amount": 149.50, "description": "Order #1234" }
```

**Response**
```json
{
  "success": true,
  "qrId": "qr_AbCdEfGhIjKlMn",
  "imageUrl": "https://rzp.io/qr/...",
  "amount": 149.50,
  "amountPaise": 14950,
  "expiresAt": 1714000000000,
  "status": "active"
}
```

---

### `POST /api/payment/cancel/:qrId`

Closes the QR code immediately.

**Response**
```json
{ "success": true, "message": "QR code cancelled successfully.", "status": "closed", "closedAt": "2024-04-25T10:00:00.000Z" }
```

---

### `GET /api/payment/status/:qrId`

Returns the current QR status and any payments received against it. Polled every 5 s by the frontend.

**Response**
```json
{
  "success": true,
  "qrId": "qr_...",
  "status": "closed",
  "closeReason": "paid",
  "amountPaise": 14950,
  "paymentsReceived": 1,
  "payments": [
    { "id": "pay_...", "amount": 149.50, "status": "captured", "method": "upi", "vpa": "user@okaxis", "createdAt": "..." }
  ]
}
```

`closeReason` values: `paid` · `on_demand` · `expired`

> **Note:** For `single_use` QR codes, Razorpay closes the QR the instant a payment is received, but the payment may take a few seconds to appear in the payments list. The frontend retries up to 3 times when it sees `status: closed` with no payments before concluding the QR expired.

---

## Production checklist

- [ ] Never commit `.env` — set env vars in your hosting environment
- [ ] Enable HTTPS
- [ ] Add rate-limiting to `POST /api/payment/create` (e.g. `express-rate-limit`)
- [ ] Tighten `helmet` CSP in `server.js`
