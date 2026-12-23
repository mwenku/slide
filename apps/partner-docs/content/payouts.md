# Payouts

A payout sends money to a recipient's mobile money account. Creating a payout reserves its amount plus its payout fee from the same application's available balance.

## 1. Check available funds

Complete [Getting started](./getting-started.md), configure [webhooks](./webhooks.md), and confirm your environment and available operators with [ONBOARDING_CONTACT]. Use your application's API key for every request below.

Read `GET /partner/config` and check `data.config.collateral`, as described in [Funding and balances](./funding-and-balances.md). This is the amount currently available for new payouts. It must cover the payout amount plus the configured payout fee.

A successful [collection](./collections.md) funds only the application that received it. A balance response is a snapshot: another payout can reserve funds before your next request arrives.

Payouts require the same body fields as collections: a positive kwacha `amount` with at most two decimal places, `currency: "ZMW"`, your `reference`, a `+260` phone number, and an available `mtn` or `airtel` operator. Send `5.25` for K5.25; whole kwacha amounts such as `5` are also valid. Values with more than two decimal places and monetary strings are invalid. Send only these fields.

Save the instructions and a new [idempotency key](./idempotency.md) before creating each payout. The `Idempotency-Key` header requires 8–128 letters, digits, underscores, or hyphens.

## 2. Create a payout

Load your quickstart `.env` file into the current shell as shown in [Getting started](./getting-started.md#1-get-partner-access). This example pays **5.25 kwacha (K5.25)** to the recipient:

```bash title="Create a payout"
curl --request POST "$SLIDE_BASE_URL/payouts" \
  --header "X-Api-Key: $SLIDE_APPLICATION_API_KEY" \
  --header "Content-Type: application/json" \
  --header "Idempotency-Key: payout_transfer_1001" \
  --data '{
    "amount": 5.25,
    "currency": "ZMW",
    "reference": "transfer_1001",
    "phoneNumber": "+260961234567",
    "operator": "mtn"
  }'
```

An illustrative HTTP `200` response is:

```json title="Payout created"
{
    "message": "Ok",
    "data": {
        "payout": {
            "id": "30000000-0000-4000-8000-000000000002",
            "partnerId": "10000000-0000-4000-8000-000000000001",
            "applicationId": "20000000-0000-4000-8000-000000000001",
            "type": "payout",
            "status": "created",
            "amount": 5.25,
            "feeAmount": 0,
            "feeApplied": false,
            "currency": "ZMW",
            "reference": "transfer_1001",
            "phoneNumber": "+260961234567",
            "operator": "mtn",
            "providerReference": null,
            "sandbox": true,
            "createdAt": "2026-12-23T10:05:00.000Z",
            "updatedAt": "2026-12-23T10:05:00.000Z"
        }
    }
}
```

Save `data.payout.id` with your reference and idempotency key. `amount` and `feeAmount` are kwacha as JSON numbers with at most two decimal places. HTTP `200` returns a payment record; confirm delivery to the recipient using its status.

For a new payout, `amount + feeAmount` moves from available `collateral` into `reservedCollateral`. Repeating the request with the original key and unchanged instructions returns the existing payout without reserving funds again.

If available funds are insufficient, the API returns HTTP `409`:

```json title="Insufficient funds"
{
    "message": "Insufficient collateral"
}
```

Read the application's current balance and reconcile its unresolved payouts before retrying. If the operator is unavailable, the API returns `503`; contact [ONBOARDING_CONTACT] to confirm availability.

## 3. Confirm the outcome

Receive `payout.successful` or `payout.failed` through your verified webhook receiver. You can also retrieve the payout with the same application's key:

```bash title="Read a payout"
curl "$SLIDE_BASE_URL/payouts/30000000-0000-4000-8000-000000000002" \
  --header "X-Api-Key: $SLIDE_APPLICATION_API_KEY"
```

Read `data.payout.status`:

- `successful`: the payout completed and the reserved amount and fee were consumed.
- `failed`: confirmed failure; the amount and fee reservation returned to available collateral.
- `created`, `pending`, or `unknown`: unresolved; the amount and fee remain reserved.

`feeAmount` is the payout fee in kwacha, fixed when this payment was created. `feeApplied` becomes `true` only on success, including when the fee is zero. Failed payouts do not apply a fee.

Do not issue a replacement solely because a request timed out, a webhook is missing, or the status is `unknown`. Retrieve the original payout first. If you did not receive its ID, retry the original request with its original key and unchanged instructions. For a persistently unresolved outcome, contact [ONBOARDING_CONTACT] with the payment ID and reference. See [Payment statuses](./payment-statuses.md).

## 4. Reconcile payouts

Use `GET /payouts` to list this application's payouts and follow [Pagination](./pagination.md). `GET /transactions` returns records linked to payouts through `paymentId`; read the linked payout for its current status.

Use [Funding and balances](./funding-and-balances.md) to reconcile reservations and the [API reference](./api-reference.md) for complete request and response schemas.
