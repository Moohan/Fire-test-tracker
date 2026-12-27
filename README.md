# Fire Equipment Testing Tracker

A prototype web app for recording recurring station equipment checks on a phone or tablet. It tracks visual and functional checks, equipment groups and individual assets, and equipment taken off the run. The app stores offline entries locally for sync when the connection returns.

This is a development project, not an approved record or a replacement for service procedures. Use only synthetic data for local testing.

## Run locally

Use Node.js 24 (the version used in CI) and npm. From the repository root:

```sh
npm ci
export DATABASE_URL="file:./readme-local.db"
export NEXTAUTH_URL="http://localhost:3000"
export NEXTAUTH_SECRET="$(openssl rand -hex 32)"
export ADMIN_PASSWORD="$(openssl rand -hex 16)"
export ALLOW_PRODUCTION_SEED=false
npx prisma migrate dev
npx prisma db seed
npm run dev -- --webpack
```

Open <http://localhost:3000> and sign in as `admin` with the local `ADMIN_PASSWORD` you set. The example uses a separate SQLite file. Keep the development server and seeded demo accounts local. The Webpack flag is needed by the checked-in PWA configuration.

## Checks and project notes

- `npm run lint`
- `npx tsc --noEmit`
- `npm test -- --run`
- `npm run build -- --webpack`

The [project specification](Project_spec.md) and [development plan](DEVELOPMENT_PLAN.md) describe intended behaviour; planned items may not be implemented yet.

Equipment CSV import, including named recurring tests, is documented in [docs/equipment-import.md](docs/equipment-import.md). Use the [synthetic example template](docs/examples/equipment-import-template.csv) for local trials.

[MIT licence](LICENSE).
