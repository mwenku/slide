# Slide

Slide's backend is an npm monorepo built with TypeScript, NestJS, PostgreSQL, and Prisma. The first application is `apps/partners`, which handles partner and application management, collections, payouts, transaction records, and background payment work. Shared entities, contracts, and utilities live in `packages/core`. Zod validation schemas are centralized in `apps/partners/zod-schemas.ts`.

This README helps a new maintainer run the service, find the relevant code, and understand its conventions. Partner guides and the API reference use Docusaurus. Maintainers can also generate a complete local ReDoc reference from OpenAPI.

## Local setup

Use Node.js 22.19 or newer, npm, and access to a PostgreSQL database. Integration tests also require `psql` and `make` on your PATH. Run the commands below from the repository root.

Install dependencies and activate the Git hooks:

```sh
AWS_PROFILE=cc-dev PREFIX=mwelwa npm install --ignore-scripts
AWS_PROFILE=cc-dev PREFIX=mwelwa npm run prepare
```

If `apps/partners/.env` does not exist, create it from the example:

```sh
AWS_PROFILE=cc-dev PREFIX=mwelwa cp apps/partners/.env.example apps/partners/.env
```

Set `DATABASE_URL` to an existing local PostgreSQL database, or use the Railway sandbox tunnel described below, and configure the application values. Then generate the Prisma client, apply the committed migrations, and start the service:

```sh
AWS_PROFILE=cc-dev PREFIX=mwelwa npm run db:generate
AWS_PROFILE=cc-dev PREFIX=mwelwa npm run db:migrate
AWS_PROFILE=cc-dev PREFIX=mwelwa npm run partners
```

The development script loads `apps/partners/.env` before starting the application. Exported environment values take precedence. The service listens on port 3000 unless `PORT` is set.

### Railway sandbox tunnel

With the Railway CLI installed, authenticated, and linked to your sandbox environment, open a tunnel to `Postgres-PR2U`:

```sh
AWS_PROFILE=cc-dev PREFIX=mwelwa make db-tunnel
```

This runs `railway connect Postgres-PR2U --tunnel-only --port 5433`. Keep the terminal open while using the sandbox database; Ctrl+C closes the tunnel.

In `apps/partners/.env`, set `DATABASE_URL` using the tunnel connection details, with host `127.0.0.1` and port `5433`. Keep the database's credentials, database name, and connection parameters. Start the API in a separate terminal.

## API documentation

Open the Docusaurus documentation at <http://localhost:3000/v1/docs>, or `https://<api-host>/v1/docs` on a hosted instance. The existing API serves its static files from `apps/docs/build`; no additional production server is needed. The site separates partner guides from the API reference. Administration endpoints remain available only in the generated local ReDoc HTML.

Preview Docusaurus without a production build:

```sh
AWS_PROFILE=cc-dev PREFIX=mwelwa npm run docs:dev
```

The development site uses <http://localhost:3001/v1/docs/>. Guides cover onboarding, authentication, applications, collections, payouts, balances, webhooks, statuses, idempotency, pagination, and errors. Each public API operation has its own reference page with authentication, parameters, request examples, and response schemas, grouped by resource in the sidebar.

Edit the quickstart in `docs/readme/getting-started.md`, detailed guides in `docs/guides`, and the API overview in `docs/reference/overview.md`. Page metadata is defined in `apps/docs/scripts/guidePages.ts`. The OpenAPI plugin generates endpoint pages from the existing public API contract; do not edit `.generated` files. To regenerate content without starting the development server:

```sh
AWS_PROFILE=cc-dev PREFIX=mwelwa npm run docs:prepare
```

Preparation copies and formats the source guides, validates the public OpenAPI document, and generates the endpoint pages and resource sidebar. It never copies the private ReDoc HTML. The site requires Node.js 22.19 or newer.

For deployment, configure the build command as `npm run docs:build` (the root `npm run build` delegates to it), then keep the API's existing start command. The production build creates `apps/docs/build`, which must remain in the deployed application. Restart the API after deploying. Until this output exists, `/v1/docs` returns HTTP 503 while `/v1/openapi.json` remains available.

Configure these public environment values when preparing, previewing, or building the site; they are included in the generated pages:

- `DOCS_SITE_URL`: public API origin, default `http://localhost:3000`.
- `DOCS_API_URL`: API base URL, defaulting to the site origin followed by `/v1`.
- `DOCS_ONBOARDING_CONTACT`: public onboarding contact, default “your Slide team”.
- `DOCS_AMOUNT_UNIT`: confirmed payment denomination, default “units agreed during onboarding”.

The running API serves its OpenAPI 3.1 document at <http://localhost:3000/v1/openapi.json> without authentication. On a hosted instance, use `https://<api-host>/v1/openapi.json`. This public document excludes administration endpoints and the administrative bearer scheme. The document uses `/v1` as its server URL, so API requests target the same host and port serving the document. Restart the service after deploying this change.

Generate an OpenAPI 3.1 file and a ReDoc page from the repository root:

```sh
AWS_PROFILE=cc-dev PREFIX=mwelwa npm run docs:generate
```

The output is `apps/partners/docs/generated/openapi.json` and `apps/partners/docs/generated/index.html`. The JSON file excludes administration endpoints and can be imported into API tooling or provided to API consumers. The local ReDoc HTML includes the complete reference with administration endpoints. Generated files are ignored by Git; regenerate them after contract changes.

Open `apps/partners/docs/generated/index.html` directly in your browser. On macOS:

```sh
AWS_PROFILE=cc-dev PREFIX=mwelwa open apps/partners/docs/generated/index.html
```

ReDoc loads its pinned 2.5.3 renderer from a CDN, so viewing the page requires internet access. No local documentation server is needed. The API server URL defaults to `http://localhost:3000/v1`; override it when generating docs:

```sh
AWS_PROFILE=cc-dev PREFIX=mwelwa API_DOCS_SERVER_URL=https://api.example.com/v1 npm run docs:generate
```

Documentation commands require installed npm dependencies and the generated Prisma client from local setup (`npm run db:generate`). They do not start NestJS, instantiate providers, run the worker, connect to PostgreSQL, load `.env`, or require operator credentials.

Routes, methods, success status codes, cache headers, and authentication scopes come from NestJS metadata. Request and response schemas come from [endpointSchemas.ts](apps/partners/src/middleware/endpointSchemas.ts) and the existing Zod contracts. Summaries and behavioral notes live in [openapi.ts](apps/partners/src/documentation/openapi.ts); add documentation there when adding a route. Unit tests check route coverage and key documentation contracts. Custom Zod refinements cannot all be expressed in JSON Schema; runtime validation remains authoritative.

The local ReDoc reference includes administrative, partner, application, user, health, and incoming provider-notification endpoints. It describes the current provider limitation: new collections, payouts, and incoming notifications return 503 until adapters are configured.

## Configuration

Use [apps/partners/.env.example](apps/partners/.env.example) as the configuration template. Local `.env` files are ignored by Git; keep real credentials outside source control. Hosted environments should inject their configuration through the runtime's secret management.

### Application settings

- `DATABASE_URL`: PostgreSQL connection used by Prisma and migrations.
- `ADMIN_API_KEY`: private administrative credential, at least 32 characters long.
- `WEBHOOK_ENCRYPTION_KEY`: 32-byte encryption key encoded as exactly 64 hexadecimal characters, used for stored webhook secrets. Replacing this key requires a plan to re-encrypt existing secrets.
- `WORKER_ENABLED`: set to `false` to stop the background worker in the application process. The worker runs by default.
- `PORT`: listening port, defaulting to 3000.
- `TEST_DATABASE_URL`: optional local database override for integration tests; otherwise they use `DATABASE_URL`.

### Operator credentials and access tokens

MTN's user ID, API key, and product subscription keys are long-lived configuration. Keep them until they are rotated. The client uses them to obtain temporary access tokens when needed.

The MTN credential configuration is:

- `MTN_API_USER_ID`: the MTN API user identifier used by both products.
- `MTN_API_USER_API_KEY`: that user's API key, used by both products to acquire access tokens.
- `MTN_API_COLLECTIONS_SUBSCRIPTION_KEY`: the Collection product's subscription key, used for its authentication, payment requests, and sandbox provisioning.
- `MTN_API_DISBURSEMENTS_SUBSCRIPTION_KEY`: the Disbursement product's subscription key, used for payout authentication, payment requests, and sandbox provisioning.

The remaining MTN settings are:

- `MTN_ENVIRONMENT`: explicitly selects `sandbox` or `production`.
- `MTN_CALLBACK_HOST`: optional hostname used during sandbox user provisioning.

Both product clients use the same configured user ID and API key, with their respective product subscription key. Slide uses the name `payout` for MTN's Disbursement product. Production uses the country Partner Portal's User ID and Credential Token in the corresponding shared user and API-key settings.

Access tokens belong to the running client, so there is no access-token environment variable. [MtnClient](apps/partners/src/clients/mtnClient.ts) keeps a separate token cache for collections and payouts. The shared [OperatorToken](apps/partners/utils/operatorToken.ts) helper reuses a valid token, shares concurrent refresh requests, and reacquires a token shortly before its `expires_in` lifetime ends. Refresh happens on demand.

Clients snapshot their configuration when constructed. After changing credentials, recreate the client or restart the service with the updated environment. Clearing a token cache retains the client's original credential configuration.

Airtel's `AIRTEL_TOKEN_URL`, `AIRTEL_CLIENT_ID`, and `AIRTEL_CLIENT_SECRET` remain configuration placeholders while its approved integration details are confirmed. Operator credentials can stay blank while working on unrelated parts of the service.

## Finding your way around

- [apps/partners/src/main.ts](apps/partners/src/main.ts) starts NestJS and configures the application process.
- [apps/partners/src/app.module.ts](apps/partners/src/app.module.ts) wires controllers, guards, repositories, clients, middleware, and the worker.
- [apps/partners/src/handlers](apps/partners/src/handlers) contains the workflows, grouped by feature. Controllers bind framework inputs to handler functions.
- [apps/partners/src/auth.ts](apps/partners/src/auth.ts) contains the administrative, partner, and application guards.
- [apps/partners/src/middleware](apps/partners/src/middleware) contains shared schema validation and exception handling.
- [apps/partners/src/repositories](apps/partners/src/repositories) contains database queries and atomic persistence operations.
- [apps/partners/src/clients](apps/partners/src/clients) contains MTN, Airtel, provider selection, and webhook transport code.
- [apps/partners/src/jobs/paymentWorker.ts](apps/partners/src/jobs/paymentWorker.ts) processes payment and webhook outbox jobs.
- [apps/partners/prisma](apps/partners/prisma) contains the database schema and committed migrations.
- [apps/partners/utils](apps/partners/utils) contains application-specific helpers, including token handling.
- [apps/partners/zod-schemas.ts](apps/partners/zod-schemas.ts) contains the application's Zod validation schemas.
- [packages/core/src](packages/core/src) contains shared entities, contracts, and small utilities.
- Tests live alongside each workspace under `test/unit`; application integration tests are in [apps/partners/test/integration](apps/partners/test/integration).

Start with `main.ts` and `app.module.ts`, then follow one handler through its repository and unit tests. For payment processing, continue into `paymentWorker.ts` and the provider contract in `packages/core/src/provider.ts`.

## Working in this codebase

Follow the direct handler style used in `cc-be-partner`. A handler receives inputs, validates them with Zod, performs checks and business logic, and returns the result. Keep controllers thin and workflows in the handlers. Repositories own database queries and operations that must commit atomically. Shared entities belong in `packages/core`; add validation schemas to `apps/partners/zod-schemas.ts`.

Use imports, fully spelled-out variable names, basic TypeScript types, and early returns for negative cases. Follow the existing four-space indentation, single quotes, and no-semicolon formatting. Prettier also organizes imports.

Handler tests should cover positive and negative cases, use `givenSomething` helpers, and make exact assertions. Keep fixtures and test bodies small. Follow the existing local mock patterns.

## Database and background work

PostgreSQL is the source of truth. Read both [schema.prisma](apps/partners/prisma/schema.prisma) and the SQL migrations when changing persistence. The migrations include constraints, partial indexes, and an immutability trigger that the Prisma schema alone does not express.

`db:generate` regenerates the Prisma client. `db:migrate` applies committed migrations using Prisma's migration deployment command. Keep schema changes and their SQL migrations together, including any database-level guarantees they require.

Payment persistence keeps immutable transaction snapshots separate from processing state. Collateral changes, audit records, and outbox writes use atomic database transactions. Preserve these guarantees when changing repositories or worker behavior.

The worker starts inside the application process and polls for jobs every second. It uses leases to claim work, retries with backoff, and stops after ten attempts. Uncertain payment outcomes require status enquiry or investigation; they must not be treated as confirmed success. Set `WORKER_ENABLED=false` when you need to inspect the application without processing background jobs.

## Checks and tests

Run the full unit suite and local code checks from the root:

```sh
AWS_PROFILE=cc-dev PREFIX=mwelwa npm run test:unit
AWS_PROFILE=cc-dev PREFIX=mwelwa npm run typecheck
AWS_PROFILE=cc-dev PREFIX=mwelwa npm run prettier:check
```

Unit tests use mocks and make no PostgreSQL or payment-operator connections. Jest discovers unit tests in both workspaces and maps `@slide/core` directly to its source. Type checking runs without emitting application files.

To apply formatting:

```sh
AWS_PROFILE=cc-dev PREFIX=mwelwa npm run prettier
```

Husky runs type checking and formatting checks before commits, and the full unit suite before pushes. `prepare` installs the hooks in a Git checkout; run it manually after installing dependencies with `--ignore-scripts`.

### Local integration tests

```sh
AWS_PROFILE=cc-dev PREFIX=mwelwa make test
AWS_PROFILE=cc-dev PREFIX=mwelwa make test NPM_CMD=test:int:partners
AWS_PROFILE=cc-dev PREFIX=mwelwa make test NPM_CMD=test:int:payments
AWS_PROFILE=cc-dev PREFIX=mwelwa make test NPM_CMD=test:int:users
AWS_PROFILE=cc-dev PREFIX=mwelwa make test NPM_CMD=test:int:webhooks
AWS_PROFILE=cc-dev PREFIX=mwelwa make test NPM_CMD=test:int:all
```

`make test` defaults to the smoke suite. The partner, payment, user, and webhook suites can run independently; the payment suite includes submission and webhook handlers. `test:int:all` runs every local HTTP/PostgreSQL integration suite. Suite selection lives in [jest.integration.config.mjs](jest.integration.config.mjs).

These tests require a generated Prisma client, an existing local PostgreSQL database, `psql`, and permission to create and drop schemas. They prefer `TEST_DATABASE_URL` over `DATABASE_URL` and enforce a localhost database connection. Each test application creates a temporary schema, applies the migrations, and removes the schema during cleanup. The helper generates its own administrative and encryption secrets and disables the worker. These suites do not contact payment operators.

Handler cases exercise HTTP routing, authentication, Zod validation, repositories, and PostgreSQL. Operator selection, notification parsing, and user lookup use controlled fixtures that are restored between tests. Payment cases verify collateral, immutable transactions, audit records, and queued jobs alongside the HTTP responses.

### Live MTN sandbox tests

```sh
AWS_PROFILE=cc-dev PREFIX=mwelwa make test NPM_CMD=test:int:mtn:collections
AWS_PROFILE=cc-dev PREFIX=mwelwa make test NPM_CMD=test:int:mtn:payouts
AWS_PROFILE=cc-dev PREFIX=mwelwa make test NPM_CMD=test:int:mtn
```

These suites contact MTN's sandbox and run independently of PostgreSQL. They require `MTN_ENVIRONMENT=sandbox` and the selected product's subscription key: `MTN_API_COLLECTIONS_SUBSCRIPTION_KEY` for collections, or `MTN_API_DISBURSEMENTS_SUBSCRIPTION_KEY` for payouts. The combined suite requires both keys. Their helper provisions fresh sandbox users and API keys, keeps those credentials and access tokens in memory, and leaves `.env` unchanged. It does not delete the users it creates. Stored user IDs and API keys can remain blank for these tests.

For collection and payout, coverage includes explicit and generated user provisioning, first key creation and authentication, duplicate users, keys for nonexistent users, token caching and invalidation, payment submission and duplicate references, final and pending statuses, unknown references, incorrect credentials, and local input validation. The combined MTN suite also exercises token cache isolation and authentication failures with both products configured. API keys are created once per fresh test user; configured user credentials are never used or rotated.

Live MTN suites are separate from `test:int:all`. Read [givenMtnSandbox.ts](apps/partners/test/integration/mtn/givenMtnSandbox.ts) and [mtnSandboxContract.ts](apps/partners/test/integration/mtn/mtnSandboxContract.ts) before changing their setup or scenarios.

## Current implementation status

The application includes partner and application management, scoped credentials, payment persistence, transaction records, collateral handling, and durable background jobs. Logs are internal. The service has no general ledger or customer wallet subsystem.

Operator integration is still being completed. `MtnClient` contains authentication, sandbox provisioning, payment submission, and status enquiry methods. Airtel currently has a configurable authentication client whose operator contract still needs confirmation.

[PaymentProviders](apps/partners/src/clients/paymentProviders.ts) deliberately rejects operator selection until adapters are implemented and configured. Supplying credentials alone does not enable payment processing. The low-level MTN sandbox tests exercise the client separately from that application boundary.
