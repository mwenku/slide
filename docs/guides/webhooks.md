# Webhooks

Webhooks notify your application when a collection or payout reaches a terminal outcome. Verify each request, record it durably, and handle duplicate delivery safely.

:::note Before you start
Create an application through [Getting started](./getting-started.md). Configure notifications with its application key before submitting payments. Payment processing requires activation through [ONBOARDING_CONTACT].
:::

## 1. Prepare your receiving endpoints

Provide publicly reachable HTTPS endpoints for collections and payouts. You can use one endpoint for both and route using the JSON body's `type` field.

Webhook URLs must:

- Use HTTPS and valid TLS certificates.
- Resolve to public addresses rather than private or local destinations.
- Contain no embedded credentials, fragments, or whitespace.
- Respond directly; redirects are not followed.

Preserve the exact raw request-body bytes in your receiving framework. Signature verification must happen before JSON parsing or reserialization changes those bytes.

## 2. Register URLs and a signing secret

Generate a random secret between 32 and 256 characters and store it securely on your backend. Replace the example URLs and secret before sending this request. Load the quickstart `.env` file first:

```bash title="Configure webhooks"
set -a
. ./.env
set +a

curl --request PATCH "$SLIDE_BASE_URL/partner/config" \
  --header "X-Api-Key: $SLIDE_APPLICATION_API_KEY" \
  --header "Content-Type: application/json" \
  --data '{
    "collectionWebhookUrl": "https://your-app.example/webhooks/slide/collections",
    "payoutWebhookUrl": "https://your-app.example/webhooks/slide/payouts",
    "webhookSecret": "YOUR_RANDOM_32_TO_256_CHARACTER_WEBHOOK_SECRET"
  }'
```

A secret is required when configuring a URL unless one is already configured. The response contains `data.config.webhookSecretConfigured`; the secret itself is not returned.

Omitted fields keep their existing values. Set a URL to `null` to remove it. Read the current configuration with `GET /partner/config` using the application key.

:::important Configuration changes
Adding a URL does not replay historical outcomes. Changing a URL or secret, or deactivating the application, can interrupt queued deliveries. Reconcile outstanding payments before changing configuration.
:::

## 3. Verify the signature

Each POST request includes:

- `Content-Type: application/json`.
- `X-Slide-Event-Id`: the event ID, stable across retries of that event.
- `X-Slide-Timestamp`: the delivery timestamp as Unix seconds.
- `X-Slide-Signature`: `sha256=` followed by the lowercase hexadecimal HMAC-SHA256 digest.

Verify requests in this order:

1. Read the timestamp and signature headers and retain the raw body bytes.
2. Validate the timestamp and reject it if it is outside your receiver's accepted freshness window.
3. Construct the signed message from the exact timestamp header string, a literal period (`.`), and the raw body bytes, in that order. Do not insert a newline or reserialize JSON.
4. Compute HMAC-SHA256 over that message using your configured `webhookSecret` as the key. Encode the digest as lowercase hexadecimal and prefix it with `sha256=`.
5. Check that the received and expected signatures have equal lengths, then compare them using a constant-time comparison. Reject an invalid signature before processing the event.

Each delivery attempt gets a fresh timestamp and signature; deduplicate with the stable event ID rather than the signature.

## 4. Record and acknowledge the event

The body has two fields: `type` and `payment`. The event type matches the payment's type and terminal status:

- `collection.successful`
- `collection.failed`
- `payout.successful`
- `payout.failed`

There are no terminal-outcome webhooks for `created`, `pending`, or `unknown` payments. The following body is illustrative; it does not indicate live processing availability:

```json title="Example collection webhook"
{
    "type": "collection.successful",
    "payment": {
        "id": "6b8cf345-684b-4fad-a844-3c9b99d63ee6",
        "partnerId": "1e33baf9-df12-428b-94f1-735011ae2f41",
        "applicationId": "f9ea19a1-7042-4e14-af96-c1e3981bb40c",
        "type": "collection",
        "status": "successful",
        "amount": 1000,
        "currency": "ZMW",
        "reference": "order_1001",
        "phoneNumber": "+260961234567",
        "operator": "mtn",
        "providerReference": "provider_payment_1001",
        "sandbox": false,
        "createdAt": "2026-12-22T10:00:00.000Z",
        "updatedAt": "2026-12-22T10:01:00.000Z"
    }
}
```

Use `payment.id` and `payment.reference` to match the event to your records. The example amount is **1000 [AMOUNT_UNIT]**, with no denomination conversion implied.

After verification:

1. Persist the event and its event ID durably, ensuring duplicate events do not repeat business actions.
2. Return a completed `2xx` response within 10 seconds. End the response; sending headers alone is insufficient.
3. Perform longer business processing asynchronously. A valid duplicate that is already recorded can be acknowledged without repeating its effects.

## 5. Reconcile missing deliveries

Failed deliveries are retried with backoff, with up to 10 total delivery attempts. Non-`2xx` responses, redirects, incomplete responses, and timeouts are unsuccessful deliveries. Delivery is not guaranteed.

A delivery failure does not change the payment's outcome. If a notification is missing, retrieve the original [collection](./collections.md#3-track-the-outcome) or [payout](./payouts.md#3-track-the-payout) and read its current status. Follow [Payment statuses](./payment-statuses.md) for unresolved outcomes and the [API reference](./api-reference.md) for schemas.
