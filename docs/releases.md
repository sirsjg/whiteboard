# Releases

## Version policy

The version is kept in `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, and the Whiteboard entry in `src-tauri/Cargo.lock`. `npm run version:check` validates agreement and SemVer. In a tag build it also checks that `v<version>` matches the tag.

Use patch releases for fixes, minor releases for compatible features, and major releases for breaking changes. Before 1.0, minor releases may include breaking changes; describe them in the changelog. Explicit prereleases such as `0.2.0-beta.1` are supported and published as GitHub prereleases. The stable Homebrew tap ignores prereleases.

The original v0.1.0 DMG and ZIP installer downloads have been withdrawn because they were ad-hoc signed and not notarized. The release tag and source history remain. The Homebrew tap installs signed and notarized releases from v0.1.1 onward.

## Prepare a release

1. Configure the Apple credentials below. Both architectures must pass notarization before anything is published.
2. Start from an up-to-date `main` and a clean working tree.
3. Run `npm run version:bump -- patch` (or `minor`, `major`, or an explicit higher SemVer).
4. Update `CHANGELOG.md`, check the documentation, and run the tests.
5. Commit the version changes and push `main`.
6. Create and push the matching tag:

```sh
git tag -a v0.1.1 -m 'Whiteboard 0.1.1'
git push origin v0.1.1
```

Replace the example tag with the version in the manifests. Never move a published version tag; make a new release instead.

## What CI does

The [Build workflow](../.github/workflows/ci.yml) runs on pushes to main, pull requests, version tags, and manual dispatch:

- Linux validates versions, runs the tests, and builds the web UI.
- Native `macos-15` and `macos-15-intel` runners build the Apple Silicon and Intel apps. CI sets a macOS 13.5 deployment target for Rust and Swift.
- Version tags sign the app, Node runtime, and Apple Vision helper with Developer ID and the hardened runtime. The actual bundled binaries are smoke-tested with temporary board storage, including executing Apple Vision and exercising WebSocket persistence.
- Version tags submit the app to Apple, staple its notarization ticket, and require Gatekeeper acceptance. Packaging checks the expected Developer Team ID, timestamp, hardened runtime and stapled ticket again before recording a notarized build receipt.
- Each architecture produces a versioned app ZIP, SHA-256 checksum, and build receipt as a workflow artifact. Branch/PR artifacts are development builds marked as not notarized.
- A tag publishes a GitHub Release only after all checks and both native builds succeed. The final job verifies both receipts and ZIP checksums, then generates `whiteboard-homebrew.json`. The public release contains the two ZIPs, two checksum files, and that manifest. ZIPs are the transport Homebrew downloads; there is no separate DMG installer.

Missing credentials, rejected notarization, a wrong signer, or mismatched checksums stop publication. Actions are pinned to commit hashes; Dependabot proposes updates. `GITHUB_TOKEN` has write access only in the release job. Signing secrets are scoped to the `macos-release` environment, which permits only version tags.

## Homebrew publication

The dedicated tap is [sirsjg/homebrew-whiteboard](https://github.com/sirsjg/homebrew-whiteboard). Its updater checks stable releases daily and on manual dispatch. It ignores legacy releases without `whiteboard-homebrew.json`, drafts, and prereleases.

After a stable release passes the app pipeline:

1. Run the tap's **Homebrew cask** workflow manually, or wait for its daily check.
2. The updater validates the expected Developer Team ID, exact versioned GitHub URLs, and both architecture checksums. It creates or updates a pull request containing `Casks/whiteboard.rb`.
3. Review and merge the tap PR as `sirsjg`. Only your account can update `main`; the workflow cannot merge its own changes.
4. Users can install or upgrade:

```sh
brew install --cask sirsjg/whiteboard/whiteboard
brew update
brew upgrade --cask sirsjg/whiteboard/whiteboard
```

The tap uses its own repository-scoped workflow token to propose updates. It needs no cross-repository token or Apple credentials. Cask updates become installable after the owner merges the version update.

Quit Whiteboard before upgrading. Homebrew installs the app in Applications and tracks its version; saved boards stay in Application Support. The cask has no data-deleting `zap` step. Homebrew does not bypass Gatekeeper. The app checks the tap's cask version every few hours and shows "Update available" in the footer; on the Mac running a Homebrew-installed copy, clicking it runs `brew update` and `brew upgrade --cask sirsjg/whiteboard/whiteboard`, which quits the app, then reopens the new version. The output is appended to `update.log` in the data folder.

## Apple credentials

In this app repository's **Settings → Environments → macos-release**, configure:

| Secret                       | Value                                                                                          |
| ---------------------------- | ---------------------------------------------------------------------------------------------- |
| `APPLE_CERTIFICATE`          | Base64-encoded PKCS#12 export of the Developer ID Application certificate **and private key**. |
| `APPLE_CERTIFICATE_PASSWORD` | Password protecting that PKCS#12 export.                                                       |
| `APPLE_API_PRIVATE_KEY`      | Contents of the App Store Connect `.p8` API key.                                               |
| `APPLE_API_KEY`              | The API key's Key ID.                                                                          |
| `APPLE_API_ISSUER`           | The matching API Issuer ID from App Store Connect.                                             |

The default signing identity is `Developer ID Application: Stephen Grehan (Y35XDMQK6U)`. `APPLE_SIGNING_IDENTITY` can override it locally, but public Homebrew releases must use this project's expected Developer Team ID. GitHub encrypts the secrets; none belongs in source control. Export only this Developer ID identity from Keychain Access, rather than all identities in the keychain.

The runner imports credentials into a temporary keychain, validates notarization authentication, and deletes the keychain even after failures. Node alone receives the JIT entitlement; the app and Vision helper have no added entitlements. See [Tauri's signing guide](https://v2.tauri.app/distribute/sign/macos/) for Apple credential setup.

Active rulesets allow only `sirsjg` to update `main` in both repositories, and to create, change, or delete version tags in the app repository. Public contributors can open PRs but cannot merge them. These GitHub settings must be reapplied if the repositories are recreated.

## Local packaging

On a Mac matching the desired architecture, first store notarization credentials in a `notarytool` Keychain profile named `whiteboard` (or set `NOTARY_PROFILE`):

```sh
npm ci
npm run desktop:build -- --bundles app
npm run desktop:sign
npm run desktop:test
npm run desktop:notarize
WHITEBOARD_REQUIRE_NOTARIZATION=true npm run desktop:package
```

The versioned ZIP, checksum, and signing receipt are written to `release-assets/`, which is excluded from git. To assemble Homebrew metadata, collect both architectures' outputs there and run `node scripts/generate-homebrew-manifest.mjs`.

The default local build remains ad-hoc signed for development. `npm run desktop:package` without `WHITEBOARD_REQUIRE_NOTARIZATION=true` creates a development archive marked as not notarized; the Homebrew manifest generator rejects it.

The local Tauri configuration leaves `minimumSystemVersion` unset to work with the development Mac's Xcode beta linker. The separate CI configuration uses the stable runner toolchain and macOS 13.5. Each build includes a native Node runtime and Swift recognition helper. Third-party license notices, `LICENSE`, and `EULA.md` are embedded in the app.
