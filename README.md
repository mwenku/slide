# Slide

Slide is an npm workspace. `apps/partners` contains the NestJS API and PostgreSQL persistence through Prisma. Each HTTP handler validates its inputs, performs checks and business logic, and returns its response directly, following `cc-be-partner`. `packages/core` contains entities, domain contracts, validation schemas, and small shared utilities. Responses follow the CC convention: `{ message: "Ok", data: ... }`.

Partner onboarding, app management, scoped API keys, configuration, collection/payout workflows, immutable transactions, collateral updates, and durable webhook jobs are implemented. **Payment submissions and operator callbacks return HTTP 503 until real Airtel/MTN adapters are configured in code.** There is no simulator or environment flag that enables fund movement. Rejected submissions create no payments, transactions, reservations, or jobs. Logs are internal.

## Local setup

Use Node.js 22.12 or newer. Run commands from the repository root.

```sh
AWS_PROFILE=cc-dev PREFIX=mwelwa npm install --ignore-scripts
AWS_PROFILE=cc-dev PREFIX=mwelwa npm run prepare
AWS_PROFILE=cc-dev PREFIX=mwelwa cp apps/partners/.env.example apps/partners/.env
AWS_PROFILE=cc-dev PREFIX=mwelwa npm run db:generate
AWS_PROFILE=cc-dev PREFIX=mwelwa npm run db:migrate
AWS_PROFILE=cc-dev PREFIX=mwelwa npm run partners
```

Set `DATABASE_URL` in `apps/partners/.env` to connect to your locally installed PostgreSQL before applying migrations. Set `ADMIN_API_KEY` to a private random secret of at least 32 characters. Before storing webhook secrets, set `WEBHOOK_ENCRYPTION_KEY` to a private 32-byte key encoded as exactly 64 hexadecimal characters. Keep both separate from partner keys and outside source control. The app loads this environment file; hosted environments should inject their own values.

`db:generate` generates the Prisma client. `db:migrate` applies the checked-in PostgreSQL migrations, including balance constraints, one active credential per scope, immutable transaction enforcement, and the job outbox. Neither command deploys an application. The worker runs every second unless `WORKER_ENABLED=false`.

## Credentials and onboarding

1. Staff creates a partner using the admin bearer credential and receives its management API key once.
2. The partner uses that key in `x-api-key` to create apps and manage app credentials. App creation returns the initial app key once.
3. Each app uses its own `x-api-key` for configuration, collections, payouts, and transaction reads.

Only key digests are stored. Issuance responses include `Cache-Control: no-store`. Rotation disables old keys atomically; revocation takes effect on the next request. Management keys cannot use app endpoints, and app keys cannot provision partners or manage other apps. Staff rotation of a management key leaves app keys unchanged.

## Admin API

The base URL is `http://localhost:3000/v1`. Every admin route requires `Authorization: Bearer <ADMIN_API_KEY>`.

- `POST /admin/partners` accepts `name` and `email`. It creates an active partner and returns `{ message: "Ok", data: { partner, apiKey } }`. The key is returned on issuance and is never stored in plaintext.
- `GET /admin/partners` accepts `limit` (1-100, default 20) and an optional opaque `cursor`. It returns `{ message: "Ok", data: { partners, cursor? } }`, including inactive partners, ordered by creation time and ID descending.
- `GET /admin/partners/:partnerId` returns `{ message: "Ok", data: { partner } }`.
- `PATCH /admin/partners/:partnerId` accepts at least one of `name`, `email`, or `active` and returns the updated partner.
- `POST /admin/partners/:partnerId/key/generate` rotates an active partner's management key and returns `{ message: "Ok", data: { apiKey } }`. Old keys are disabled in the same database transaction that creates the replacement. Concurrent rotation conflicts return HTTP 409 and can be retried.

Partners have UUID identifiers. Public partner fields are `id`, `name`, `email`, `active`, and `createdAt`. Read responses never contain key material or digests. All successful admin responses use HTTP 200, following the CC response convention. Key issuance responses include `Cache-Control: no-store`.

Unknown fields and invalid inputs return HTTP 400 with `{ message: "Validation error", validationErrors: { field: [message] } }`. Missing partners return 404. Rotating an inactive partner's key returns 403. Unexpected failures return a generic 500 response; request bodies, credentials, and database error details are not included.

`GET /health` is public and returns `{ status: "ok", service: "partners" }`. This is process health and does not assert database connectivity.

## Structure

- `apps/partners/src/handlers` contains one handler per operation, including validation, checks, business logic, and the response. Nest controllers only bind routes and request inputs to those functions.
- `packages/core/src/entities` contains data contracts and record factories; shared schemas and small utilities live alongside it. There is no separate use-case layer.
- `apps/partners/src/repositories` contains PostgreSQL reads and atomic persistence operations, including collateral changes and immutable transaction writes.
- `apps/partners/src/clients` contains `MtnClient`, `AirtelClient`, the disabled operator registry, and webhook transport.
- `apps/partners/src/jobs` contains durable payment and webhook processing.
- `apps/partners/src/middleware/apiExceptionFilter.ts` applies the standard error response format.

## Checks

```sh
AWS_PROFILE=cc-dev PREFIX=mwelwa npm run prettier
AWS_PROFILE=cc-dev PREFIX=mwelwa npm run prettier:check
AWS_PROFILE=cc-dev PREFIX=mwelwa npm run test:unit
AWS_PROFILE=cc-dev PREFIX=mwelwa make test
AWS_PROFILE=cc-dev PREFIX=mwelwa npm run typecheck
```

Unit checks use mocks and do not connect to PostgreSQL or payment operators. No application build is required to run these checks.

Husky runs type checks and Prettier checks before commits, and the full unit suite before pushes. Normal npm installs activate the hooks through `prepare`; run `npm run prepare` manually after installing with `--ignore-scripts`. Hook installation requires a Git checkout. Use `npm run prettier` to apply the shared `cc-be-partner` formatting configuration.

`make test` runs the partner app's integration suite against local PostgreSQL using `DATABASE_URL` from `apps/partners/.env`. Set `TEST_DATABASE_URL` to use another local database. It requires `psql` on your PATH and the generated Prisma client from local setup. Each suite applies the checked-in migrations to a temporary schema, starts the real Nest API on an available localhost port, and removes its schema after completion. The tests cover HTTP authentication and partner workflows alongside PostgreSQL payment transactions, reservations, and constraints. Background workers are disabled, and no payment operator or external webhook is contacted. Live operator interoperability requires separate validation.

## Partner management endpoints

Require the partner management key in `x-api-key`. Ownership is derived from that credential.

- `POST /apps` — create an app with `name`; returns `{ application, apiKey }`.
- `GET /apps` — list owned apps; returns `{ apps, cursor? }`.
- `GET /apps/:appId` — retrieve an owned app.
- `PATCH /apps/:appId` — update `name` and/or `active`.
- `POST /apps/:appId/key/generate` — replace the app key; returns `{ apiKey }`.
- `DELETE /apps/:appId/key` — revoke the app key.

Management keys can inspect, reactivate, and rotate credentials for inactive apps. An inactive partner must be reactivated by staff first.

## App endpoints

Require the app key in `x-api-key`. Reads and pagination are scoped to that app.

- `GET /partner/config` — retrieve configuration and the partner's `collateral` and `reservedCollateral` as decimal strings in ZMW minor units. Includes `webhookSecretConfigured`, never the secret or ciphertext.
- `PATCH /partner/config` — update `collectionWebhookUrl`, `payoutWebhookUrl`, and/or write-only `webhookSecret`. URLs must use HTTPS without credentials or fragments. Set a URL to `null` to disable it. Configuring a destination requires an existing or supplied secret of 32–256 characters.
- `POST /key/generate` — rotate the current app key; returns `{ apiKey }` and invalidates the requesting key.
- `POST /collections` — submit a collection; currently returns 503 without writing anything.
- `GET /collections` — list collections; returns `{ collections, cursor? }`.
- `GET /collections/:collectionId` — retrieve a collection.
- `POST /payouts` — submit a payout; currently returns 503 without writing anything.
- `GET /payouts` — list payouts; returns `{ payouts, cursor? }`.
- `GET /payouts/:payoutId` — retrieve a payout.
- `GET /transactions` — list immutable records; returns `{ transactions, cursor? }`.
- `GET /transactions/:transactionId` — retrieve an immutable record.

There are no transaction mutation or public log endpoints. All list routes accept `limit` (1–100, default 20) and an optional opaque `cursor`, ordered by creation time and identifier descending.

## Payments and collateral

Requests accept `amount`, `currency`, `reference`, `phoneNumber`, and `operator`. Amounts are positive safe integers in minor units: `1250` means ZMW 12.50. Currency is `ZMW`, phone numbers use `+260` followed by nine digits, and operators are `airtel` or `mtn`.

Submissions require an `Idempotency-Key` header of 8–128 letters, digits, underscores, or hyphens. Keys are scoped to the app and operation. Identical retries return the original payment; changed instructions return 409. Idempotency records are retained with the payment.

Once an operator is available, acceptance atomically creates the payment, immutable transaction snapshot, initial audit event, and submission job. Payout acceptance subtracts the amount from available collateral and reserves it. Insufficient collateral returns 409 without accepting a payout. Verified successful collections add to collateral. Successful payouts consume the reservation; failed payouts release it back to available collateral. Pending or uncertain payouts keep their reservation. Duplicate final results do not apply balances again.

Payment status is separate from the immutable transaction: `created`, `pending`, `successful`, `failed`, or `unknown`. Transactions have no mutable status or update endpoint. A database trigger rejects transaction updates and deletes. There is no general ledger or customer wallet system.

## Operator boundary and jobs

`PaymentProvider` defines collection submission, payout submission, status enquiry, and authenticated notification parsing. `PaymentProviders` deliberately throws 503 for both operators. Reserved routes `POST /webhooks/mtn` and `POST /webhooks/airtel` also return 503 until an adapter exists. Raw callback bytes are preserved for future signature verification.

Internal operator operations use one client per operator: `MtnClient` and `AirtelClient`. Authentication is available through `MtnClient.getAccessToken(type)` and `AirtelClient.getAccessToken()`. There is no HTTP endpoint for operator credentials or tokens. Constructing either client makes no network requests; a token is requested only when its authentication method is called with valid configuration. Adding authentication credentials does not enable collections, payouts, callbacks, or worker submissions.

MTN uses separate credentials, subscription keys, and cached tokens for `collection` and `payout`. Configure `MTN_ENVIRONMENT` as `sandbox` or `production`, plus the `MTN_COLLECTION_*` and/or `MTN_PAYOUT_*` values in `.env.example`. In sandbox, `USER_ID` is the API user and `CREDENTIAL` is its API key. In production, they are the newer User ID and Credential Token. Token requests use Basic authentication, the product subscription key, and `X-Target-Environment` (`sandbox` or `mtnzambia`). Production uses `https://momoapi.momo.africa`, following [MTN's October 2026 migration notice](https://momodevelopercommunity.mtn.com/product-updates/momo-api-enhancement-502).

Airtel's endpoint and credentials are deliberately blank placeholders: `AIRTEL_TOKEN_URL`, `AIRTEL_CLIENT_ID`, and `AIRTEL_CLIENT_SECRET`. The configurable client implements a JSON OAuth client-credentials profile: `POST` to the configured HTTPS token URL with `client_id`, `client_secret`, and `grant_type: "client_credentials"`. It expects `access_token`, `token_type: "Bearer"`, and `expires_in` in seconds. **This Airtel profile is not verified against Zambia's approved documentation.** Confirm its URL, encoding, fields, and any required country headers before connecting it; the [Zambia documentation portal](https://developers.airtel.co.zm/home) requires sign-in. No Airtel host or credentials are assumed.

Both clients use the shared token helper in `apps/partners/utils/operatorToken.ts` to cache validated bearer tokens in memory until shortly before expiry and share concurrent refresh requests. MTN caches remain isolated per product and client instance. `MtnClient.invalidateAccessToken(type)` and `AirtelClient.invalidateAccessToken()` clear the relevant cache for reacquisition; Airtel uses one client token across its operations. Requests have a ten-second timeout, reject redirects, and bound token responses to 64 KiB. Missing configuration and failed authentication return sanitized 503 errors without provider bodies or credential details. Configuration changes require restarting/recreating the client. No automatic credential provisioning or token retries are performed.

MTN sandbox provisioning is available as explicit internal operations on `MtnClient`:

- `createSandboxApiUser(type, apiUserId?)` creates a sandbox user and returns `{ apiUserId }` after MTN responds with 201. A UUIDv4 is generated when no identifier is supplied; callers can supply a stable UUIDv4 for tracking. The product's subscription key is used, and production mode is rejected.
- `createSandboxApiKey(type, apiUserId)` generates and returns the API key for that sandbox user. Creating another key can replace the user's existing credential, so this operation is explicit and never retried automatically.

`MTN_CALLBACK_HOST` is a blank configuration placeholder for the hostname, such as `api.example.com`, without a scheme, port, or path. The supplied API-user schema does not mark this property as required, so an unset/empty env value omits it from the JSON body. A configured hostname is validated before submission. Omitted-host behavior still needs confirmation against the sandbox; no provisioning requests have been executed.

After provisioning, save the returned user identifier in the relevant `MTN_*_USER_ID` setting and the generated API key in `MTN_*_CREDENTIAL`, then recreate/restart the authentication client before requesting a token. These methods do not write credentials into `.env`, expose HTTP routes, provision on startup, enable payments, or silently rotate existing keys. A duplicate-reference response is reported as a conflict for investigation; callers must retain and resolve their chosen identifier after uncertain outcomes instead of blindly creating more users.

The outbox worker claims jobs using leases and a unique lease token. It marks a payment attempted before calling an operator. Subsequent attempts enquire about status using a stable reference instead of blindly resubmitting. Acceptance and timeouts cannot produce success. Verified results apply status, collateral changes, audit events, and final webhook jobs in one Serializable database transaction.

Jobs use exponential backoff and stop after ten attempts. Inactive partners/apps pause unsubmitted payments without recording a local failure or releasing collateral. Already attempted payments continue status enquiries. Dead or uncertain submissions retain their payment record and any payout reservation for operator investigation. Internal job errors use fixed messages without credentials, payloads, or provider details. Operator-specific retry timing, completion verification, and access remain part of the future adapters.

## Partner webhooks

Final results enqueue `{ type: "collection.successful", payment: ... }` or the corresponding operation/status. Delivery uses HTTPS POST with:

- `X-Slide-Event-Id` — stable job identifier for receiver deduplication.
- `X-Slide-Timestamp` — Unix seconds for this delivery attempt.
- `X-Slide-Signature` — `sha256=` followed by the hexadecimal HMAC-SHA256 of `<timestamp>.<exact JSON body bytes>`, using the app's configured webhook secret.

Receivers should verify the raw-body signature, enforce a timestamp window, and deduplicate event identifiers. Delivery is at least once; acknowledge with 2xx. Redirects and other statuses fail. Attempts have a ten-second deadline and a 64 KiB request body limit. All DNS results must be public addresses; the validated address is pinned to the request.

Secrets use AES-256-GCM encryption at rest. The worker rechecks partner/app activity and the snapshotted destination and encrypted secret before sending. Configuration changes do not redirect queued events or sign them with another secret; affected jobs eventually require internal attention. Encryption-key rotation needs an explicit re-encryption process before replacing the configured key.
