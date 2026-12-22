# Payouts

A payout sends money to a recipient's mobile money account. New payouts reserve funds from your partner's available collateral before processing.

:::important Activation required
Payment processing is currently disabled. Confirm activation and operator availability with [ONBOARDING_CONTACT] before submitting a payout. The example below describes the request contract.
:::

## 1. Check funding and payment instructions

Use an application API key from [Getting started](./getting-started.md). Configure [webhooks](./webhooks.md) and read [Funding and balances](./funding-and-balances.md) before submitting a payout.

The shared partner balance must have enough available `collateral` for the payout. A balance read is a snapshot; another payout can reserve funds before your request arrives.

Payouts use the same request fields and validation rules as [collections](./collections.md#1-prepare-the-request): a positive integer amount in [AMOUNT_UNIT], `ZMW`, your reference, a `+260` phone number, and an activated `mtn` or `airtel` operator. Confirm [AMOUNT_UNIT] with [ONBOARDING_CONTACT] before choosing an amount.

The `Idempotency-Key` header is required. Persist a unique key and the payment instructions before sending the request. Reuse that key and the same instructions for retries, as described in [Idempotency](./idempotency.md).

## 2. Create a payout

Load your quickstart `.env` file and replace the example recipient, reference, amount, and key:

```bash title="Create a payout"
set -a
. ./.env
set +a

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

This requests **1000 [AMOUNT_UNIT]**. A successful response contains `data.payout`; store its `id` with your reference and idempotency key.

For a new payout, the available-funds check and reservation happen together. The amount leaves `collateral` and enters `reservedCollateral`. An idempotent replay returns the existing payout without a second reservation.

If available funding is insufficient, the API returns HTTP `409`:

```json title="Insufficient funds response"
{
    "message": "Insufficient collateral"
}
```

HTTP `200` does not confirm that the recipient received money. Read the payout status to determine the outcome.

## 3. Track the payout

Add the returned ID to `.env`:

```bash title=".env"
SLIDE_PAYOUT_ID="YOUR_PAYOUT_ID"
```

Reload the file and retrieve the payout using the same application's key:

```bash title="Read a payout"
set -a
. ./.env
set +a

curl "$SLIDE_BASE_URL/payouts/$SLIDE_PAYOUT_ID" \
  --header "X-Api-Key: $SLIDE_APPLICATION_API_KEY"
```

Read `data.payout.status`:

- `successful`: the payout completed and the reservation was consumed.
- `failed`: confirmed failure; the reservation was released back to available collateral.
- `created`, `pending`, or `unknown`: unresolved; funds remain reserved.

:::important Unresolved payouts
An `unknown` status, timeout, or missing webhook does not authorize a replacement payout. Reconcile the original payment first to avoid paying twice. Unresolved funds remain reserved.
:::

Terminal notifications use `payout.successful` and `payout.failed`. See [Payment statuses](./payment-statuses.md) for handling each state and [Webhooks](./webhooks.md) for verified delivery handling.

## Reconcile payouts

Use `GET /payouts` to list this application's payouts, following [Pagination](./pagination.md). Retrieve linked transaction records with `/transactions`; their `paymentId` points to the payout. Transaction existence is not proof of successful settlement.

Full schemas are in the [API reference](./api-reference.md); recovery guidance is in [Errors](./errors.md).
