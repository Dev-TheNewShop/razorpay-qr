# Razorpay QR Code API — curl Reference

## Prerequisites

| Variable | Value |
|---|---|
| `KEY_ID` | Razorpay API key ID — Dashboard → Settings → API Keys |
| `KEY_SECRET` | Razorpay API key secret |
| `BASE_URL` | `https://api.razorpay.com/v1` |

```bash
export KEY_ID="rzp_live_xxxxxxxxxxxx"   # or rzp_test_… for test mode
export KEY_SECRET="your_secret_here"
export BASE_URL="https://api.razorpay.com/v1"
```

All requests use **HTTP Basic Auth** (`-u KEY_ID:KEY_SECRET`). All monetary values are in **paise** (₹1 = 100 paise). Timestamps are **Unix epoch seconds (UTC)**.

---

## 1. Create a QR Code

**`POST /v1/payments/qr-codes`**

All QR codes here are `single_use` — Razorpay auto-closes the QR once the payment is captured.

```bash
curl -s -X POST "$BASE_URL/payments/qr-codes" \
  -u "$KEY_ID:$KEY_SECRET" \
  -H "Content-Type: application/json" \
  -d '{
    "type": "upi_qr",
    "name": "Order #1234",
    "usage": "single_use",
    "fixed_amount": 1,
    "payment_amount": 50000,
    "description": "Payment for Order #1234",
    "close_by": 1893456000,
    "notes": {
      "order_id": "order_1234"
    }
  }'
```

### Request body fields

| Field | Type | Required | Description |
|---|---|---|---|
| `type` | string | Yes | `upi_qr` or `bharat_qr` |
| `name` | string | Yes | Label for this QR |
| `usage` | string | Yes | Always `single_use` |
| `fixed_amount` | boolean | Yes | Always `1` — enforces exact amount |
| `payment_amount` | integer | Yes | Amount in paise (₹500 → `50000`) |
| `description` | string | No | Shown to payer on some UPI apps |
| `customer_id` | string | No | Link to an existing Razorpay customer |
| `close_by` | integer | No | Unix timestamp — QR auto-closes after this |
| `notes` | object | No | Up to 15 key-value metadata pairs |

### Success — `200 OK`

```json
{
  "id": "qr_J5T2B1J5T2B1J5",
  "entity": "qr_code",
  "created_at": 1634567890,
  "name": "Order #1234",
  "description": "Payment for Order #1234",
  "amount": 50000,
  "fixed_amount": true,
  "payment_amount": 50000,
  "status": "active",
  "type": "upi_qr",
  "usage": "single_use",
  "image_url": "https://rzp.io/qr/J5T2B1",
  "close_by": 1893456000,
  "closed_at": null,
  "closed_reason": null,
  "notes": {
    "order_id": "order_1234"
  }
}
```

The `image_url` is a PNG you can render or print as a QR code.

### Error responses

| HTTP | `error.code` | Cause |
|---|---|---|
| `400` | `BAD_REQUEST_ERROR` | Missing field, invalid type, or `payment_amount` missing for fixed QR |
| `401` | `UNAUTHORIZED` | Wrong Key ID or Secret |
| `500` | `SERVER_ERROR` | Razorpay infrastructure — retry with exponential backoff |

---

## 2. Fetch a QR Code

**`GET /v1/payments/qr-codes/:qr_id`**

```bash
curl -s "$BASE_URL/payments/qr-codes/qr_J5T2B1J5T2B1J5" \
  -u "$KEY_ID:$KEY_SECRET"
```

### Success — `200 OK`

Same shape as the create response. The `status` field:

| Value | Meaning |
|---|---|
| `active` | Live — accepting payments |
| `closed` | Deactivated — no further payments accepted |

### Error responses

| HTTP | Cause |
|---|---|
| `404` | QR ID does not exist in this account |
| `401` | Bad credentials |

---

## 3. Close a QR Code

Permanently deactivates the QR. No further payments will be accepted. This is the canonical way to "cancel" a QR that hasn't been paid yet.

**`POST /v1/payments/qr-codes/:qr_id/close`**

```bash
curl -s -X POST "$BASE_URL/payments/qr-codes/qr_J5T2B1J5T2B1J5/close" \
  -u "$KEY_ID:$KEY_SECRET" \
  -H "Content-Type: application/json"
```

No request body is required.

### Success — `200 OK`

```json
{
  "id": "qr_J5T2B1J5T2B1J5",
  "entity": "qr_code",
  "status": "closed",
  "closed_at": 1634570000,
  "closed_reason": "on_demand"
}
```

`closed_reason` values:

| Value | Trigger |
|---|---|
| `on_demand` | Closed via this API call |
| `paid` | Auto-closed after the QR received payment |
| `timeout` | `close_by` timestamp reached |

### Error responses

| HTTP | `error.description` | Cause |
|---|---|---|
| `400` | `qr code is already closed` | Already closed — idempotency: safe to ignore |
| `404` | `The id provided does not exist` | Wrong QR ID |

---

## 4. Cancel a QR Code (Pre-payment)

Razorpay does not have a separate **cancel** endpoint for QR codes. Use the **Close** endpoint (§3) to deactivate an unpaid QR.

If the QR has already received a payment and you need to reverse funds, refund it — see §8.

---

## 5. List Payments on a QR Code

**`GET /v1/payments/qr-codes/:qr_id/payments`**

```bash
curl -s "$BASE_URL/payments/qr-codes/qr_J5T2B1J5T2B1J5/payments" \
  -u "$KEY_ID:$KEY_SECRET"
```

With time range and pagination:

```bash
curl -s "$BASE_URL/payments/qr-codes/qr_J5T2B1J5T2B1J5/payments?count=10&from=1634567890&to=1734567890" \
  -u "$KEY_ID:$KEY_SECRET"
```

### Query parameters

| Parameter | Type | Default | Description |
|---|---|---|---|
| `from` | integer | — | Unix timestamp lower bound |
| `to` | integer | — | Unix timestamp upper bound |
| `count` | integer | 10 | Max results (ceiling: 100) |
| `skip` | integer | 0 | Offset for pagination |

### Success — `200 OK`

```json
{
  "entity": "collection",
  "count": 1,
  "items": [
    {
      "id": "pay_J5T2B1XXXXXXXX",
      "entity": "payment",
      "amount": 50000,
      "currency": "INR",
      "status": "captured",
      "method": "upi",
      "order_id": null,
      "description": "Payment for Order #1234",
      "created_at": 1634568000,
      "vpa": "user@upi",
      "notes": {}
    }
  ]
}
```

Payment `status` lifecycle:

| Value | Meaning |
|---|---|
| `created` | Initiated — not yet completed |
| `authorized` | Funds held — awaiting capture |
| `captured` | Payment successful and settled |
| `refunded` | Fully or partially refunded |
| `failed` | Transaction failed |

---

## 6. Poll Until Payment Captured

> **Race condition to be aware of:** For `single_use` QR codes, Razorpay closes the QR the instant a payment is received, but the payment may take a few seconds to appear in the `/payments` sub-resource. If you check `status === closed` and immediately assume no payment was made, you will get false negatives. **Always retry a few times after seeing a closed QR before concluding no payment arrived.**

```bash
QR_ID="qr_J5T2B1J5T2B1J5"
POLL_INTERVAL=5      # seconds between checks
MAX_WAIT=300         # give up after 5 minutes
CLOSED_RETRIES=3     # extra polls after QR closes with no payments yet

elapsed=0
closed_retry=0

while [ "$elapsed" -lt "$MAX_WAIT" ]; do
  response=$(curl -s "$BASE_URL/payments/qr-codes/$QR_ID/payments" \
    -u "$KEY_ID:$KEY_SECRET")

  payment_id=$(echo "$response" | \
    jq -r '.items[] | select(.status=="captured") | .id' 2>/dev/null | head -1)

  if [ -n "$payment_id" ]; then
    echo "Payment captured: $payment_id"
    break
  fi

  qr=$(curl -s "$BASE_URL/payments/qr-codes/$QR_ID" -u "$KEY_ID:$KEY_SECRET")
  qr_status=$(echo "$qr" | jq -r '.status')
  close_reason=$(echo "$qr" | jq -r '.close_reason // "unknown"')

  if [ "$qr_status" = "closed" ]; then
    # User/merchant cancelled — no payment expected, exit immediately
    if [ "$close_reason" = "on_demand" ]; then
      echo "QR cancelled (on_demand) — no payment"
      break
    fi

    # Closed for any other reason (paid, timeout) but payment not yet visible —
    # retry a few times to allow Razorpay to propagate the payment record
    closed_retry=$((closed_retry + 1))
    if [ "$closed_retry" -gt "$CLOSED_RETRIES" ]; then
      echo "QR closed (reason: $close_reason) — no payment after $CLOSED_RETRIES retries"
      break
    fi
    echo "QR closed (reason: $close_reason) — waiting for payment to propagate (retry $closed_retry/$CLOSED_RETRIES)…"
  fi

  echo "No captured payment yet — retrying in ${POLL_INTERVAL}s…"
  sleep "$POLL_INTERVAL"
  elapsed=$((elapsed + POLL_INTERVAL))
done

[ "$elapsed" -ge "$MAX_WAIT" ] && echo "Timed out waiting for payment"
```

Requires [`jq`](https://jqlang.github.io/jq/) for JSON parsing.

`close_reason` values seen during polling:

| Value | Meaning | Action |
|---|---|---|
| `paid` | Auto-closed after payment | Retry — payment record may not be visible yet |
| `on_demand` | Closed via API | Stop — no payment will arrive |
| `timeout` | `close_by` timestamp reached | Retry — edge case where payment arrived just before expiry |
| `null` / unknown | Status transitioning | Retry |

---

## 7. Fetch a Specific Payment

**`GET /v1/payments/:payment_id`**

```bash
curl -s "$BASE_URL/payments/pay_J5T2B1XXXXXXXX" \
  -u "$KEY_ID:$KEY_SECRET"
```

### Success — `200 OK`

```json
{
  "id": "pay_J5T2B1XXXXXXXX",
  "entity": "payment",
  "amount": 50000,
  "currency": "INR",
  "status": "captured",
  "method": "upi",
  "captured": true,
  "description": "Payment for Order #1234",
  "vpa": "user@upi",
  "email": "payer@example.com",
  "contact": "+919876543210",
  "fee": 590,
  "tax": 90,
  "created_at": 1634568000
}
```

---

## 8. Refund a Payment

Partial or full refund on a captured payment.

**`POST /v1/payments/:payment_id/refund`**

### Full refund

```bash
curl -s -X POST "$BASE_URL/payments/pay_J5T2B1XXXXXXXX/refund" \
  -u "$KEY_ID:$KEY_SECRET" \
  -H "Content-Type: application/json" \
  -d '{}'
```

### Partial refund

```bash
curl -s -X POST "$BASE_URL/payments/pay_J5T2B1XXXXXXXX/refund" \
  -u "$KEY_ID:$KEY_SECRET" \
  -H "Content-Type: application/json" \
  -d '{
    "amount": 20000,
    "speed": "optimum",
    "notes": {
      "reason": "Partial cancellation"
    },
    "receipt": "refund_001"
  }'
```

### Request body fields

| Field | Type | Required | Description |
|---|---|---|---|
| `amount` | integer | No | Paise — omit for full refund |
| `speed` | string | No | `normal` (2–5 days) or `optimum` (instant if supported) |
| `notes` | object | No | Metadata |
| `receipt` | string | No | Your internal refund reference |

### Success — `200 OK`

```json
{
  "id": "rfnd_J5XXXXXXXXXX",
  "entity": "refund",
  "amount": 20000,
  "currency": "INR",
  "payment_id": "pay_J5T2B1XXXXXXXX",
  "status": "processed",
  "speed_requested": "optimum",
  "speed_processed": "optimum",
  "receipt": "refund_001",
  "created_at": 1634570500
}
```

Refund `status` values: `pending` → `processed` → `failed`.

### Error responses

| HTTP | Cause |
|---|---|
| `400` | `amount` exceeds captured amount, or payment not in `captured` state |
| `400` | Duplicate `receipt` — already refunded with same reference |

---

## 9. List QR Codes

**`GET /v1/payments/qr-codes`**

```bash
# Latest 25 QR codes
curl -s "$BASE_URL/payments/qr-codes?count=25" \
  -u "$KEY_ID:$KEY_SECRET"

# Only active QR codes created in a time range
curl -s "$BASE_URL/payments/qr-codes?count=25&from=1634567890&to=1734567890" \
  -u "$KEY_ID:$KEY_SECRET"
```

### Query parameters

| Parameter | Description |
|---|---|
| `from` | Unix timestamp lower bound on `created_at` |
| `to` | Unix timestamp upper bound on `created_at` |
| `count` | Results per page (max 100) |
| `skip` | Pagination offset |

---

## Common Error Shape

All Razorpay API errors return JSON in this form:

```json
{
  "error": {
    "code": "BAD_REQUEST_ERROR",
    "description": "The id provided does not exist",
    "source": "business",
    "step": "payment_initiation",
    "reason": "input_validation_failed",
    "metadata": {}
  }
}
```

### HTTP status code reference

| HTTP | `error.code` | Common cause |
|---|---|---|
| `200` | — | Success |
| `400` | `BAD_REQUEST_ERROR` | Validation failure, wrong state, bad amount |
| `401` | `UNAUTHORIZED` | Invalid Key ID / Secret |
| `404` | `BAD_REQUEST_ERROR` | Resource not found — check `description` |
| `429` | `BAD_REQUEST_ERROR` | Rate limit hit — back off and retry |
| `500` | `SERVER_ERROR` | Razorpay infrastructure — retry with exponential backoff |
| `502` / `503` | — | Gateway / service down — retry |

---

## Quick Reference

```bash
# Create QR
curl -s -X POST "$BASE_URL/payments/qr-codes" -u "$KEY_ID:$KEY_SECRET" \
  -H "Content-Type: application/json" -d '{"type":"upi_qr","name":"Test","usage":"single_use","fixed_amount":1,"payment_amount":50000}'

# Fetch QR
curl -s "$BASE_URL/payments/qr-codes/$QR_ID" -u "$KEY_ID:$KEY_SECRET"

# Close QR
curl -s -X POST "$BASE_URL/payments/qr-codes/$QR_ID/close" -u "$KEY_ID:$KEY_SECRET" -H "Content-Type: application/json"

# List payments on QR
curl -s "$BASE_URL/payments/qr-codes/$QR_ID/payments" -u "$KEY_ID:$KEY_SECRET"

# Fetch payment
curl -s "$BASE_URL/payments/$PAYMENT_ID" -u "$KEY_ID:$KEY_SECRET"

# Full refund
curl -s -X POST "$BASE_URL/payments/$PAYMENT_ID/refund" -u "$KEY_ID:$KEY_SECRET" -H "Content-Type: application/json" -d '{}'
```
