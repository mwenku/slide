# Payment statuses

Read the collection or payout's `status` to determine its outcome. Only `successful` confirms a completed payment. Keep unresolved payments open in your records and query the original payment when a notification is missing.

## Understand each status

### `created`

The payment has been accepted for processing. Its outcome is not confirmed. A collection provides no available funds yet; a payout already holds its amount and fee in reserve.

### `pending`

The payment is awaiting a final outcome. Keep it open. A pending collection provides no funding, and a pending payout retains its full reservation.

### `successful`

The payment completed. A successful collection adds `amount - feeAmount` to its application's available collateral. A successful payout consumes its reserved `amount + feeAmount`.

`feeApplied` becomes `true`, including when `feeAmount` is zero.

### `failed`

The payment has a confirmed failure outcome. A failed collection provides no funding. A failed payout returns the full amount and fee reservation to available collateral. No fee is applied.

### `unknown`

The outcome is not confirmed. Keep the payment unresolved, retrieve its current status, and contact [ONBOARDING_CONTACT] if it remains unresolved. An `unknown` payout retains its full reservation.

A timeout or missing webhook does not establish a failed payment.

## Track a payment to completion

1. Save the payment ID, application ID, reference, original instructions, and idempotency key when creating the payment.
2. Read `data.collection.status` or `data.payout.status` from the response. HTTP `200` alone does not confirm that money moved.
3. Handle verified [webhooks](./webhooks.md) for `successful` and `failed` outcomes.
4. Query the original payment when you need its latest status or a webhook is missing. Keep using the original application's key and payment ID.
5. Keep `created`, `pending`, and `unknown` payments open. Contact [ONBOARDING_CONTACT] with the payment ID, reference, and approximate request time if their outcome remains unresolved. Exclude API keys and webhook secrets.

Use `GET /collections/{collectionId}` for a collection:

```bash title="Check a collection"
curl "$SLIDE_BASE_URL/collections/30000000-0000-4000-8000-000000000001" \
  --header "X-Api-Key: $SLIDE_APPLICATION_API_KEY"
```

Use `GET /payouts/{payoutId}` for a payout:

```bash title="Check a payout"
curl "$SLIDE_BASE_URL/payouts/30000000-0000-4000-8000-000000000002" \
  --header "X-Api-Key: $SLIDE_APPLICATION_API_KEY"
```

The responses contain `data.collection` or `data.payout`. Your integration may receive a terminal outcome without observing every intermediate status.

## Recover after a lost response

If a creation request times out before you receive a payment ID, resend the same payment request with its original idempotency key and unchanged instructions. An existing payment is returned without creating a duplicate. See [Idempotency](./idempotency.md).

Do not create a replacement with a new key solely because the first response or webhook was lost. Reconcile the original payment first, especially for payouts whose funds remain reserved.

## Reconcile transaction records

`GET /transactions` and `GET /transactions/{transactionId}` return records for the authenticated application. Each record includes `paymentId` and `type`, identifying the collection or payout to retrieve.

A transaction record does not contain settlement status and does not prove success. Read the linked payment for its current outcome. Follow [Pagination](./pagination.md) for lists and [Funding and balances](./funding-and-balances.md) when reconciling available and reserved funds.
