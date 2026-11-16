# Making the repository public (MIT)

The repository is private and `package.json` says `"license": "UNLICENSED"` and `"private": true`.
Do not change either until the open items below are closed and management has approved the release.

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

1. Remove `"private": true` from `package.json`.
2. Publish from CI only, with provenance (`npm publish --provenance --access public`) and a token from the CI
   secret store. Never put a token in the repository, a ticket or a chat.
3. Make the repository public in the GitHub settings.

## Staying private

Nothing to do. Keep `"private": true`. Consumers install from the private registry.
