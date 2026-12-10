# Releasing

The licence is MIT (`LICENSE`). Releases go to npmjs.com as `@ninox/nx-document-viewer` with public access.

## Releasing a version

Bump `version` in `package.json` and `CHANGELOG.md`, merge to `main`, then tag and push `vX.Y.Z` (the tag must
match the version). The `publish` job in `.github/workflows/ci.yml` builds the library and runs
`npm publish --provenance --access public` through trusted publishing (OIDC). There is no npm token in the
repository or its secrets. Do not publish from a laptop.

Consumers install with `npm install @ninox/nx-document-viewer`. No `.npmrc` is needed.

## Contributions

Pull requests need a `Signed-off-by` line on every commit (DCO, see `CONTRIBUTING.md`). The `DCO` workflow checks it.
