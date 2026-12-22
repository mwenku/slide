# Collections

A collection receives money from a customer's mobile money account. Only a `successful` collection credits the shared partner collateral balance available for payouts.

:::important Activation required
Payment processing is currently disabled. Confirm activation and operator availability with [ONBOARDING_CONTACT] before submitting a collection. The example below describes the request contract.
:::

## 1. Prepare the request

Create an application through [Getting started](./getting-started.md), use its application key, and [configure webhooks](./webhooks.md) to receive terminal outcomes.

Each request requires:

- `amount`: a positive integer in [AMOUNT_UNIT], at most `9007199254740991`. Confirm the denomination with [ONBOARDING_CONTACT]; do not infer a conversion from `ZMW`.
- `currency`: `ZMW`.
- `reference`: your business reference, between 1 and 100 characters after trimming whitespace.
- `phoneNumber`: `+260` followed by nine digits.
- `operator`: `mtn` or `airtel`, activated for your integration.
- `Idempotency-Key` header: 8–128 letters, digits, underscores, or hyphens.

Send only the documented fields. Decimal amounts and extra body fields are rejected. Persist your [idempotency key](./idempotency.md) and payment instructions before sending the request.

## 2. Create a collection

Load the `.env` file from the quickstart in the shell running this request. Replace the example payment instructions and use a unique key for a new collection.

```bash title="Create a collection"
set -a
. ./.env
set +a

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

This requests **1000 [AMOUNT_UNIT]**. A successful API response contains `data.collection`; store its `id` alongside your reference and idempotency key.

:::important Check the payment status
HTTP `200` means the API returned a payment record, which may also be an idempotent replay. It does not establish that the customer has paid. Read `data.collection.status` to determine the outcome.
:::

## 3. Track the outcome

Add the returned collection ID to `.env`, then reload the file:

```bash title=".env"
SLIDE_COLLECTION_ID="YOUR_COLLECTION_ID"
```

```bash title="Read a collection"
set -a
. ./.env
set +a

curl "$SLIDE_BASE_URL/collections/$SLIDE_COLLECTION_ID" \
  --header "X-Api-Key: $SLIDE_APPLICATION_API_KEY"
```

Use the same application's key. The response contains `data.collection` with its current status.

- `successful`: the collection completed and its amount credited the shared partner collateral balance.
- `failed`: a confirmed failure; the collection provides no funding.
- `created`, `pending`, or `unknown`: unresolved; the collection provides no funding yet.

Terminal notifications use `collection.successful` and `collection.failed`. A missing webhook or timeout does not establish failure. Check the existing collection before creating a replacement; see [Payment statuses](./payment-statuses.md).

## Reconcile collections

Use `GET /collections` to list this application's collections and follow [Pagination](./pagination.md). Transaction records are available through `GET /transactions`, with `paymentId` linking each record to its payment. A transaction's existence does not prove successful settlement.

See the [API reference](./api-reference.md) for complete schemas and [Errors](./errors.md) for failed API requests.
