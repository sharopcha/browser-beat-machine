# PushHelper

Native macOS helper that streams **per-finger trackpad position + pressure**
(via the private `MultitouchSupport.framework`, wrapped by
[OpenMultitouchSupport](https://github.com/Kyome22/OpenMultitouchSupport)) to the
web emulator over `ws://127.0.0.1:9333`.

This is what enables **poly aftertouch / velocity** from the MacBook trackpad —
data that browsers never expose (Safari's `webkitForce` is single-value,
click-only).

## Requirements

- A Force Touch trackpad (any MacBook 2015+)
- Currently pinned to OMS `3.0.3` + `.macOS(.v14)` (works with Xcode 15 /
  PackageDescription 5.10). On macOS 15+ with Xcode 16+, you can bump to
  `.macOS(.v15)` + OMS `from: "4.0.0"`. Both versions expose the same
  `touchDataStream` AsyncStream API; in 3.x `OMSManager.shared` is a property,
  in 4.x it's `shared()`.
  See [[Conversations/2026-06-11-pushhelper-swift-build-fix]] in the vault.

## Run

Normally you don't run this manually — `pnpm dev` in the project root
auto-builds and launches it (see `vite.config.ts`). To run standalone:

```sh
cd helper
swift run -c release
```

First build takes a minute (fetches + compiles the dependency).

To skip the helper during dev: `PUSH_NO_HELPER=1 pnpm dev`.

## Troubleshooting

- **No touch data**: grant your terminal (or the app that spawned the helper)
  **Input Monitoring** / **Accessibility** permission in
  System Settings → Privacy & Security, then restart it.
- **Port in use**: another PushHelper instance is running — `pkill PushHelper`.
- App Sandbox must stay disabled (default for `swift run` executables).
  This also means the helper can never ship via the App Store.

## Protocol

JSON text frames, one per multitouch report (~90–125 Hz while touching):

```json
{"t":1781165594.8,"touches":[{"id":0,"x":0.42,"y":0.61,"p":1.32,"d":0.8,"s":"touching"}]}
```

- `x`, `y` — normalised 0..1, origin bottom-left
- `p` — raw pressure (scale varies by trackpad model; client normalises adaptively)
- `d` — capacitance density (contact area; useful as a light-touch signal)
- `s` — touch state (`starting` / `making` / `touching`)

An empty `touches` array is sent once when all fingers lift.
