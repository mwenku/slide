# Getting started

Create an application and make your first authenticated request to the Slide partner API. A collection receives money from a customer's mobile money account; a payout sends money to a recipient's account.

:::important Payment activation
Payment processing is currently disabled. Contact [ONBOARDING_CONTACT] to confirm activation, available operators, and your environment before submitting collections or payouts.
:::

## 1. Get partner access

Contact [ONBOARDING_CONTACT] with your business name and contact email. Slide creates your partner account administratively and supplies your partner API key and API base URL.

Save these values in your backend's `.env` file. Replace the placeholders; `[API_BASE_URL]` must include `/v1` and have no trailing slash.

```bash title=".env"
SLIDE_BASE_URL="[API_BASE_URL]"
SLIDE_PARTNER_API_KEY="YOUR_PARTNER_API_KEY"
```

Keep API keys on your backend and out of source control, logs, browser code, and mobile bundles. See [Authentication](./authentication.md) for key scopes and access errors.

## 2. Create an application

Load `.env` into the shell running the cURL examples:

```bash title="Terminal"
set -a
. ./.env
set +a
```

Create an application with your partner key:

```bash title="Create an application"
curl --request POST "$SLIDE_BASE_URL/apps" \
  --header "X-Api-Key: $SLIDE_PARTNER_API_KEY" \
  --header "Content-Type: application/json" \
  --data '{"name":"My payment integration"}'
```

Save `data.application.id` and `data.apiKey` from the response. The application key is returned only when created or rotated; its original value cannot be retrieved later.

## 3. Read your application configuration

Add the application key to `.env`:

```bash title=".env"
SLIDE_APPLICATION_API_KEY="YOUR_APPLICATION_API_KEY"
```

Reload the file and use the application key for this request:

```bash title="Read configuration"
set -a
. ./.env
set +a

curl "$SLIDE_BASE_URL/partner/config" \
  --header "X-Api-Key: $SLIDE_APPLICATION_API_KEY"
```

A successful response contains `data.config`, including webhook configuration and the shared partner balance. `collateral` is available funding; `reservedCollateral` is funding held for unresolved payouts. Both are integer strings, and `collateral` already excludes reservations.

## Continue your integration

1. [Configure and verify webhooks](./webhooks.md) before submitting payments.
2. After activation, [create a collection](./collections.md). Confirm [AMOUNT_UNIT] with [ONBOARDING_CONTACT] before choosing an amount.
3. Read [Funding and balances](./funding-and-balances.md), then [create a payout](./payouts.md) using available funds.
4. Implement [idempotency](./idempotency.md), [payment status handling](./payment-statuses.md), and [error recovery](./errors.md).

Use [Applications](./applications.md) for application and key management, [Pagination](./pagination.md) for list endpoints, and the [API reference](./api-reference.md) for request and response schemas.
