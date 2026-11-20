# Making the repository public (MIT)

The repository is private and `package.json` says `"license": "UNLICENSED"`.
Do not change the licence or make the repository public until the open items below are closed and management has
approved the release. Restricted releases to npmjs.com are described at the end.

## Before going public

1. Written approval of the MIT licence and of the copyright holder line (management, legal).
2. Copy `docs/release/LICENSE-MIT.draft` to `LICENSE`, fill in `<YEAR>` and `<COPYRIGHT HOLDER>`, and set
   `"license": "MIT"` in `package.json`.
3. Replace `<SECURITY_CONTACT>` in `SECURITY.md` with the approved reporting channel.
4. Decide the contribution rules (CLA or DCO) and complete `CONTRIBUTING.md`.
5. Run a secret scan over the whole history and the working tree (for example `gitleaks detect`).
6. Re-check `THIRD_PARTY_NOTICES.md` against `npm ls --omit=dev --all`: the Apache-2.0 packages need their
   LICENSE and NOTICE files, MPL-2.0 packages (`dxf-viewer`, `mtx-decompressor`) their licence text, the OFL fonts
   their licence, and `jszip` is used under MIT.
7. Review the samples in `samples/` and `tests/fixtures/` for redistribution rights.
8. Set up branch protection, required reviews and CODEOWNERS (team handle to be named by the owner).

## Publishing

1. Remove `publishConfig` from `package.json` (or point it at `https://registry.npmjs.org` with `access: public`)
   and drop the scope if the public name differs.
2. Publish from CI only, with provenance (`npm publish --provenance --access public`) and a token from the CI
   secret store. Never put a token in the repository, a ticket or a chat.
3. Make the repository public in the GitHub settings.

## Restricted release (npmjs.com, scope @ninoxdb)

`package.json` has no `"private"` flag and `publishConfig` points at `https://registry.npmjs.org/` with
`access: restricted`, so a publish stays limited to the `ninoxdb` organisation's members and teams. Restricted
scoped packages need a paid npm plan. Changing `access` to `public` is the public release above.

Release: bump `version` in `package.json`, merge to `main`, then tag and push `vX.Y.Z` (the tag must match the
version). The `publish` job in `.github/workflows/ci.yml` builds and runs `npm publish` with the repository secret
`NPM_TOKEN` (an npm token with publish rights on `@ninoxdb`). Do not publish from a laptop. npm provenance is not
used here (it needs a public repository).

Consumers need read access to the package and an npm token with read rights. The `@ninoxdb` scope resolves to
npmjs.com by default, so the `.npmrc` needs only the auth line (no token in the file):

```
//registry.npmjs.org/:_authToken=${NODE_AUTH_TOKEN}
```

Locally `NODE_AUTH_TOKEN` is kept in the system keychain or password manager. In CI it is a repository secret.

## Staying private

Nothing more to do. Do not change `"license"` or make the repository public without the approval listed above.
