# Partner documentation

This workspace owns the partner guides, API reference generation, and Docusaurus site.

- `content/`: the guide sources, written for partner developers.
- `scripts/`: guide preparation and OpenAPI export.
- `.generated/docs/`: prepared guides and generated endpoint pages.
- `.generated/static/openapi.json`: the partner OpenAPI download included in the site.
- `.generated/internal/index.html`: the local ReDoc reference, including administration and operator callbacks. It is excluded from the site's static directory.

Generated files are ignored by Git. Edit the source guides and the API's schema contracts instead.

## Preview the partner site

Run from the repository root:

```sh
npm run docs:dev
```

The site opens at <http://localhost:3001/v1/docs/>. Its guides explain account access, application setup, customer lookup, collections, payouts, balances, and webhook handling.

To generate the guide content and API reference without starting a server:

```sh
npm run docs:prepare
```

Generation imports the API metadata without starting the API, connecting to the database, or calling payment operators. Installed dependencies and a generated Prisma client are required.

## Configure published examples

Set these values in the documentation process environment:

- `DOCS_SITE_URL`: the deployed site origin, default `http://localhost:3000`.
- `DOCS_API_URL`: optional OpenAPI server override, including `/v1`. Defaults to the sandbox API at `https://slideapi-partners-staging.up.railway.app/v1`, independently of the documentation site's origin.
- `DOCS_ONBOARDING_CONTACT`: the partner onboarding contact, default `your Slide team`.

Guide examples use the sandbox API URL. Production API URLs are emailed directly to partners and are not published in the guides. The generator can replace `[API_BASE_URL]` in additional content and fills `[ONBOARDING_CONTACT]` when prepared. All public monetary examples use kwacha as JSON numbers with at most two decimal places, including amounts, balances, and fees. Keep `currency: "ZMW"` separate from the amount. Internally, 10.50 kwacha is stored as 1050 integer ngwee in the database; keep that storage detail out of the partner guides. The partner site excludes administrative and operator callback operations.

## Export OpenAPI and the internal reference

```sh
npm run docs:generate
```

The partner specification is written to `.generated/openapi/openapi.json`. Open `.generated/internal/index.html` directly in a browser for the internal ReDoc reference. Its pinned renderer loads from a CDN and requires internet access. `API_DOCS_SERVER_URL` overrides the exported specification's API URL.

API summaries and schemas remain with the API implementation under `apps/partners/src/documentation` and `apps/partners/zod-schemas.ts`. Add partner-facing instructions in `content/` when a contract changes. Keep deployment details, database operations, and operator credentials out of the partner guides.
