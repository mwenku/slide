# Idempotency

Every collection and payout creation request requires an `Idempotency-Key` header. Keep the same key and payment instructions when retrying a request whose response was lost.

## 1. Save a key for each payment

Choose a unique key for each new payment. Keys must contain 8–128 letters, digits, underscores, or hyphens. Save the key and complete payment instructions before sending the request.

The key applies to one application and payment type. Collections and payouts have separate scopes, as do different applications. Use the original application's key and original endpoint when retrying.

Your business `reference` helps match records but does not prevent duplicate payments or replace an idempotency key.

## 2. Keep the instructions unchanged

Keep all five request fields unchanged on a retry:

- `amount`
- `currency`
- `reference`
- `phoneNumber`
- `operator`

The same key and matching instructions return the existing payment with its current status. They do not create another collection or reserve payout funds again.

The same key with different instructions returns HTTP `409`:

```json title="Idempotency conflict"
{
    "message": "Idempotency key is already used for different payment instructions"
}
```

Compare the request with your saved instructions and reconcile the original payment before taking further action. Changing the key can create a second payment.

## 3. Retry the original request

For example, save this original collection request as `collection.json` before sending it:

```json title="collection.json"
{
    "amount": 1050,
    "currency": "ZMW",
    "reference": "order_1001",
    "phoneNumber": "+260961234567",
    "operator": "mtn"
}
```

Keep its original key alongside the base URL and application key from [Getting started](./getting-started.md):

```bash title=".env"
SLIDE_IDEMPOTENCY_KEY="collection_order_1001"
```

After loading `.env` into your shell, send the original body and key:

```bash title="Send or retry the collection"
curl --request POST "$SLIDE_BASE_URL/collections" \
  --header "X-Api-Key: $SLIDE_APPLICATION_API_KEY" \
  --header "Content-Type: application/json" \
  --header "Idempotency-Key: $SLIDE_IDEMPOTENCY_KEY" \
  --data-binary @collection.json
```

If the response is lost, repeat this request unchanged. Save the returned `data.collection.id` and read its `status`; HTTP `200` alone does not confirm success. The [Collections](./collections.md) guide shows the complete response.

For a payout, repeat the original `/payouts` request with its original key and saved payout body. Never switch applications, payment types, or keys to recover an uncertain request.

If you already have the payment ID, retrieve its current status using `GET /collections/{collectionId}` or `GET /payouts/{payoutId}`. Follow [Payment statuses](./payment-statuses.md) for unresolved outcomes and [Errors](./errors.md) for request failures.
