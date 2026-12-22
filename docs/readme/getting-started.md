# Getting started

This guide walks you through setting up your Slide partner account, creating an application, collecting payments, and sending disbursements.

A **collection** receives money from a customer's mobile money account. A **payout** sends money to a recipient's mobile money account. Successful collections fund your partner balance, which you can then use for payouts.

> Payment processing must be enabled for your integration before you submit collections or payouts. Contact [ONBOARDING_CONTACT] to confirm the operators and environment available to you.

## 1. Get your partner account

Contact [ONBOARDING_CONTACT] to request partner access. Provide your business name and contact email so the Slide team can create your account.

You will need:

- Your partner API key, used to create and manage applications.
- The API base URL for your integration, including the `/v1` prefix.
- Confirmation that payment processing is available for the operators you intend to use.

Keep your API keys on your backend. Store them securely and exclude them from browser code, mobile application bundles, logs, and source control.

Create a `.env` file in your backend project and replace the placeholders with the values supplied by Slide. The base URL must include `/v1` and have no trailing slash.

```dotenv
SLIDE_BASE_URL="[API_BASE_URL]"
SLIDE_PARTNER_API_KEY="YOUR_PARTNER_API_KEY"
```

Load this file through your backend's environment configuration. To run the cURL examples from your terminal, load it into your shell first:

```sh
set -a
. ./.env
set +a
```

## 2. Create your application

An application identifies an integration within your partner account. Create one using your partner API key:

```sh
curl --request POST "$SLIDE_BASE_URL/apps" \
  --header "X-Api-Key: $SLIDE_PARTNER_API_KEY" \
  --header "Content-Type: application/json" \
  --data '{
    "name": "My payment integration"
  }'
```

A successful response contains:

- `data.application.id`: your application ID.
- `data.apiKey`: the application API key.

Save the application key when it is returned. You cannot retrieve its original value later. Add it to the same `.env` file and reload the file before continuing:

```dotenv
SLIDE_APPLICATION_API_KEY="YOUR_APPLICATION_API_KEY"
```

Use your **partner key** to manage applications. Use your **application key** for collections, payouts, transaction records, and webhook configuration. Both keys are sent in the `X-Api-Key` header, but their permissions are different.

## 3. Configure your webhooks

Configure webhook URLs before submitting payments so your application can receive their final outcomes.

Create public HTTPS endpoints in your application, then register them using your application key:

```sh
curl --request PATCH "$SLIDE_BASE_URL/partner/config" \
  --header "X-Api-Key: $SLIDE_APPLICATION_API_KEY" \
  --header "Content-Type: application/json" \
  --data '{
    "collectionWebhookUrl": "https://your-app.example/webhooks/slide/collections",
    "payoutWebhookUrl": "https://your-app.example/webhooks/slide/payouts",
    "webhookSecret": "YOUR_RANDOM_32_TO_256_CHARACTER_WEBHOOK_SECRET"
  }'
```

Replace the example URLs and secret before sending this request. Generate a random secret between 32 and 256 characters and store it on your backend. Slide uses it to sign webhook requests. The secret is not returned by the configuration endpoint; responses expose `webhookSecretConfigured` instead.

Webhook URLs must use HTTPS, be publicly reachable, and contain no embedded credentials or URL fragments. You can use the same endpoint for both event types if your application routes events using the body’s `type` field.

Historical events are not automatically sent when you add a webhook URL later. Changing a URL or signing secret can also interrupt queued deliveries. Reconcile outstanding payments before changing webhook configuration.

## 4. Collect a payment

Once payment processing is enabled, create a collection with the customer's mobile money number, operator, amount, and your reference:

```sh
curl --request POST "$SLIDE_BASE_URL/collections" \
  --header "X-Api-Key: $SLIDE_APPLICATION_API_KEY" \
  --header "Content-Type: application/json" \
  --header "Idempotency-Key: collection_order_1001" \
  --data '{
    "amount": 1000,
    "currency": "ZMW",
    "reference": "order_1001",
    "phoneNumber": "+260961234567",
    "operator": "mtn"
  }'
```

Use these request rules:

- `amount` is a positive integer expressed in [AMOUNT_UNIT]. Decimal values are not accepted. Confirm the denomination before converting amounts from your checkout or accounting system.
- `currency` must be `ZMW`.
- `reference` is your business reference, between 1 and 100 characters.
- `phoneNumber` must start with `+260`, followed by nine digits.
- `operator` must be `mtn` or `airtel`, with processing enabled for the selected operator.
- `Idempotency-Key` must contain 8–128 letters, digits, underscores, or hyphens.

The example requests a collection of **1000 [AMOUNT_UNIT]**. Store the returned `data.collection.id` alongside your reference.

An HTTP `200` response means Slide returned the payment record. It does not confirm that the customer has paid. Use the payment's `status` to determine its outcome.

To check the collection:

```sh
curl "$SLIDE_BASE_URL/collections/YOUR_COLLECTION_ID" \
  --header "X-Api-Key: $SLIDE_APPLICATION_API_KEY"
```

When the collection becomes `successful`, its amount is added to your available partner balance. A collection that is still `created`, `pending`, or `unknown` does not provide funds for a payout.

## 5. Check your available balance

Payouts require funds already available in your partner balance. Fund that balance through successful collections before sending disbursements.

Retrieve your configuration using your application key:

```sh
curl "$SLIDE_BASE_URL/partner/config" \
  --header "X-Api-Key: $SLIDE_APPLICATION_API_KEY"
```

Read these fields from `data.config`:

- `collateral`: funds currently available for new payouts.
- `reservedCollateral`: funds held for payouts that have not reached a final outcome.
- `currency`: the balance currency, currently `ZMW`.

The balance fields are returned as integer strings. Use integer-safe arithmetic when reading them. `collateral` already excludes reserved funds, so do not subtract `reservedCollateral` from it again.

Your partner balance is shared across your applications. Collections in one application can fund payouts in another application under the same partner account. Payment records remain scoped to the application that created them.

## 6. Send a disbursement

Create a payout to send money to a recipient's mobile money account:

```sh
curl --request POST "$SLIDE_BASE_URL/payouts" \
  --header "X-Api-Key: $SLIDE_APPLICATION_API_KEY" \
  --header "Content-Type: application/json" \
  --header "Idempotency-Key: payout_transfer_1001" \
  --data '{
    "amount": 1000,
    "currency": "ZMW",
    "reference": "transfer_1001",
    "phoneNumber": "+260961234567",
    "operator": "mtn"
  }'
```

Payouts use the same amount, currency, reference, phone number, operator, and idempotency rules as collections. Store the returned `data.payout.id`.

When a new payout is created, Slide moves its amount from available funds to reserved funds. The available balance check and reservation happen together, so a balance you read earlier does not guarantee that a later payout will be accepted.

If there are insufficient available funds, the API returns HTTP `409` with:

```json
{
    "message": "Insufficient collateral"
}
```

Check the payout's current status:

```sh
curl "$SLIDE_BASE_URL/payouts/YOUR_PAYOUT_ID" \
  --header "X-Api-Key: $SLIDE_APPLICATION_API_KEY"
```

When the payout is `successful`, the reserved funds have been used for the disbursement. When it is `failed`, the reservation is released and the funds become available again. Funds remain reserved while the outcome is unresolved, including when the status is `unknown`.

## 7. Handle payment outcomes

Collections and payouts use these statuses:

- `created`: the payment has been recorded for processing.
- `pending`: the payment is awaiting a final outcome.
- `successful`: the payment has completed successfully.
- `failed`: the payment has reached a confirmed failure outcome.
- `unknown`: the outcome has not been confirmed and needs further reconciliation.

Treat only `successful` as proof that the payment completed. Do not treat `pending`, `unknown`, a timeout, or a missing webhook as a failed payment. Check the original payment before creating a replacement.

Slide sends terminal outcomes to your configured webhook URLs using these event types:

- `collection.successful`
- `collection.failed`
- `payout.successful`
- `payout.failed`

Each webhook body contains `type`, identifying the event, and `payment`, containing the payment record. Use `payment.id` and `payment.reference` to match it to your records.

### Verify webhook requests

Webhook requests include:

- `X-Slide-Event-Id`: identifies the event and stays the same across delivery retries.
- `X-Slide-Timestamp`: the delivery timestamp as Unix seconds.
- `X-Slide-Signature`: `sha256=` followed by a hexadecimal HMAC-SHA256 signature.

Compute the expected signature using your webhook secret over the timestamp header, a literal period (`.`), and the exact raw request-body bytes, in that order. Use a constant-time comparison to verify it. Verify against the raw body before parsing or reserializing JSON, and reject timestamps outside your accepted freshness window.

Persist valid events before acknowledging them, deduplicate using `X-Slide-Event-Id`, and return a completed `2xx` response within 10 seconds. Perform longer business processing asynchronously.

Failed webhook deliveries are retried, with up to 10 total delivery attempts. Handle duplicate deliveries safely. Use the collection or payout status endpoint if a notification is missing; webhook delivery is not guaranteed.

### Retry payment requests safely

Use a new idempotency key for each new collection or payout. Persist that key before sending the request.

If a request times out or its response is lost, retry with the **same key and identical payment instructions**. If the payment already exists, Slide returns its existing record.

Reusing the key with different payment instructions returns HTTP `409`. An idempotency key is scoped to the application and payment type. Your `reference` helps reconciliation but does not replace the idempotency key.

## 8. Reconcile your records

Use your application key to retrieve payment and transaction records:

- `GET /collections` and `GET /collections/{collectionId}`
- `GET /payouts` and `GET /payouts/{payoutId}`
- `GET /transactions` and `GET /transactions/{transactionId}`

List endpoints accept `limit` from 1 to 100, defaulting to 20. If the response includes `data.cursor`, send that value as the `cursor` query parameter to fetch the next page. An omitted cursor means there are no more results in that page sequence.

Transaction records include a `paymentId` linking them to a payment. A transaction record is created when the payment is recorded; its existence does not confirm successful settlement. Read the linked collection or payout for its current status.

## Common errors

- **`400` — Invalid request:** check the request fields and any returned `validationErrors`, including the idempotency key.
- **`401` — Unauthorised:** check that the API key is valid and active.
- **`403` — Forbidden:** check that you are using the correct key scope and that your partner and application are active.
- **`404` — Not found:** check the resource ID and ensure you are using the key for the application that owns it.
- **`409` — Conflict:** read the response message. It may identify insufficient collateral, an idempotency mismatch, or a concurrent change.
- **`503` — Service unavailable:** contact Slide to confirm service and operator availability before resubmitting.

When contacting [ONBOARDING_CONTACT], include the payment ID, your reference, the approximate request time, and the HTTP status or error message. Keep API keys and webhook secrets out of support messages.
