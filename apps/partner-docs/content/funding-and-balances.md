# Funding and balances

Use successful collections to fund payouts from the same application. A collection adds its amount minus its collection fee to available funds. A payout reserves its amount plus its payout fee until its outcome is confirmed.

Each application has its own balance and fees. Funds collected by one application are not available to another application.

## 1. Read the application balance

Load the credentials from [Getting started](./getting-started.md#1-get-partner-access) into your current shell, then use your application key and API base URL:

```bash title="Read available and reserved funds"
curl "$SLIDE_BASE_URL/partner/config" \
  --header "X-Api-Key: $SLIDE_APPLICATION_API_KEY"
```

The following example shows an application after a successful collection of 10.50 kwacha (K10.50) with no fee:

```json title="Application configuration"
{
    "message": "Ok",
    "data": {
        "config": {
            "id": "20000000-0000-4000-8000-000000000001",
            "partnerId": "10000000-0000-4000-8000-000000000001",
            "name": "Checkout",
            "active": true,
            "createdAt": "2026-12-22T10:00:00.000Z",
            "collectionWebhookUrl": "https://your-app.example/webhooks/slide",
            "payoutWebhookUrl": "https://your-app.example/webhooks/slide",
            "webhookSecretConfigured": true,
            "collateral": 10.5,
            "reservedCollateral": 0,
            "collectionFee": 0,
            "payoutFee": 0,
            "currency": "ZMW"
        }
    }
}
```

Read these fields in `data.config`:

- `collateral`: funds currently available for new payouts.
- `reservedCollateral`: funds held for unresolved payouts, including their fees.
- `collectionFee`: the fixed fee for each successful collection.
- `payoutFee`: the fixed fee for each successful payout.
- `currency`: `ZMW`.

All balances, fees, and payment amounts are kwacha as JSON numbers with at most two decimal places across configuration, payments, transactions, and webhooks. Both `10` and `10.50` are valid amounts; `10.50` represents K10.50. Use decimal-safe arithmetic in your own accounting. Monetary strings and values such as `10.501` are invalid API input; send `"amount": 10.50` with the separate `"currency": "ZMW"` field.

`collateral` already excludes reserved funds. Do not subtract `reservedCollateral` again. These balance and fee fields are read-only through the partner API; contact [ONBOARDING_CONTACT] with questions about fees or funding arrangements.

## 2. Confirm collection funding

Create a [collection](./collections.md), then wait for `status: "successful"`. Only success adds `amount - feeAmount` to available collateral.

Collections in `created`, `pending`, `unknown`, or `failed` provide no funding. An HTTP `200` response or a transaction record does not confirm receipt of money.

For the example above, a successful collection with `amount: 10.50` and `feeAmount: 0` makes 10.50 kwacha available. Read the balance again before creating a payout.

## 3. Account for payout reservations

Creating a [payout](./payouts.md) moves `amount + feeAmount` from `collateral` to `reservedCollateral`. The balance check and reservation happen together, so an earlier balance read does not guarantee acceptance of a later request.

With 10.50 kwacha available and a zero payout fee, creating a payout for 5.25 kwacha (K5.25) leaves:

- `collateral`: `5.25`.
- `reservedCollateral`: `5.25`.

The outcome determines what happens next:

- `successful`: the reservation is consumed. Available funds remain `5.25` and reserved funds return to `0`.
- `failed`: the full reservation, including any fee, returns to available funds. In this example, available funds return to `10.50`.
- `created`, `pending`, or `unknown`: the full reservation stays in place.

An idempotent retry does not reserve funds again. A timeout or missing webhook does not release funds. Read the original payout's [status](./payment-statuses.md) and contact [ONBOARDING_CONTACT] if its outcome remains unresolved.

## 4. Reconcile fees and payment records

New applications start with `collectionFee` and `payoutFee` set to `0`. Each payment records the applicable fee in kwacha as `feeAmount` when it is created. Later fee changes do not alter existing payments.

`feeApplied` starts as `false` and becomes `true` only when a payment succeeds, including when its fee is zero. Failed payments do not apply a fee. A successful collection credits `amount - feeAmount`; a successful payout consumes its reserved `amount + feeAmount`.

Use `GET /collections` and `GET /payouts` to reconcile payment outcomes. `GET /transactions` provides records linked by `paymentId`; these records do not include settlement status. Retrieve the linked payment to confirm its outcome and follow [Pagination](./pagination.md) for every list.

Balance responses are snapshots. Reconcile them with current payment statuses and your own records.
