# Testing

## Checks

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm run build:publisher
```

## Database

`tests/db/rls.sql` asserts workspace isolation, the protected publishing columns, token access and
the engine functions. It runs on a throwaway PostgreSQL (16 or later), with
`tests/db/amplify_stubs.sql` standing in for what the Amplify backend provides. Never run either
against a real backend.

```bash
createdb linkflow_test
```

```bash
for f in tests/db/amplify_stubs.sql migrations/*.sql tests/db/rls.sql; do psql -d linkflow_test -v ON_ERROR_STOP=1 -q -f "$f"; done
```

## Without provider apps

- `LINKFLOW_DEMO_MODE=1 npm run dev` shows the UI with read-only sample data and no backend.
- `LINKEDIN_MOCK_MODE=true` / `FACEBOOK_MOCK_MODE=true` on a development server add mock account
  connections, so scheduling and the queue can be exercised. Posts are marked `is_mock`.
- `npm run verify:workflow` checks the scheduling and publishing logic without network calls.

Real publishing has to be verified by hand against LinkedIn and Facebook.
