# Releasing and making the repository public

The licence is MIT (`LICENSE`). Releases go to npmjs.com as `@ninox/nx-document-viewer` with public access.

## Open before the repository is made public

1. `SECURITY.md`: replace `<SECURITY_CONTACT>` with the approved reporting channel for external reports, or enable
   GitHub private vulnerability reporting and name it there.
2. Run a secret scan over the whole history and the working tree (`gitleaks detect`), including the pull request
   refs: `git fetch origin '+refs/pull/*/head:refs/remotes/origin/pr/*'`. Read the pull request texts and comments
   as well; they become public with the repository and are not part of Git.
3. Decide the CODEOWNERS team and add `.github/CODEOWNERS`.
4. Set up the trusted publisher for `@ninox/nx-document-viewer` on npmjs.com (package settings, repository
   `ninoxdb/nx-document-viewer`, workflow `ci.yml`). Without it the `publish` job fails.
5. Re-check `THIRD_PARTY_NOTICES.md` after the last dependency change (`npm ls --omit=dev --all`).

## Making the repository public (admin)

1. Run the secret scan and `npm run check` once more on `main`.
2. Make the repository public in the GitHub settings.
3. Turn on branch protection or a ruleset for `main` (required reviews, required checks `check`, `compat`, `e2e`,
   `DCO`), secret scanning with push protection, Dependabot alerts and security updates, and private vulnerability
   reporting.
4. Settings, Pages: source "GitHub Actions". Run the `Project page` workflow once, then add
   `push: { branches: [main] }` to its `on:` block so the site updates on every merge.
5. Set the repository description, topics and homepage (the Pages URL).

## Releasing a version

Bump `version` in `package.json` and `CHANGELOG.md`, merge to `main`, then tag and push `vX.Y.Z` (the tag must
match the version). The `publish` job in `.github/workflows/ci.yml` builds the library and runs
`npm publish --provenance --access public` through trusted publishing (OIDC). There is no npm token in the
repository or its secrets. Do not publish from a laptop.

Consumers install with `npm install @ninox/nx-document-viewer`. No `.npmrc` is needed.

## Contributions

Pull requests need a `Signed-off-by` line on every commit (DCO, see `CONTRIBUTING.md`). The `DCO` workflow checks it.
