# API reference

Use this reference to look up request fields, authentication requirements, response schemas, and examples for each endpoint. For an end-to-end integration, start with [Getting started](./getting-started.md).

## Base URL

```text
[API_BASE_URL]
```

Endpoint paths are relative to this base URL. For example, `/collections` addresses `[API_BASE_URL]/collections`.

## Explore endpoints

Select a resource in the API reference sidebar. Each endpoint has its own page with:

- The HTTP method and path.
- Required authentication and request headers.
- Path and query parameters, including their constraints.
- Request-body fields and request examples.
- Response status codes, schemas, and example payloads.

The reference is generated from Slide's public OpenAPI document. [Download the OpenAPI JSON](pathname:///v1/docs/openapi.json) to import the contract into your API tools.

## Authentication

Send your credential in the `X-Api-Key` header. Use a partner key for application management and an application key for payments, balances, webhook configuration, and account-holder lookup. See [Authentication](./authentication.md) for setup and key handling.

The health endpoint does not require a key. Provider callback endpoints describe notifications sent by payment operators; partner applications receive events at their own configured webhook URLs. See [Receive webhooks](./webhooks.md).

## Payment availability

:::important Processing availability

New collections, payouts, and provider callbacks currently return `503` while payment-provider adapters remain unavailable. Contact [ONBOARDING_CONTACT] to confirm activation before submitting payments. Request examples illustrate the API contract; they are not evidence that processing is enabled.

:::

## Response conventions

Successful business endpoints return HTTP `200` with a `message` and a `data` object. Health returns its own status object. An HTTP `200` payment response does not establish settlement; check the payment's status or receive a verified webhook.

Error responses contain `message` and may include `validationErrors`. See [Errors and troubleshooting](./errors.md), [Payment statuses](./payment-statuses.md), and [Idempotency and retries](./idempotency.md) for handling guidance.
