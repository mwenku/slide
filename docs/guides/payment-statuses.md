# Payment statuses

Use the collection or payout's `status` to decide whether a payment completed. HTTP success, the existence of a transaction record, and webhook delivery are separate from payment settlement.

:::important Confirm the outcome
Only `successful` confirms a completed payment. An unresolved status, timeout, or missing webhook does not establish failure. For payouts, unresolved outcomes keep funds reserved.
:::

## Understand each status

### `created`

The payment has been recorded for processing. The recipient or customer outcome has not been confirmed. A new payout already holds a reservation at this point.

### `pending`

The payment is awaiting a final outcome. Keep it open in your records. A pending collection provides no funding; a pending payout retains its reservation.

### `successful`

The payment completed successfully. A successful collection credits the shared partner collateral balance. A successful payout consumes its reserved funds.

### `failed`

The payment reached a confirmed failure outcome. A failed collection provides no funding. A failed payout releases its reservation back to available collateral.

### `unknown`

The outcome has not been confirmed and requires reconciliation. This is unresolved, including when communication with the operator did not establish an outcome. It is not a confirmed failure and does not release payout funds.

## Track a payment to completion

1. Save the payment ID, application ID, reference, idempotency key, and original instructions when creating a payment.
2. Read `data.collection.status` or `data.payout.status` in the API response.
3. Process verified [webhooks](./webhooks.md) for terminal outcomes. If a notification is missing, use `GET /collections/{collectionId}` or `GET /payouts/{payoutId}` with the original application's key.
4. Keep `created`, `pending`, and `unknown` items open. Reconcile their current status before submitting a replacement payment.
5. If the outcome remains unresolved, contact [ONBOARDING_CONTACT] with the payment ID, reference, and approximate request time. Exclude API keys and webhook secrets.

The API does not promise that you will observe every intermediate status in order. Your integration must be able to handle a terminal outcome without first seeing `pending`.

## Recover after a lost API response

If a creation request times out before you receive an ID, retry the same payment type using the original idempotency key and identical instructions. An existing payment is returned instead of creating a duplicate. See [Idempotency](./idempotency.md).

Do not create a replacement with a new key solely because the first response or webhook was lost.

## Use transactions for reconciliation

`GET /transactions` and `GET /transactions/{transactionId}` return transaction records for the authenticated application. Each record includes `paymentId`, linking it to a collection or payout, and `type`, identifying which endpoint to read.

A transaction record is created when the payment is recorded and does not contain settlement status. Read the linked payment for its current outcome. Follow [Pagination](./pagination.md) when retrieving lists and [Funding and balances](./funding-and-balances.md) when reconciling reservations.
