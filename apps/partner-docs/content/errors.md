# Errors

Read the HTTP status and JSON response body together. An API error describes the request result; it does not necessarily establish the outcome of a payment whose response was lost.

:::important Payment retries
For a timeout, lost response, or uncertain server error, preserve the original idempotency key and instructions. Reconcile the original payment before sending a replacement. See [Idempotency](./idempotency.md).
:::

## Read the error body

Most errors contain a single `message` field:

```json title="Example error response"
{
    "message": "Not found"
}
```

Schema validation failures can also include `validationErrors`, mapping fields to arrays of messages. For example, updating an application to configure its first webhook URL without a signing secret returns:

```json title="Example validation response"
{
    "message": "Validation error",
    "validationErrors": {
        "webhookSecret": ["Webhook secret is required when a webhook URL is configured"]
    }
}
```

Malformed HTTP or JSON requests may return `Validation error` without field details. Do not assume every `400` includes `validationErrors`.

## Diagnose by HTTP status

### `400` — Validation error

Check required fields, UUID path parameters, JSON syntax, query parameters, and the `Idempotency-Key` header. Send only documented body and query fields; extra fields are rejected. Correct the request using the [API reference](./api-reference.md).

### `401` — Unauthorised

The API key is missing, malformed, unknown, or inactive, or the partner is inactive. Check that your backend loaded the expected key and sent `X-Api-Key`. Never include the key in support messages.

### `403` — Forbidden

Check the key scope and application state. Partner keys manage applications; application keys access payments and configuration. An inactive application cannot use application-key routes. See [Authentication](./authentication.md).

### `404` — Not found

Verify the resource ID and endpoint. Use the partner or application that owns the record; a valid ID belonging to another scope is not accessible through your current key.

### `409` — Conflict

Read the full message before deciding whether to retry:

- `Insufficient collateral`: available funds cannot cover the new payout. Read [Funding and balances](./funding-and-balances.md) and reconcile funding before retrying.
- `Collection fee exceeds the collection amount`: the application's configured collection fee is greater than this payment's amount. Confirm fee settings with [ONBOARDING_CONTACT].
- `Idempotency key is already used for different payment instructions`: the key already identifies another set of instructions. Recover the original request rather than changing keys to bypass the conflict.
- `Concurrent change; retry the request`: another change conflicted with this request. For a payment retry, retain the same key and instructions.

### `413` — Payload too large

Reduce the request body to the documented payload. Do not send unrelated data or attachments.

### `415` — Unsupported media type

Send the documented JSON payload with `Content-Type: application/json` and a supported encoding.

### `500` — Internal error

The API could not complete the response normally. For payment creation, treat acceptance as uncertain and recover with the original idempotency key and instructions. Contact [ONBOARDING_CONTACT] if the error persists.

### `503` — Service unavailable

A new payment for an unconfigured operator or payment type returns a message such as:

```json title="Example provider availability error"
{
    "message": "mtn provider is not configured"
}
```

Other unavailable services can return `Service unavailable`. Confirm service availability with [ONBOARDING_CONTACT]. A `503` does not establish a payment's outcome. If you already have a payment ID, check that payment's status. If the creation response was lost, retry with the original idempotency key and identical instructions. Unresolved payouts keep their funds reserved until the outcome is confirmed.

## Recover and request support

1. Record the endpoint, approximate request time, HTTP status, and complete error message.
2. For payments, retain the application ID, payment ID if known, reference, idempotency key, and original instructions in your records.
3. Check the current payment or retry its creation with the original key if the response was lost. Follow [Payment statuses](./payment-statuses.md) for unresolved outcomes.
4. Contact [ONBOARDING_CONTACT] with the payment ID, reference, request time, and error details. Exclude API keys, webhook secrets, and unnecessary customer information.
