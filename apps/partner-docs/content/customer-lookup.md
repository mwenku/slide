# Customer lookup

Use `GET /users/{phoneNumber}` to retrieve the customer details available from MTN or Airtel. Authenticate with an **application API key**. A lookup does not move money or confirm a payment's outcome.

Complete [Getting started](./getting-started.md#3-read-your-application-configuration) and load its `.env` file before running these examples:

```bash title="Terminal"
set -a
. ./.env
set +a
```

## 1. Format the phone number

Provide `260` followed by nine digits, with an optional leading `+`. Do not include spaces or punctuation.

- MTN numbers begin with `26076` or `26096`.
- Airtel numbers begin with `26057`, `26077`, or `26097`.

Slide selects the operator from the prefix. Unsupported prefixes are rejected. The response returns the normalized phone number without a leading `+`.

## 2. Look up the customer

For an MTN number:

```bash title="Look up an MTN customer"
curl "$SLIDE_BASE_URL/users/260961234567" \
  --header "X-Api-Key: $SLIDE_APPLICATION_API_KEY"
```

```json title="Example MTN response with fictional customer details"
{
    "message": "Ok",
    "data": {
        "operator": "mtn",
        "phoneNumber": "260961234567",
        "user": {
            "given_name": "Maya",
            "family_name": "Phiri"
        }
    }
}
```

For an Airtel number, the request can include the leading `+`:

```bash title="Look up an Airtel customer"
curl "$SLIDE_BASE_URL/users/+260571234567" \
  --header "X-Api-Key: $SLIDE_APPLICATION_API_KEY"
```

```json title="Example Airtel response with fictional customer details"
{
    "message": "Ok",
    "data": {
        "operator": "airtel",
        "phoneNumber": "260571234567",
        "user": {
            "given_name": "Noah",
            "family_name": "Banda",
            "is_barred": false,
            "is_pin_set": true
        }
    }
}
```

## 3. Handle the available details

Every successful response contains `data.operator`, `data.phoneNumber`, and `data.user`. All attributes inside `user` are optional; a successful response may contain an empty `user` object.

The common fields are `given_name`, `family_name`, `birthdate`, `locale`, `gender`, and `status`. Airtel may additionally return `grade`, `is_barred`, and `is_pin_set`. The operator determines which fields and string values are available. Handle missing fields explicitly instead of assuming that a name or status will be returned.

## Handle lookup failures

- `400`: the phone number is malformed or its prefix is unsupported. Correct it before retrying.
- `401` or `403`: check your application key and its active state. See [Authentication](./authentication.md#resolve-access-failures).
- `404`: the operator reported that the customer was not found.
- `503`: the lookup is unavailable. Retry later; contact [ONBOARDING_CONTACT] if the problem persists.

See [Errors](./errors.md) for error response formats and the [API reference](./api-reference.md) for the full lookup schema. Track collections and payouts through their payment endpoints and [payment statuses](./payment-statuses.md).
