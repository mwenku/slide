# Applications

An application represents an integration within your partner account. It has its own API key, payments, transaction records, webhook settings, balance, and fees.

Use your **partner API key** for every `/apps` request on this page. Use the application's key for payments, customer lookup, and `/partner/config`.

## Create an application

Send `POST /apps` with a `name` between 1 and 120 characters after trimming whitespace. [Getting started](./getting-started.md#2-create-an-application) includes a complete request and response.

Webhook configuration is optional during creation:

- `webhookUrl` sets one HTTPS endpoint for both collections and payouts.
- `collectionWebhookUrl` and `payoutWebhookUrl` set separate endpoints.
- `webhookSecret` supplies a signing secret of 32–256 characters.

Do not combine `webhookUrl` with either per-type URL. When you provide a URL without `webhookSecret`, Slide generates a secret and returns it once in `data.webhookSecret`. A secret you supply is not returned.

Save `data.application.id` and `data.apiKey` from the response. The original key cannot be retrieved later. Read the application's current webhook settings, balance, and fees through `GET /partner/config` using its application key.

## List and read applications

Use the credentials from [Getting started](./getting-started.md). Save the application ID from your creation response in `.env`:

```bash title=".env"
SLIDE_APPLICATION_ID="20000000-0000-4000-8000-000000000001"
```

Load your environment and list your applications:

```bash title="List applications"
set -a
. ./.env
set +a

curl --get "$SLIDE_BASE_URL/apps" \
  --header "X-Api-Key: $SLIDE_PARTNER_API_KEY" \
  --data-urlencode "limit=20"
```

The response contains `data.apps`. When `data.cursor` is present, use it to request the next page as described in [Pagination](./pagination.md).

Read an application by ID:

```bash title="Read an application"
curl "$SLIDE_BASE_URL/apps/$SLIDE_APPLICATION_ID" \
  --header "X-Api-Key: $SLIDE_PARTNER_API_KEY"
```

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
        }
    }
}
```

Application IDs must be UUIDs. An application that does not exist or belongs to another partner returns `404`.

## Update an application

Send `PATCH /apps/{appId}` with one or more of `name`, `active`, `webhookUrl`, `collectionWebhookUrl`, `payoutWebhookUrl`, and `webhookSecret`. Unknown fields are rejected. Balance and fee fields are read-only.

```bash title="Rename an application"
curl --request PATCH "$SLIDE_BASE_URL/apps/$SLIDE_APPLICATION_ID" \
  --header "X-Api-Key: $SLIDE_PARTNER_API_KEY" \
  --header "Content-Type: application/json" \
  --data '{"name":"Store checkout"}'
```

The response contains the updated `data.application`, with the same fields as the read response above.

You can add or change webhook settings using the same route:

```bash title="Configure a shared webhook endpoint"
curl --request PATCH "$SLIDE_BASE_URL/apps/$SLIDE_APPLICATION_ID" \
  --header "X-Api-Key: $SLIDE_PARTNER_API_KEY" \
  --header "Content-Type: application/json" \
  --data '{
    "webhookUrl": "https://your-app.example/webhooks/slide",
    "webhookSecret": "YOUR_RANDOM_32_TO_256_CHARACTER_WEBHOOK_SECRET"
  }'
```

Replace the example secret with a random value of 32–256 characters. When configuring the first URL, supply a secret unless one is already stored. Omitting `webhookSecret` retains the stored secret. Update responses do not reveal it.

Use either `webhookUrl` or the per-type URL fields in a request. Set `webhookUrl` to `null` to clear both URLs, or clear a per-type URL individually. Omitted fields keep their current values. The application can also update these webhook settings through `PATCH /partner/config` using its own key; see [Webhooks](./webhooks.md).

Set `active` to `false` to deactivate an application, or `true` to reactivate it. Deactivation blocks application-key requests and can interrupt outstanding processing and notifications. It does not establish a payment's outcome or release unresolved payout reservations. Reconcile outstanding payments before changing the active state.

## Manage application keys

### Rotate with the partner key

Use your partner key to generate a replacement, including when the application's key has been lost:

```bash title="Rotate an application key"
curl --request POST "$SLIDE_BASE_URL/apps/$SLIDE_APPLICATION_ID/key/generate" \
  --header "X-Api-Key: $SLIDE_PARTNER_API_KEY"
```

```json title="Example response with a fictional key"
{
    "message": "Ok",
    "data": {
        "apiKey": "slide_sk_abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789"
    }
}
```

Save `data.apiKey` immediately and update every service using that application. Rotation invalidates all previous active application keys immediately; there is no overlap period.

### Rotate with the application key

An application can rotate its own key while its current key still works:

```bash title="Rotate the current application's key"
curl --request POST "$SLIDE_BASE_URL/key/generate" \
  --header "X-Api-Key: $SLIDE_APPLICATION_API_KEY"
```

The response has the same `data.apiKey` shape as partner-initiated rotation. Replace the current key immediately, including the value in your backend environment.

### Revoke application keys

Use your partner key to revoke all active keys for an application:

```bash title="Revoke application keys"
curl --request DELETE "$SLIDE_BASE_URL/apps/$SLIDE_APPLICATION_ID/key" \
  --header "X-Api-Key: $SLIDE_PARTNER_API_KEY"
```

The response is `{"message":"Ok","data":{}}`. Revocation removes application-key access; it does not cancel payments. Generate a replacement using the partner key to restore access.
