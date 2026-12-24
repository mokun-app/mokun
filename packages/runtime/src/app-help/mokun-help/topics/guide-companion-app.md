# Companion app

Settings → **Companion app** starts a second runtime that the iPhone app connects to.

- The card shows the status, the Mac's LAN / network addresses, a one-time pairing QR code, the paired devices with **Revoke**, and recent connections
- Default port **8790** (editable while stopped); HTTPS with a pinned certificate and a per-device token on every request
- **Allow connections from other devices** widens the listener from `127.0.0.1` to all interfaces — required to pair a phone (changing it restarts the companion)
- **Allow code chats from your phone** lets the phone open and write in your repos' code chats (on by default). While it is off, the phone does not list, read, search or export them, and the phone apps remove the copies they had stored
- Quitting the Mac app stops the companion; the toggle brings it back on the next launch

The phone lists your designs (drawer → **Designs**) to look at and comment on: pick a page or variant, pinch to zoom, swipe through a deck's slides, and send a comment about the whole page to Mokun. Changing or sharing a design stays on the computer.

Full walkthrough and threat model: Companion app setup. iOS project: `packages/ios-gui/`.
