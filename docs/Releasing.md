# Releasing

## Mac updates (Sparkle)

The Mac app updates itself with Sparkle 2. It reads `https://github.com/mokun-app/mokun/releases/latest/download/appcast.xml`; GitHub redirects that to the newest published release, so publishing a draft release is the rollout. Updates are signed with EdDSA only: the app carries the public key (`SUPublicEDKey` in `packages/swift-gui/Mokun/Info.plist`), the release carries a signature of the DMG in the appcast.

- `scripts/release/make-appcast.mjs` writes `appcast.xml` for one release: `--dmg <path> --version <x.y.z> --build <n> --min-system 26.0 --download-url <url> --out <appcast.xml>` (optional `--release-notes-url`, default the GitHub release page of `v<version>`). It signs the DMG with the private key in the environment variable `SPARKLE_ED_PRIVATE_KEY` (base64 of the 32-byte seed, the text Sparkle's `generate_keys` exports). Upload `appcast.xml` as an asset of the release, next to the DMG.
- `--build` is the build number (`scripts/release/build-number.mjs`), which must equal the app's `CFBundleVersion`; Sparkle compares it, not the version.
- The app is not sandboxed, so Sparkle's installer XPC services are not needed. The DMG's app must be signed with one identity including `Sparkle.framework` (Xcode signs it on copy); do not re-sign the framework with another team.

### The private key

The private key lives in the owner's login keychain (generic password, service `Mokun Sparkle EdDSA`, account `mokun-app`). It is never committed. To put it into the GitHub secret, the owner runs once:

```bash
security find-generic-password -s "Mokun Sparkle EdDSA" -w | gh secret set SPARKLE_ED_PRIVATE_KEY --env release -R mokun-app/mokun
```

Also store the same value in the owner's password manager: losing it means no installed copy can be updated any more (a new key would need every user to install a build by hand).
