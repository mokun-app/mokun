## Update

The Mac and Windows apps update themselves. On Linux, install the new package over the old one:

```bash
sudo apt install ./Mokun_{{version}}_amd64.deb
```

```bash
sudo dnf install ./Mokun-{{version}}-1.x86_64.rpm
```

## Download

| Platform       | File                                                              | Needs                                       |
| -------------- | ----------------------------------------------------------------- | ------------------------------------------- |
| macOS          | `Mokun-{{version}}.dmg`                                           | Apple silicon, macOS 26                     |
| Windows x64    | `Mokun-Setup-{{version}}-x64.exe`                                 | Windows 10 or 11                            |
| Windows on ARM | `Mokun-Setup-{{version}}-arm64.exe`                               | Windows 11                                  |
| Linux x64      | `Mokun_{{version}}_amd64.deb` · `Mokun-{{version}}-1.x86_64.rpm`  | Ubuntu 24.04, Debian 12, Fedora 40 or newer |
| Linux ARM      | `Mokun_{{version}}_arm64.deb` · `Mokun-{{version}}-1.aarch64.rpm` | same                                        |

The `.tar.zst` and `manifest` files are the parts the Windows updater fetches; you don't need them.

The Windows installer is not code-signed with a Windows certificate yet, so SmartScreen may warn on first run ("More info" → "Run anyway").

`SHA256SUMS` lists every checksum, and each file carries a build provenance attestation:

```bash
gh attestation verify Mokun-{{version}}.dmg --repo mokun-app/mokun
```
