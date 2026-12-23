# Collections

A collection receives money from a customer's mobile money account. When it becomes `successful`, its amount minus the collection fee becomes available for payouts from the same application.

## 1. Prepare your integration

Complete [Getting started](./getting-started.md) and [configure webhooks](./webhooks.md) before creating payments. Use your application's API key for every request below. Confirm your environment and available operators with [ONBOARDING_CONTACT].

Collection requests require:

- `amount`: a positive integer number of ngwee. Send `1050` for K10.50; a fractional amount such as `10.50` is invalid.
- `currency`: `ZMW`.
- `reference`: your business reference, 1–100 characters after surrounding whitespace is removed.
- `phoneNumber`: `+260` followed by nine digits.
- `operator`: `mtn` or `airtel`, available for your application and environment.
- `Idempotency-Key`: 8–128 letters, digits, underscores, or hyphens in the request header.

Send only these body fields. Save the original instructions and [idempotency key](./idempotency.md) before sending the request.

## 2. Create a collection

Load your quickstart `.env` file into the current shell as shown in [Getting started](./getting-started.md#1-get-partner-access). Replace the example customer details and use a new idempotency key for each new collection.

```bash title="Create a collection"
curl --request POST "$SLIDE_BASE_URL/collections" \
  --header "X-Api-Key: $SLIDE_APPLICATION_API_KEY" \
  --header "Content-Type: application/json" \
  --header "Idempotency-Key: collection_order_1001" \
  --data '{
    "amount": 1050,
    "currency": "ZMW",
    "reference": "order_1001",
    "phoneNumber": "+260961234567",
    "operator": "mtn"
  }'
```

This requests **1050 ngwee (K10.50)**. There are 100 ngwee in 1 kwacha. Keep the amount as a JSON number and the currency as the separate string `"ZMW"`; do not send `"1050"` or `"ZMW 1050"` as the amount. An illustrative HTTP `200` response is:

```json title="Collection created"
{
    "message": "Ok",
    "data": {
        "collection": {
            "id": "30000000-0000-4000-8000-000000000001",
            "partnerId": "10000000-0000-4000-8000-000000000001",
            "applicationId": "20000000-0000-4000-8000-000000000001",
            "type": "collection",
            "status": "created",
            "amount": 1050,
            "feeAmount": 0,
            "feeApplied": false,
            "currency": "ZMW",
            "reference": "order_1001",
            "phoneNumber": "+260961234567",
            "operator": "mtn",
            "providerReference": null,
            "sandbox": true,
            "createdAt": "2026-12-23T10:00:00.000Z",
            "updatedAt": "2026-12-23T10:00:00.000Z"
        }
    }
}
```

Save `data.collection.id` with your reference and idempotency key. `amount` and `feeAmount` are integer ngwee as JSON numbers. `sandbox` identifies whether the payment belongs to the sandbox environment.

HTTP `200` means the API returned a payment record. It can also return an existing collection when you repeat an idempotent request. Confirm payment using `data.collection.status`.

If an operator is unavailable, the API returns `503`. Contact [ONBOARDING_CONTACT] to confirm availability before retrying.

## 3. Confirm the outcome

Receive `collection.successful` or `collection.failed` through your verified webhook receiver. You can also retrieve the collection with the same application's key:

```bash title="Read a collection"
curl "$SLIDE_BASE_URL/collections/30000000-0000-4000-8000-000000000001" \
  --header "X-Api-Key: $SLIDE_APPLICATION_API_KEY"
```

Read `data.collection.status`:

- `successful`: the collection completed. Its `amount - feeAmount` is available in this application's balance.
- `failed`: the collection failed and provides no funding.
- `created`, `pending`, or `unknown`: the outcome remains unresolved and provides no funding yet.

`feeAmount` is the collection fee in integer ngwee, fixed when this payment was created. `feeApplied` becomes `true` only when the collection succeeds, including when the fee is zero.

A timeout or missing webhook does not establish failure. Retrieve the original collection before considering a replacement. If you did not receive its ID, retry with the original idempotency key and unchanged instructions. See [Payment statuses](./payment-statuses.md) and [Idempotency](./idempotency.md).

## 4. Use the available funds

After confirming success, read [Funding and balances](./funding-and-balances.md) before creating a [payout](./payouts.md). Funds belong to the application that received the collection.

For reconciliation, `GET /collections` lists this application's collections. `GET /transactions` returns records linked to payments through `paymentId`; retrieve the linked payment to confirm its status. Follow [Pagination](./pagination.md) for lists and the [API reference](./api-reference.md) for complete schemas.
