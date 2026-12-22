# Authentication

The partner API authenticates backend requests with an API key in the `X-Api-Key` header. The key determines which partner or application you can access.

:::note Before you start
Slide creates partner accounts administratively. Get your partner key and `[API_BASE_URL]` from [ONBOARDING_CONTACT], then follow [Getting started](./getting-started.md) to create an application.
:::

## Choose the correct key

Use your **partner API key** to create, list, update, and manage keys for applications through `/apps` routes.

Use an **application API key** for:

- Collections and payouts: `/collections` and `/payouts`.
- Transaction records: `/transactions`.
- Application webhook configuration and shared balances: `/partner/config`.
- MTN user lookup: `/users/{phoneNumber}`.
- Rotating the application's own key: `/key/generate`.

An application key cannot manage applications. A partner key cannot submit payments or read application configuration. Application keys access payment and transaction records belonging to that application, even though the partner balance is shared across applications.

## Send an authenticated request

Store your application key in your backend environment. `[API_BASE_URL]` includes `/v1`, without a trailing slash.

```bash title=".env"
SLIDE_BASE_URL="[API_BASE_URL]"
SLIDE_APPLICATION_API_KEY="YOUR_APPLICATION_API_KEY"
```

Load the file before using cURL:

```bash title="Read application configuration"
set -a
. ./.env
set +a

curl "$SLIDE_BASE_URL/partner/config" \
  --header "X-Api-Key: $SLIDE_APPLICATION_API_KEY"
```

## Look up an MTN user

`GET /users/{phoneNumber}` also requires an application key. It accepts `260` followed by nine digits, with an optional leading `+`, and currently supports the `26076` and `26096` prefixes. Other operator prefixes are rejected.

After loading `.env` as above, make the lookup in the same shell:

```bash title="Look up an MTN user"
curl "$SLIDE_BASE_URL/users/260961234567" \
  --header "X-Api-Key: $SLIDE_APPLICATION_API_KEY"
```

The response contains `data.operator`, the normalized `data.phoneNumber` without `+`, and `data.user`. User attributes may be absent. The lookup depends on MTN service availability; a successful lookup does not confirm that payment processing is activated. See the [API reference](./api-reference.md) for its response schema.

## Store and rotate keys

Keep keys on your backend. Exclude them from source control, request logs, analytics, browser code, and mobile bundles. Treat the partner key as a management credential and give each integration its own application key.

New application keys appear as `data.apiKey` only in creation and rotation responses. Rotation immediately invalidates the application's previous active keys. Use the partner key to recover access if an application key is lost or revoked. See [Application key management](./applications.md#manage-application-keys).

## Diagnose access failures

- `401 Unauthorised`: the key is missing, malformed, unknown, or inactive, or the partner account is inactive.
- `403 Forbidden`: the key has the wrong scope, or the application is inactive or unavailable to that key.
- `404 Not found`: the requested record does not exist within the authenticated partner or application scope.

Changing keys does not establish a payment's outcome. Reconcile outstanding payments using their original application and payment IDs. See [Errors](./errors.md) for response formats and recovery guidance.
