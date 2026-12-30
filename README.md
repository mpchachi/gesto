<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" width="96" alt="Gesto" />
</p>

<h1 align="center">Gesto</h1>
<p align="center"><b>Control your Mac by moving your hand.</b><br/>Pinch to dictate · 👍 to send · swipe to change desktop.</p>

<p align="center">
  <a href="https://github.com/mpchachi/gesto/releases/latest/download/Gesto_universal.dmg"><b>Download for macOS</b></a> ·
  <a href="https://mpchachi.github.io/gesto/">Website (Spanish)</a> ·
  <a href="#how-it-works">How it works</a>
</p>

<p align="center"><img src=".github/demo.gif" width="720" alt="Demo: pinch to dictate, thumbs up to send, swipe to switch" /></p>

Gesto is a menu bar app that watches your hand through the webcam and turns its movement into keyboard shortcuts and mouse clicks. Everything runs on your Mac. The app itself is in Spanish.

## Gestures

| Gesture | What it does | In v0.1.1 |
|---|---|---|
| 🤏 **Pinch** and hold | Dictate with your own app (Wispr Flow, Superwhisper, macOS Dictation) by holding Fn | ✅ |
| 👍 **Thumbs up** | Send (`Return`) | ✅ |
| 🖐️ **Swipe your hand** sideways | Change desktop | ✅ |
| 🤟 **Three fingers** | Open Mission Control; close your fist to go back | next release |
| ☝️ **Point**, then 👌 | Move the cursor, then click | next release |

In v0.1.1 the swipe needs an open hand, and swiping with two fingers changes tab. The next release drops both.

You can turn each gesture on or off, adjust its sensitivity, exclude apps and pause everything with `⌥⌘G`.

## Install

Needs macOS 12 or later, on Apple Silicon or Intel.

```sh
curl -fsSL https://raw.githubusercontent.com/mpchachi/gesto/main/install.sh | sh
```

Or with Homebrew:

```sh
brew tap mpchachi/gesto https://github.com/mpchachi/gesto
brew install --cask gesto
```

Or download the [`.dmg`](https://github.com/mpchachi/gesto/releases/latest/download/Gesto_universal.dmg) and drag Gesto to Applications. Gesto is not notarized by Apple yet, so macOS will warn you the first time you open it this way.

Gesto asks for two permissions: **Camera**, to see your hand, and **Accessibility**, to press keys for you.

## Privacy

- **The video never leaves your Mac.** Each frame is analysed in memory and thrown away.
- **Gesto doesn't record audio.** A pinch only holds Fn; your dictation app does the listening.
- **No accounts, no analytics, no server.** It contacts GitHub only for updates.
- **The camera stops** when you pause Gesto, lock the screen or put the Mac to sleep.

## How it works

```
Camera ─▶ MediaPipe Hands ─▶ 21 points per frame
       ─▶ Gesture engine (TypeScript) ─▶ gestures
       ─▶ Native helper (Swift) ─▶ keys, cursor, clicks
```

| Part | Where | What it does |
|---|---|---|
| Tracker | [`src/tracker`](src/tracker) | Runs MediaPipe on the webcam and slows down when there is no hand |
| Gesture engine | [`src/engine`](src/engine) | Decides which gesture you made, from the hand points alone |
| Brain | [`src/brain`](src/brain) | Maps each gesture to an action |
| Overlay | [`src/overlay`](src/overlay) | The small island at the top of the screen that shows what Gesto sees |
| Settings | [`src/app`](src/app) | Onboarding, practice and settings |
| App shell | [`src-tauri`](src-tauri) | Menu bar app, built with Tauri |
| Native helper | [`helper/main.swift`](helper/main.swift) | Presses keys and moves the cursor |

The hard part is telling a gesture from normal hand movement. The tests replay simulated recordings of both, with tracking noise added. Results on the current `main`:

| | |
|---|---|
| Gestures recognised, in 24 min of mixed use | 385 of 385 |
| Wrong triggers in those sessions | 12 of 397 (3%) |
| Accidental triggers in 24 min of ordinary movement | 20 |
| Time to react (95th percentile) | pinch 132 ms, thumbs up 104 ms |

These are simulated hands, so expect real use to differ. A separate test uses hand points taken from real photos.

## Development

```sh
npm install
npm run setup                  # downloads the MediaPipe model
bash scripts/build-helper.sh   # builds the Swift helper (macOS)
npm run tauri dev
```

`npm test` runs the gesture tests. `npm run dev` opens the interface in a browser with a simulated hand, so you can work on it without a Mac.

To publish a version, push a tag such as `v0.1.2`: GitHub Actions builds the app and creates the release.

## License

MIT. The MediaPipe Hands model is by Google, under Apache 2.0.
