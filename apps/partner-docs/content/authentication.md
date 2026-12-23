# Authentication

Send your API key in the `X-Api-Key` header on every partner API request. The key determines which partner or application you can access.

Start with [Getting started](./getting-started.md) to receive your partner key and create an application.

## Choose the correct key

Your **partner API key** manages applications through `/apps`: create, list, read, update, rotate keys, and revoke keys.

An **application API key** accesses:

- Collections and payouts through `/collections` and `/payouts`.
- Transaction records through `/transactions`.
- Webhook configuration, balances, and fees through `/partner/config`.
- Customer information through `/users/{phoneNumber}`.
- Its own key rotation through `/key/generate`.

Application keys access only their application's records and balance. Using a partner key on an application endpoint, or an application key on a management endpoint, returns `403`.

## Authenticate a request

Save the Sandbox API base URL and your sandbox application key in your backend's `.env` file. Replace the key placeholder. The base URL includes `/v1` and has no trailing slash.

```bash title=".env"
SLIDE_BASE_URL="https://slideapi-partners-staging.up.railway.app/v1"
SLIDE_APPLICATION_API_KEY="YOUR_APPLICATION_API_KEY"
```

Slide sends your production API base URL by email. For live integration, replace the value of `SLIDE_BASE_URL` with the production URL from that email and use your production application key.

Load the file and make the request:

```bash title="Read application configuration"
set -a
. ./.env
set +a

curl "$SLIDE_BASE_URL/partner/config" \
  --header "X-Api-Key: $SLIDE_APPLICATION_API_KEY"
```

A successful response contains `data.config` for the application that owns the key. See the [configuration response example](./getting-started.md#3-read-your-application-configuration).

## Store and rotate keys

Keep keys in your backend's secret storage or local environment file. Exclude them from source control, logs, analytics, browser code, and mobile bundles. Keep your partner key available for application management and use an application key for each integration.

Application creation and rotation return the plaintext key in `data.apiKey` once. Read and list endpoints do not return it. If you lose an application key, use the partner key to [generate a replacement](./applications.md#manage-application-keys).

Rotation immediately invalidates all previous active keys for that application. Coordinate the update across every service that uses the key. An application can rotate its own key with `POST /key/generate`; the partner can rotate it with `POST /apps/{appId}/key/generate`.

## Resolve access failures

- `401`: the key is missing, malformed, unknown, or inactive, or the partner account is inactive. Check the configured key and replace a revoked key through application management.
- `403`: the key has the wrong scope or its application is inactive or unavailable. Check the endpoint's required key and the application's active state.
- `404`: the requested record does not exist within the authenticated partner or application scope. Check the ID and use the key for the application that created the record.

See [Errors](./errors.md) for response formats. Changing keys does not determine a payment's outcome; continue tracking outstanding payments using their original application and payment IDs.
