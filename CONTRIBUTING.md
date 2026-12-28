# Contributing

Thanks for helping improve ManufacturingOS.

## Ground rules

- Open an issue first for anything larger than a bug fix or a docs tweak.
- One concern per pull request.
- Security issues go through private reporting, never a public issue. See [SECURITY.md](SECURITY.md).
- By contributing you agree your work is released under the [MIT License](LICENSE).

## Development setup

Node.js 18 or newer. There are no dependencies to install beyond linking
the local workspaces.

```bash
git clone https://github.com/euron-sde-team/manufacturing-os.git
cd manufacturing-os
npm install --workspaces --ignore-scripts
npm start            # http://localhost:4000
npm test             # 40 tests
```

## Layering

- `apps/api/src/domain.js` — pure rules only (state machines, MRP, OEE,
  ledger). No I/O.
- `apps/api/src/services.js` — workflows and transactions. Enforce org and
  site scoping here, not in the router.
- `apps/api/src/server.js` — thin HTTP router: guards, permissions, JSON.
- `apps/web/public/` — vanilla JS SPA served by the API.

## Rules to preserve

- Never edit stock quantities directly; post a `stockMovements` ledger entry.
- Work orders pin the released BOM/routing revision at creation. Never
  change a released BOM — create a new revision.
- A work order cannot be released without satisfied prerequisites unless an
  audited `override` is given.
- The Super Admin stays platform-only: no production records.

## Tests

Every bug fix and new feature gets a test that fails without the change.
Tests are split per module in `apps/api/test/` (`node:test`, no framework).
`npm test` must pass before a PR is opened. If you add or finish a feature,
move its row to `done` in `docs/coverage.md` with the test that proves it.

## Pull requests

- Keep diffs small and focused; do not reformat unrelated code.
- Update `docs/coverage.md` and the README when behaviour changes.
- CI runs the suite on Node 18, 20 and 22.
