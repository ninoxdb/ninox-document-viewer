# Releasing

The licence is MIT (`LICENSE`). Releases go to npmjs.com as `@ninox/ninox-document-viewer` with public access.

## Releasing a version

Bump `version` in `package.json` and `CHANGELOG.md`, merge to `main`, then tag and push `vX.Y.Z` (the tag must
match the version). Tag the merge commit on `main`, not the pull request branch: pull requests are squash-merged,
so a tag on the branch commit is not in `main`'s history.

```sh
git fetch origin
git tag -a vX.Y.Z -m "NinoxDocumentViewer X.Y.Z" origin/main
git push origin vX.Y.Z
```

Check first that `origin/main` is the release commit (`git log -1 origin/main`). Do not move a tag after its
publish: the package's provenance names the tagged commit, and npm refuses to publish the same version twice.

The `publish` job in `.github/workflows/ci.yml` builds the library and runs
`npm publish --provenance --access public` through trusted publishing (OIDC). There is no npm token in the
repository or its secrets. Do not publish from a laptop (one exception: the first publish, below).

Trusted publishing needs a trusted publisher entry on npmjs.com for `@ninox/ninox-document-viewer`: repository `ninoxdb/ninox-document-viewer`, workflow `ci.yml`. Set it up after the GitHub repository rename, before the first tag.

## First publish (exception)

npm cannot configure a trusted publisher for a package that is not on the registry yet, so the first publish is by hand. To keep provenance for the first real release, publish a placeholder by hand and let CI publish `0.3.0`. Order:

1. Merge to `main` and make the repository public (provenance needs a public repository).
2. Publish a placeholder `0.0.1` from a laptop, logged in with `npm login --auth-type=web` and 2FA. No token, no `.npmrc` with credentials. The placeholder is a folder outside the repository with a `package.json` (`name`, `version` `0.0.1`, `license` `MIT`, `repository`, `publishConfig.access` `public`, `files` `["LICENSE", "README.md"]`), a `README.md` saying that it contains no code and the first release is `0.3.0`, and a copy of `LICENSE`. Run `npm publish --dry-run --access public` first, then `npm publish --access public`. It has no code and no provenance.
3. Add the trusted publisher on npmjs.com (see above).
4. Push the tag `v0.3.0` so that `ci.yml` publishes the real release with provenance. npm drops a trusted publisher that has had no CI publish for about 48 hours (reported in community issues, not confirmed in the npm documentation).
5. Optional: `npm deprecate @ninox/ninox-document-viewer@0.0.1 "Placeholder, use 0.3.0 or later"`.

The hand-published version cannot be published again, so every later version must be higher than `0.0.1`. Publishing the real `0.3.0` by hand instead works too, but then `0.3.0` has no provenance and the first CI publish needs `0.3.1`. Agree the approach with IT before step 2.

Consumers install with `npm install @ninox/ninox-document-viewer`. No `.npmrc` is needed.

## Contributions

Pull requests need a `Signed-off-by` line on every commit (DCO, see `CONTRIBUTING.md`). The `DCO` workflow checks it.
