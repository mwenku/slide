# Getting started

Create an application, save its credentials, and make your first authenticated request to the Slide partner API. Your partner key manages applications; each application key accesses that application's payments, customer lookups, and configuration.

## 1. Get partner access

Contact Slide at [ONBOARDING_CONTACT] to have your partner account provisioned and receive your partner API key. Confirm the available payment operators before submitting payments. An unavailable operator or payment type returns `503`.

Save the Sandbox API base URL and your sandbox credentials in your backend's `.env` file. Replace the key placeholder. The base URL includes `/v1` and has no trailing slash.

```bash title=".env"
SLIDE_BASE_URL="https://slideapi-partners-staging.up.railway.app/v1"
SLIDE_PARTNER_API_KEY="YOUR_PARTNER_API_KEY"
```

Slide sends your production API base URL by email. For live integration, replace the value of `SLIDE_BASE_URL` with the production URL from that email and use credentials for the production environment.

Keep this file out of source control. API keys belong on your backend; see [Authentication](./authentication.md) for key scopes and storage guidance.

Load the file in the shell where you will run the examples:

```bash title="Terminal"
set -a
. ./.env
set +a
```

## 2. Create an application

Use your partner key to create an application. In this example, one webhook endpoint receives both collection and payout notifications. Replace the URL with your own publicly reachable HTTPS endpoint.

```bash title="Create an application"
curl --request POST "$SLIDE_BASE_URL/apps" \
  --header "X-Api-Key: $SLIDE_PARTNER_API_KEY" \
  --header "Content-Type: application/json" \
  --data '{
    "name": "Checkout",
    "webhookUrl": "https://your-app.example/webhooks/slide"
  }'
```

The response is `200 OK`. The IDs and credentials below are fictional:

```json title="Example response"
{
    "message": "Ok",
    "data": {
        "application": {
            "id": "20000000-0000-4000-8000-000000000001",
            "partnerId": "10000000-0000-4000-8000-000000000001",
            "name": "Checkout",
            "active": true,
            "createdAt": "2026-12-22T10:00:00.000Z"
        },
        "apiKey": "slide_sk_0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
        "webhookSecret": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
    }
}
```

Save these values before continuing:

- `data.application.id` identifies the application.
- `data.apiKey` authenticates requests for this application. It is returned only when created or rotated.
- `data.webhookSecret` verifies webhook signatures. Slide generates and returns it once when you provide a webhook URL without a secret.

Only `name` is required. If your webhook endpoint is not ready, omit `webhookUrl` and configure it later through [Applications](./applications.md#update-an-application). You can also supply your own signing secret or separate receiving URLs; see [Webhooks](./webhooks.md).

## 3. Read your application configuration

Add the application ID and application key from your response to `.env`:

```bash title=".env"
SLIDE_APPLICATION_ID="20000000-0000-4000-8000-000000000001"
SLIDE_APPLICATION_API_KEY="YOUR_APPLICATION_API_KEY"
```

Reload the file, then use the application key to read its configuration:

```bash title="Read configuration"
set -a
. ./.env
set +a

curl "$SLIDE_BASE_URL/partner/config" \
  --header "X-Api-Key: $SLIDE_APPLICATION_API_KEY"
```

```json title="Example response"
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
            "collateral": 0,
            "reservedCollateral": 0,
            "collectionFee": 0,
            "payoutFee": 0,
            "currency": "ZMW"
        }
    }
}
```

`webhookSecretConfigured` confirms that a signing secret is stored; this response never reveals it. Balances and fees belong to this application and are kwacha as JSON numbers with at most two decimal places. `collateral` is available funding and already excludes `reservedCollateral`, which is held for unresolved payouts. Use the values returned for your application when checking its current balance and fees.

## Continue your integration

1. [Verify webhook signatures](./webhooks.md) and handle duplicate notifications.
2. [Look up a customer](./customer-lookup.md) when your flow needs the operator's available customer details.
3. [Create a collection](./collections.md) to receive money from a customer's mobile money account.
4. Read [Funding and balances](./funding-and-balances.md), then [create a payout](./payouts.md) to send money to a recipient.
5. Implement [idempotency](./idempotency.md), [payment status handling](./payment-statuses.md), and [error recovery](./errors.md).

All API money values are kwacha as JSON numbers with at most two decimal places. Both `10` and `10.50` are valid amounts; `"amount": 10.50` means K10.50. Values such as `10.501` and monetary strings such as `"10.50"` or `"ZMW 10.50"` are invalid input. Send the amount and currency separately as `"amount": 10.50` and `"currency": "ZMW"`. Use [Applications](./applications.md) to manage applications and keys, and the [API reference](./api-reference.md) for endpoint schemas.
