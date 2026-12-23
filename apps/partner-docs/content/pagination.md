# Pagination

List endpoints return a page of records and an optional `data.cursor` for the next page. Retrieve every page when reconciling your records.

:::note Choose the key scope
Use your partner key for `GET /apps`. Use the relevant application key for `GET /collections`, `GET /payouts`, and `GET /transactions`. See [Authentication](./authentication.md).
:::

## 1. Request the first page

List endpoints accept:

- `limit`: an integer from 1 to 100, defaulting to 20.
- `cursor`: the opaque continuation value from a previous response, omitted on the first request.

Load the `.env` file from [Getting started](./getting-started.md) and request a page of collections:

```bash title="Read the first page"
set -a
. ./.env
set +a

curl --get "$SLIDE_BASE_URL/collections" \
  --header "X-Api-Key: $SLIDE_APPLICATION_API_KEY" \
  --data-urlencode "limit=20"
```

Records are returned newest first by creation time. Read the array for your endpoint:

- Applications: `data.apps`.
- Collections: `data.collections`.
- Payouts: `data.payouts`.
- Transactions: `data.transactions`.

## 2. Continue with the returned cursor

If the response has `data.cursor`, copy its exact value into your backend's next request. Treat it as opaque; do not decode, modify, or construct it yourself.

For a manual cURL request, add the returned cursor to `.env`:

```bash title=".env"
SLIDE_CURSOR="CURSOR_FROM_PREVIOUS_RESPONSE"
```

Reload the file, then request the next page from the same endpoint with the same key:

```bash title="Read the next page"
set -a
. ./.env
set +a

curl --get "$SLIDE_BASE_URL/collections" \
  --header "X-Api-Key: $SLIDE_APPLICATION_API_KEY" \
  --data-urlencode "limit=20" \
  --data-urlencode "cursor=$SLIDE_CURSOR"
```

Use the newly returned cursor for each following request. Do not reuse a cursor across different endpoints or applications. Invalid cursors return `400`.

## 3. Stop when the cursor is omitted

An omitted `data.cursor` marks the end of that page sequence. Do not infer whether more pages exist from the array length alone.

Start a fresh traversal to reconcile newly created records. For collections and payouts, read current [payment statuses](./payment-statuses.md); a transaction list alone does not confirm settlement. Complete endpoint schemas are in the [API reference](./api-reference.md).
