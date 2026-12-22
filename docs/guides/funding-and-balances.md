# Funding and balances

Successful collections credit your partner's collateral balance. Payouts reserve available collateral and consume or release that reservation when their outcome is confirmed.

:::note Shared funding
The balance belongs to the partner and is shared across all of its applications. Payment records and webhook configuration remain scoped to the application that created them.
:::

## Read available and reserved funds

Use your application key to read `/partner/config`. Load the `.env` file created in [Getting started](./getting-started.md) first:

```bash title="Read the partner balance"
set -a
. ./.env
set +a

curl "$SLIDE_BASE_URL/partner/config" \
  --header "X-Api-Key: $SLIDE_APPLICATION_API_KEY"
```

The response includes these fields inside `data.config`:

- `collateral`: funds currently available for new payouts.
- `reservedCollateral`: funds held for payouts whose outcome is unresolved.
- `currency`: `ZMW`.

Both balance amounts are integer strings in [AMOUNT_UNIT]. Use integer-safe arithmetic and confirm the denomination with [ONBOARDING_CONTACT] before converting values for display or accounting.

:::important Available means available
`collateral` already excludes reserved funds. Do not subtract `reservedCollateral` from it again when checking payout capacity.
:::

## Fund payouts with collections

1. After payment activation, create a [collection](./collections.md).
2. Wait for its status to become `successful`.
3. Read the available balance and submit a [payout](./payouts.md) within the available funding.

Collections in `created`, `pending`, `unknown`, or `failed` do not credit available funding. A transaction record or HTTP `200` is not evidence that a collection settled.

Collections received by one application can fund payouts from another application under the same partner. Confirm any other funding arrangements with [ONBOARDING_CONTACT].

## Understand payout reservations

When a new payout is recorded, its amount moves from available `collateral` to `reservedCollateral`. The check and reservation happen together; an earlier balance response does not guarantee that a later payout will be accepted.

The reservation changes only when the outcome is confirmed:

- `successful`: the reserved amount is consumed; it does not return to available funds.
- `failed`: the reserved amount returns to available collateral.
- `created`, `pending`, or `unknown`: the amount remains reserved.

Replaying the same payout with its original [idempotency key](./idempotency.md) does not reserve the amount again. Never release a reservation in your own accounting solely because a request timed out or a notification is missing.

## Reconcile balances and records

Read current collection and payout statuses alongside your balance. `/transactions` records the payment instructions and links to each payment through `paymentId`; it does not report settlement status. Follow [Pagination](./pagination.md) to retrieve every page, and use [Payment statuses](./payment-statuses.md) to identify unresolved items.

Balance responses are snapshots, not an application-specific allocation or a replacement for reconciliation.
