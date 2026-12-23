# Slide

NestJS partner API with PostgreSQL and Prisma. Use Node.js 22.19+ and run commands from the repository root.

```sh
npm install --ignore-scripts
npm run prepare
```

Create `apps/partners/.env` from `apps/partners/.env.example` if needed, and fill in the configuration.

With the Railway CLI authenticated and linked to the sandbox environment, start the database tunnel and leave it running:

```sh
make db-tunnel
```

Set `DATABASE_URL` in `.env` to use `127.0.0.1:5433`, keeping the database credentials and name. In another terminal:

```sh
npm run db:generate
npm run db:migrate
npm run partners
```

The API runs at <http://localhost:3000/v1>. Set `PARTNER_SERVICE_LIVE_URL` to the deployed HTTPS origin for operator callbacks during local development.

Partner guides and documentation tooling live in [apps/partner-docs](apps/partner-docs/README.md). Use `npm run docs:dev` for docs at <http://localhost:3001/v1/docs/> and `npm run test:unit` for unit tests.
