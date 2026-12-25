# FindIt

FindIt is exclusively for **UIT University**. Location data is controlled by `server/config/locations.js`; the repository intentionally uses clearly marked placeholder building/area names until UIT publishes a verified location list. Replace those placeholders in that single configuration file—do not enter arbitrary universities or locations.

For production, use MongoDB Atlas (the local Docker replica set is for development/testing). Set `JWT_SECRET` to at least 32 characters. Registration validates this configuration before saving a user.

A React + Express + MongoDB lost and found application for an ADBMS demonstration. Claim approval and physical handover are separate steps.

Visitors can search and filter public reports by type, category, campus, building, report date and status, sort by date, and see live statistics. Registered users can upload a small PNG/JPEG/WebP item photo, manage reports and claims, read notifications and change their password. Identifying details are kept private for admin review.

## Requirements

Node.js 20+, npm, and a MongoDB Atlas or local replica set. Transactions and Change Streams do not work on a standalone `mongod`. Docker Compose starts a local single-node replica set for demonstration; use Atlas for remote deployment.

## Local setup

1. Run `npm install` here and in `client`.
2. Copy `.env.example` to `.env`. Set `MONGODB_URI`, a random `JWT_SECRET` of at least 32 characters, and a demo-only `SEED_PASSWORD` of at least 8 characters. Set `TEST_MONGODB_URI` to a separate disposable replica-set database for integration tests. Never commit `.env`.
3. Run `npm run db:setup` to create indexes and `activeItemsView`.
4. Run `npm run seed` to load categories, demo accounts, 600 reports, and varied claims. On first seed only, the admin uses `SEED_ADMIN_EMAIL` (default `admin@findit.test`) and your `SEED_PASSWORD`. If an admin already exists, seeding retains that account and does not recreate the demo login.
5. Run `npm run dev`, then `npm run client:dev` in another terminal. Open `http://localhost:5173`.

For Docker: set `JWT_SECRET` and `SEED_PASSWORD` in `.env`, run `docker compose up --build`, then `docker compose exec api npm run db:setup`, `docker compose exec api npm run seed`, and `docker compose exec api npm test`. The built client is served at `http://localhost:4000`. The Compose database is for local development.

## Checks

- `npm test` runs Jest/Supertest foundation and database automation tests. Database suites skip without `TEST_MONGODB_URI`; use a disposable replica set to exercise them.
- `npm run client:build` checks and builds React.
- `npm run db:explain` prints natural-scan and indexed plans with execution statistics. Record real results in `docs/performance-analysis.md`.
- `GET /api/health` reports whether MongoDB is connected.

## Workflow

Browse → register → report a found item → another user submits a claim → admin approves → item is `handover_pending` → report owner or admin confirms physical handover → item is `recovered`. The claim remains `approved`. Notifications are asynchronous; transactions protect essential state.

## Structure

- `client/`: React pages, responsive design and API integration.
- `server/models/`: Mongoose schemas, validation, indexes and hooks.
- `server/services/`: authentication and domain operations.
- `server/routes/`: HTTP endpoints; `server/triggers/`: Change Streams.
- `database/`: view setup, realistic seed data and explain comparison.
- `server/tests/`: Jest/Supertest and database automation tests.
- `postman/`: importable requests.
- `docs/`: database design, concept checklist, performance and evaluation report.

The six domain collections are users, items, categories, claims, notifications and activityLogs. `streamCheckpoints` stores Change Stream resume tokens; `categoryStatistics` stores materialized aggregation output.

## API and deployment

See `docs/api.md` and import `postman/FindIt.postman_collection.json`. Public registration always creates a `user`. Admin access is provisioned only through trusted seed or database administration.

Use a replica-set-capable Atlas cluster with privileges for indexes, views, Change Streams and `$merge`. Set `MONGODB_URI`, `JWT_SECRET` and `CLIENT_ORIGIN` as server environment variables. Deploy one designated Change Stream worker to avoid duplicate watchers; event keys make handlers idempotent. Build with `npm run client:build` and serve `client/dist` through Express or a static host. Restrict Atlas network access and use TLS (`mongodb+srv`).

To rotate the existing admin ID and password, set `CURRENT_ADMIN_EMAIL`, `NEW_ADMIN_EMAIL`, and `NEW_ADMIN_PASSWORD` in a private shell and run `npm run admin:rotate` in the API container. The script checks for an existing admin and email collision, then uses the password-hashing Mongoose hook. Rotate `JWT_SECRET` and restart the API as well if existing login tokens must be invalidated.
