<p align="center">
  <img src="assets/app-icon.svg" width="100" height="100" alt="Whiteboard app icon: green layers on white" />
</p>

<h1 align="center">Whiteboard</h1>

<p align="center">A local whiteboard for your Mac, with live iPad and iPhone sync.</p>

<p align="center">
  <a href="https://github.com/sirsjg/whiteboard/actions/workflows/ci.yml"><img src="https://github.com/sirsjg/whiteboard/actions/workflows/ci.yml/badge.svg" alt="Build status" /></a>
  <a href="https://github.com/sirsjg/homebrew-whiteboard"><img src="https://img.shields.io/badge/Homebrew-install-53685a?logo=homebrew&amp;logoColor=white" alt="Install with Homebrew" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/sirsjg/whiteboard?color=53685a" alt="MIT license" /></a>
  <img src="https://img.shields.io/badge/macOS-13.5%2B-111827?logo=apple&logoColor=white" alt="macOS 13.5 or later" />
  <img src="https://img.shields.io/badge/Apple_Silicon_%2B_Intel-supported-53685a" alt="Apple Silicon and Intel builds" />
  <a href="https://v2.tauri.app/"><img src="https://img.shields.io/badge/Tauri-2-24c8db?logo=tauri&logoColor=white" alt="Built with Tauri 2" /></a>
  <img src="https://img.shields.io/badge/TypeScript-3178c6?logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/React-20232a?logo=react&logoColor=61dafb" alt="React" />
  <img src="https://img.shields.io/badge/AI-optional_%26_local-53685a" alt="Optional local AI" />
</p>

<p align="center">
  <a href="https://github.com/sirsjg/homebrew-whiteboard">Homebrew tap</a> ·
  <a href="#get-started">Get started</a> ·
  <a href="docs/guide.md">User guide</a> ·
  <a href="https://github.com/sirsjg/whiteboard/issues">Report a bug</a>
</p>

Whiteboard is a simple place to draw, paste images, make notes, and organise projects into sections. Open it as a Mac app and connect an iPad when you want to use your Pencil. Changes appear on both screens as you work.

Your boards save on your Mac. There is no account to create, subscription to manage, or cloud service to set up.

[![A dark zigzag scribble and a yellow highlighter wave drawn on Whiteboard appear live on the iPhone inset at the bottom right](docs/screenshots/sync.gif)](docs/screenshots/sync.png)

<p align="center"><sub>Live drawing on the same board, synced over the local network. <a href="docs/screenshots/sync.png">View still image</a>.</sub></p>

## What you can do

- **Draw and highlight** with a mouse, touch, or Apple Pencil, using six ink colours.
- **Move things around** with click selection, a selection box, or a lasso. Copy, resize, and duplicate objects.
- **Bring in images and files** by dropping them onto the board, choosing a file, or pasting from the clipboard.
- **Keep projects organised** with movable sections and separate, named whiteboards.
- **Use another screen** by scanning the connection QR code on an iPad or iPhone on the same Wi-Fi.
- **Turn handwriting into text** with local recognition. Keep it manual or enable Auto text; Undo restores the original ink.
- **Take your work with you** as a PNG or an editable backup containing its images and attachments.

## Get started

Install the signed and Apple-notarized Mac app through the personal [Homebrew tap](https://github.com/sirsjg/homebrew-whiteboard):

```sh
brew install --cask sirsjg/whiteboard/whiteboard
```

Quit Whiteboard before updating, then run:

```sh
brew update
brew upgrade --cask sirsjg/whiteboard/whiteboard
```

Homebrew chooses the Apple Silicon or Intel build and installs `Whiteboard.app` in Applications. Updating the app preserves your boards. If you have an old manual copy, quit it and move that app bundle to the Trash before switching; keep your Application Support data.

Release builds are Developer ID signed and Apple-notarized. Homebrew checks the archive checksum before installation. The original v0.1.0 installer downloads were withdrawn; use the current Homebrew release. See [release setup](docs/releases.md).

### Add your iPad or iPhone

Click **Connect a device** in the Mac app and scan the QR code. Both devices need to be on the same network, and the Mac must stay awake. In settings, enable **Pencil mode** to draw with Pencil and pan with a finger.

Closing the Mac window keeps device sync running. **⌘Q** quits the app and stops its server.

### A note about privacy

The app stores boards under `~/Library/Application Support/local.steve.whiteboard/data`. Recognition runs on the Mac using Apple Vision, with an optional fallback to an already installed local Ollama vision model. It does not download a model automatically or use Ollama cloud models.

Whiteboard is intended for a trusted local network: anyone who can reach its address can view and edit its boards. It has no sign-in or access-control system. The app does not expose itself to the internet; do not port-forward its server.

## Build from source

You will need Node.js 22, Rust/Cargo, and Xcode or Command Line Tools on macOS.

```sh
git clone https://github.com/sirsjg/whiteboard.git
cd whiteboard
npm ci
npm run desktop:build
```

The app is written to `src-tauri/target/release/bundle/macos/Whiteboard.app`. Node.js and the recognition helper are bundled with it; end users do not need the development tools.

For browser development, run `npm run dev` and open `http://localhost:4310`. For the desktop wrapper, run `npm run desktop:dev`. See the [full guide](docs/guide.md) for controls, backups, and troubleshooting.

## Releases and versioning

Whiteboard uses [Semantic Versioning](https://semver.org/) and is currently **0.1.1**. The app is in early development, so interfaces and behaviour may change before 1.0.

`npm run version:bump -- patch` updates the npm, Tauri, and Rust manifests together. CI checks that they agree and that release tags match. Push a tag such as `v0.1.1` to build both Mac architectures and publish notarized app archives, checksums, and Homebrew metadata after the checks pass. The tap proposes a version update for your review; merge it to make that version available through Homebrew. See [the release guide](docs/releases.md).

## Contributing

Bug reports, suggestions, and small improvements are welcome. Start with an [issue](https://github.com/sirsjg/whiteboard/issues) if you would like to discuss a change. Reproduction steps and screenshots help a lot; please remove private information from sample boards first.

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup and checks. If you find a security issue, follow [SECURITY.md](SECURITY.md) rather than posting private board content publicly.

## License

[MIT](LICENSE), like [Flux](https://github.com/sirsjg/flux). Free to use, modify, and share, including for commercial use. The same license applies to the desktop app and source code; [EULA.md](EULA.md) explains the end-user terms in plain language. Your board content remains yours.
