# API reference

Use this reference to look up request fields, authentication requirements, response schemas, and examples for each endpoint. For an end-to-end integration, start with [Getting started](./getting-started.md).

## Base URL

### Sandbox

```text
https://slideapi-partners-staging.up.railway.app/v1
```

Endpoint paths are relative to this base URL. For example, `/collections` addresses `https://slideapi-partners-staging.up.railway.app/v1/collections`.

### Production

Slide sends your production API base URL by email. For live integration, replace the value of `SLIDE_BASE_URL` in the examples with the production URL from that email and use credentials for the production environment.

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

The health endpoint does not require a key. Payment notifications are delivered to your application's webhook URL. Follow [Receive webhooks](./webhooks.md) to configure your receiver.

## Find the endpoint you need

- **Applications:** create an application, change its settings, or manage its API keys.
- **Application configuration:** read your available balance, fees, and webhook settings, or update a webhook destination.
- **Payments:** create and retrieve collections and payouts, or list transaction records.
- **Users:** look up a supported MTN or Airtel customer before requesting a payment.
- **Health:** check whether the API is responding.

## Payment availability

:::important Processing availability

Confirm which operators and payment types are available for your integration with [ONBOARDING_CONTACT]. Use the API base URL supplied for your environment. An unavailable payment service returns `503`; follow [Errors](./errors.md) when deciding whether to retry.

:::

## Response conventions

Successful business endpoints return HTTP `200` with a `message` and a `data` object. Health returns its own status object. An HTTP `200` payment response does not establish settlement; check the payment's status or receive a verified webhook.

All money values are kwacha as JSON numbers with at most two decimal places in payment requests, responses, transaction records, webhooks, and `/partner/config`, including amounts, balances, and fees. Both `10` and `10.50` are valid amounts; `"amount": 10.50` means K10.50. Values such as `10.501` are invalid API input. Do not send monetary strings such as `"10.50"` or formatted currency values such as `"ZMW 10.50"`. Send separate fields: `"amount": 10.50` and `"currency": "ZMW"`. Each application has its own balance and fee settings. See [Funding and balances](./funding-and-balances.md).

Error responses contain `message` and may include `validationErrors`. See [Errors and troubleshooting](./errors.md), [Payment statuses](./payment-statuses.md), and [Idempotency and retries](./idempotency.md) for handling guidance.
