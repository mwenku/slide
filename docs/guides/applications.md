# Applications

An application identifies an integration within your partner account. Each application has its own API key, payment records, transaction records, and webhook configuration. All applications under the partner share the same collateral balance.

:::note Management access
Use your partner API key for every `/apps` request. Use the resulting application key for payments and `/partner/config`. See [Authentication](./authentication.md).
:::

## Create an application

Send `POST /apps` with a `name` between 1 and 120 characters after trimming whitespace. The [quickstart](./getting-started.md#2-create-an-application) includes a complete request.

A successful response contains `data.application` and `data.apiKey`. Store the application ID and save the key securely when returned. You cannot retrieve the original key later.

## List and read applications

Use the `.env` file from the quickstart and add an application ID from your creation response:

```bash title=".env"
SLIDE_APPLICATION_ID="YOUR_APPLICATION_ID"
```

Load your environment, then list applications:

```bash title="List applications"
set -a
. ./.env
set +a

curl --get "$SLIDE_BASE_URL/apps" \
  --header "X-Api-Key: $SLIDE_PARTNER_API_KEY" \
  --data-urlencode "limit=20"
```

Results are in `data.apps`. Continue with `data.cursor` when present, as described in [Pagination](./pagination.md).

Read one application using its ID:

```bash title="Read an application"
curl "$SLIDE_BASE_URL/apps/$SLIDE_APPLICATION_ID" \
  --header "X-Api-Key: $SLIDE_PARTNER_API_KEY"
```

The application appears in `data.application`. Application IDs must be UUIDs; a missing application or one owned by another partner returns `404`.

## Update an application

`PATCH /apps/{appId}` accepts `name`, `active`, or both. Provide at least one field; additional fields are rejected.

```bash title="Rename an application"
curl --request PATCH "$SLIDE_BASE_URL/apps/$SLIDE_APPLICATION_ID" \
  --header "X-Api-Key: $SLIDE_PARTNER_API_KEY" \
  --header "Content-Type: application/json" \
  --data '{"name":"My checkout integration"}'
```

Set `active` to `false` to deactivate an application or `true` to reactivate it. Deactivation blocks application-key requests and can interrupt outstanding processing and webhook delivery. It does not establish failure or release unresolved payout reservations. Reconcile outstanding payments before changing the active state.

## Manage application keys

### Rotate using the partner key

Generate a replacement key for an application:

```bash title="Rotate an application key"
curl --request POST "$SLIDE_BASE_URL/apps/$SLIDE_APPLICATION_ID/key/generate" \
  --header "X-Api-Key: $SLIDE_PARTNER_API_KEY"
```

Save `data.apiKey` and update the backend using that application. All previous active application keys are invalidated immediately. Coordinate this change across every service using the key.

An active application can also rotate its own key with `POST /key/generate`, authenticated with its current application key. This route rotates the application key, despite having no application ID in the path.

### Revoke application keys

Use your partner key to revoke all active keys for the application:

```bash title="Revoke application keys"
curl --request DELETE "$SLIDE_BASE_URL/apps/$SLIDE_APPLICATION_ID/key" \
  --header "X-Api-Key: $SLIDE_PARTNER_API_KEY"
```

The response is `{"message":"Ok","data":{}}`. Revocation removes application-key access; it does not cancel payments. Generate a replacement through the partner management route to restore access.

## Configure payments and notifications

Read or update webhook settings through `/partner/config` using the application key. Follow [Webhooks](./webhooks.md) for configuration and [Funding and balances](./funding-and-balances.md) for the balance fields returned with it. Full endpoint schemas are in the [API reference](./api-reference.md).
