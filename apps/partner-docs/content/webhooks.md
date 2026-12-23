# Webhooks

Webhooks notify your application when a collection or payout succeeds or fails. Configure your receiver before creating payments, verify incoming requests, and record each event before acknowledging it.

## 1. Prepare your receiving endpoint

Use a publicly reachable HTTPS endpoint with a valid TLS certificate. It must resolve to public addresses, contain no embedded credentials, fragments, or whitespace, and respond directly. Redirects are not followed.

You can receive both payment types at one endpoint and route using the body's `type`, or configure separate collection and payout endpoints.

Preserve the exact raw request-body bytes. Verify the signature before parsing JSON or changing those bytes.

## 2. Register the URL and signing secret

You can configure webhooks in three ways:

- `POST /apps` with your partner API key when creating an application.
- `PATCH /apps/{appId}` with your partner API key for an existing application.
- `PATCH /partner/config` with that application's API key.

Use `webhookUrl` for one URL shared by collections and payouts. Alternatively, use `collectionWebhookUrl` and `payoutWebhookUrl` for separate URLs. Combining `webhookUrl` with either per-type field in the same request is rejected.

During application creation, supplying a URL without `webhookSecret` generates a secret returned once as `data.webhookSecret`. Store it securely before proceeding. You can instead supply your own random secret of 32–256 characters; supplied secrets are not returned.

For an existing application, configuring the first URL requires `webhookSecret` if no secret is already stored. Load your quickstart `.env` file into the current shell as shown in [Getting started](./getting-started.md#1-get-partner-access). Generate a random secret and replace the placeholders in this example:

```bash title="Configure an existing application's webhooks"
curl --request PATCH "$SLIDE_BASE_URL/partner/config" \
  --header "X-Api-Key: $SLIDE_APPLICATION_API_KEY" \
  --header "Content-Type: application/json" \
  --data '{
    "webhookUrl": "https://your-app.example/webhooks/slide",
    "webhookSecret": "YOUR_RANDOM_32_TO_256_CHARACTER_WEBHOOK_SECRET"
  }'
```

The response contains `data.config`, including `webhookSecretConfigured: true`. Read the current configuration with `GET /partner/config`. Configuration reads and updates never return the secret.

Omitted fields keep their existing values. URL changes retain the stored secret unless you provide a replacement. Set `webhookUrl` to `null` to remove both URLs, or set either per-type URL to `null` to remove only that destination.

Configure notifications before submitting payments. Adding a URL does not replay earlier outcomes. Changing a URL or secret, or deactivating the application, may interrupt notifications already created. Reconcile outstanding payments before a change and use payment status queries to recover any missing outcomes.

## 3. Verify each request

Slide sends an HTTPS `POST` with JSON and these headers:

- `Content-Type: application/json`.
- `X-Slide-Event-Id`: a stable event ID reused for retries of the same event.
- `X-Slide-Timestamp`: the delivery timestamp in Unix seconds.
- `X-Slide-Signature`: `sha256=` followed by a lowercase hexadecimal HMAC-SHA256 digest.

The signed message is the exact timestamp header string, a literal period (`.`), and the exact raw body bytes, in that order. The signing key is your configured webhook secret. Use an established cryptographic library to verify the signature with a constant-time comparison.

The following Node.js example uses its standard library and a receiver-chosen five-minute freshness window. Pass the original raw body as a `Buffer` and the timestamp and signature header values as strings:

```javascript title="Verify the raw request body"
import { createHmac, timingSafeEqual } from 'node:crypto'

function verifyWebhook(rawBody, timestamp, signature, webhookSecret) {
    if (!Buffer.isBuffer(rawBody)) return false
    if (typeof timestamp !== 'string' || typeof signature !== 'string') return false
    if (!/^\d+$/.test(timestamp)) return false
    if (!/^sha256=[a-f0-9]{64}$/.test(signature)) return false

    const timestampSeconds = Number(timestamp)
    const currentTimeSeconds = Math.floor(Date.now() / 1000)
    const maximumAgeSeconds = 300

    if (!Number.isSafeInteger(timestampSeconds)) return false
    if (Math.abs(currentTimeSeconds - timestampSeconds) > maximumAgeSeconds) return false

    const expectedSignature = createHmac('sha256', webhookSecret).update(timestamp).update('.').update(rawBody).digest()
    const receivedSignature = Buffer.from(signature.slice('sha256='.length), 'hex')

    if (receivedSignature.length !== expectedSignature.length) return false

    return timingSafeEqual(receivedSignature, expectedSignature)
}
```

Choose a freshness window appropriate for your receiver and keep its clock accurate. Reject invalid signatures and stale timestamps before processing the event. Parse JSON only after verification succeeds.

Each delivery attempt has a fresh timestamp and signature. Deduplicate using the stable event ID, not the signature.

## 4. Record and acknowledge the event

The body contains `type` and `payment`. Supported event types are:

- `collection.successful`
- `collection.failed`
- `payout.successful`
- `payout.failed`

No outcome webhook is sent for `created`, `pending`, or `unknown` payments. This example confirms the 10.50 kwacha (K10.50) collection from the [Collections](./collections.md) guide:

```json title="Collection successful"
{
    "type": "collection.successful",
    "payment": {
        "id": "30000000-0000-4000-8000-000000000001",
        "partnerId": "10000000-0000-4000-8000-000000000001",
        "applicationId": "20000000-0000-4000-8000-000000000001",
        "type": "collection",
        "status": "successful",
        "amount": 10.5,
        "feeAmount": 0,
        "feeApplied": true,
        "currency": "ZMW",
        "reference": "order_1001",
        "phoneNumber": "+260961234567",
        "operator": "mtn",
        "providerReference": "30000000-0000-4000-8000-000000000001",
        "sandbox": true,
        "createdAt": "2026-12-23T10:00:00.000Z",
        "updatedAt": "2026-12-23T10:01:00.000Z"
    }
}
```

Match `payment.id`, `payment.applicationId`, and `payment.reference` to your records. `amount` and `feeAmount` are kwacha as JSON numbers with at most two decimal places. `feeApplied` is `true` on a successful payment, including when its fee is zero.

After verification:

1. Durably record the event and event ID. Ensure a repeated event ID cannot repeat your business actions, including when deliveries arrive concurrently.
2. Complete a `2xx` response within 10 seconds. End the response; sending headers alone is insufficient.
3. Perform longer processing after acknowledgement using the saved event. A verified duplicate already recorded can receive `2xx` without repeating its effects.

## 5. Recover missing outcomes

Failed deliveries have up to **three total attempts**: the original attempt and two retries, with backoff. Non-`2xx` responses, redirects, incomplete responses, and timeouts count as delivery failures.

A delivery failure does not change the payment's outcome. If a notification is missing, use `GET /collections/{collectionId}` or `GET /payouts/{payoutId}` with the original application's key and read the current status. Keep unresolved payouts open and their funds reserved in your accounting. See [Payment statuses](./payment-statuses.md).

After fixing a receiver failure, contact [ONBOARDING_CONTACT] if you still need help recovering a notification. Keep event-ID deduplication in place for any later delivery.
