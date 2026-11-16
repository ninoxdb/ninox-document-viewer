# Contributing

External contributions are not accepted yet. The rules for pull requests, and a CLA or DCO, will be added before
the repository is opened.

## Development

- Node 24 (`.nvmrc`), install with `npm ci`.
- `npm run dev` starts the demo app, `npm test` runs the unit and component tests, `npm run test:e2e` the browser
  tests, `npm run check` everything CI runs.
- Tests use synthetic data only. Never add real customer files, names or e-mail addresses to samples or fixtures.
- Keep host-specific behaviour out of the package: a host need becomes a prop or an adapter method with a default.
