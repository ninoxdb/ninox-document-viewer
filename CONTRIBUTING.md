# Contributing

Pull requests are welcome. By contributing you agree that your contribution is licensed under the
[MIT licence](LICENSE) of this project.

## Sign your commits (DCO)

Every commit in a pull request needs a `Signed-off-by` line. It states that you wrote the change or have the
right to submit it under the project licence, as defined in the
[Developer Certificate of Origin 1.1](https://developercertificate.org/). Add it with:

```sh
git commit -s -m "Describe the change"
```

To sign commits you already made: `git rebase --signoff origin/main`, then force-push your branch. The `DCO`
check on the pull request fails when a commit has no sign-off.

## Pull requests

- One change per pull request, with tests. `npm run check` must pass; the function coverage gate is 100%.
- Describe the problem and the change in the pull request text. Link the issue if there is one.
- Report security problems as described in [SECURITY.md](SECURITY.md), not in a public issue.

## Development

- Node 24 (`.nvmrc`), install with `npm ci`.
- `npm run dev` starts the demo app, `npm test` runs the unit and component tests, `npm run test:e2e` the browser
  tests, `npm run check` everything CI runs.
- Tests use synthetic data only. Never add real customer files, names or e-mail addresses to samples or fixtures.
- Keep host-specific behaviour out of the package: a host need becomes a prop or an adapter method with a default.
