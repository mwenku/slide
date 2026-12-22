# Idempotency

Every collection and payout creation request requires an `Idempotency-Key` header. Use it to retry the same payment safely when an API response is lost.

:::important Persist before sending
Save the key and original payment instructions before making a request. A business `reference` helps reconciliation but does not replace the idempotency key or prevent duplicate payments.
:::

## 1. Assign a key to each new payment

Keys must contain 8–128 letters, digits, underscores, or hyphens. Use a new key for each distinct payment and retain it with your records.

Keys are scoped to the application and payment type. A collection and a payout have separate scopes, as do two different applications. Retrying through another application does not recover the original payment.

## 2. Keep the payment instructions unchanged

The instructions associated with a key include all of:

- `amount`
- `currency`
- `reference`
- `phoneNumber`
- `operator`

Reusing a key with matching instructions returns the existing payment record and its current status. It does not create a second collection or reserve payout funds again.

Reusing a key with different instructions returns HTTP `409`:

```json title="Idempotency conflict"
{
    "message": "Idempotency key is already used for different payment instructions"
}
```

Do not change the key to bypass this conflict. Compare the request with the original instructions and reconcile the original payment first.

## 3. Retry an uncertain request

1. Use the same application and payment endpoint as the original request.
2. Send the original key and unchanged payment instructions.
3. Save the returned payment ID and inspect its [status](./payment-statuses.md). HTTP `200` does not itself confirm settlement.

For example, save the original JSON body from [Collections](./collections.md#2-create-a-collection) as `collection.json`. Keep the original key in your backend environment:

```bash title=".env"
SLIDE_IDEMPOTENCY_KEY="collection_order_1001"
```

Load it alongside the base URL and application key from the quickstart. This command can repeat that collection request with the same saved body and key:

```bash title="Retry the original collection"
set -a
. ./.env
set +a

curl --request POST "$SLIDE_BASE_URL/collections" \
  --header "X-Api-Key: $SLIDE_APPLICATION_API_KEY" \
  --header "Content-Type: application/json" \
  --header "Idempotency-Key: $SLIDE_IDEMPOTENCY_KEY" \
  --data-binary @collection.json
```

For a payout, use the original `/payouts` endpoint, payout key, and saved payout body instead. Handle service and conflict errors using [Errors](./errors.md); avoid issuing a new payment while the original outcome remains uncertain.
