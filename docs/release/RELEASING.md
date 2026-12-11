# Releasing

The licence is MIT (`LICENSE`). Releases go to npmjs.com as `@ninox/ninox-document-viewer` with public access.

## Releasing a version

Bump `version` in `package.json` and `CHANGELOG.md`, merge to `main`, then tag and push `vX.Y.Z` (the tag must
match the version). The `publish` job in `.github/workflows/ci.yml` builds the library and runs
`npm publish --provenance --access public` through trusted publishing (OIDC). There is no npm token in the
repository or its secrets. Do not publish from a laptop (one exception: the first publish, below).

Trusted publishing needs a trusted publisher entry on npmjs.com for `@ninox/ninox-document-viewer`: repository `ninoxdb/ninox-document-viewer`, workflow `ci.yml`. Set it up after the GitHub repository rename, before the first tag.

## First publish (exception)

npm cannot configure a trusted publisher for a package that is not on the registry yet, so the first version is published by hand. Order:

1. Merge to `main` and make the repository public (provenance needs a public repository).
2. Publish once from a laptop, logged in with `npm login --auth-type=web` and 2FA. No token, no `.npmrc` with credentials. This version has no provenance.
3. Add the trusted publisher on npmjs.com (see above).
4. Push the next tag so that `ci.yml` publishes with provenance. npm drops a trusted publisher that has had no CI publish for about 48 hours (reported in community issues, not confirmed in the npm documentation).

The hand-published version cannot be published again, so the next version must be higher. Agree the approach with IT (it@ninox.com) before step 2.

Consumers install with `npm install @ninox/ninox-document-viewer`. No `.npmrc` is needed.

## Contributions

Pull requests need a `Signed-off-by` line on every commit (DCO, see `CONTRIBUTING.md`). The `DCO` workflow checks it.
