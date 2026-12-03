# Changelog

Whiteboard follows Semantic Versioning. Version 0.x is early development.

## 0.1.5 — 2026-12-03

- Bold, italic and underline for text and sticky notes. While editing, ⌘B, ⌘I and ⌘U (or Ctrl) format the selected words or what you type next; with text boxes selected, they toggle the style for the whole box. Formatting syncs to other devices and appears in PNG exports.
- README demo now draws a pen scribble and a highlighter wave, with the iPhone keeping both strokes.

## 0.1.4 — 2026-12-02

- Fixed "Update available" not restarting Whiteboard: Homebrew won't quit an app it runs inside, so the updater now closes the app and its server itself, waits for both to exit, and reopens the new version.

## 0.1.3 — 2026-12-02

- Delete a whiteboard from the Whiteboards panel: hover a board, choose the trash icon, and confirm. Devices viewing it move to another board. The last remaining whiteboard can't be deleted.
- Devices stop retrying a whiteboard that no longer exists and clear its local cache.

## 0.1.2 — 2026-12-01

- Fixed text drawing above its box in the Mac app, which made the selection outline sit below the words.
- Shows the app version in the footer, with an "Update available" link that upgrades the Homebrew install in place and reopens Whiteboard.

## 0.1.1 — 2026-11-30

- Added a personal Homebrew tap for installation and version updates, with owner-reviewed cask changes.
- Replaced DMG packaging with notarized app ZIPs and verified metadata for Homebrew.
- Withdrew the original ad-hoc-signed v0.1.0 installer downloads.
- Updated the live-sync animation with a sharper zigzag scribble.
- Developer ID signing and Apple notarization pipeline for versioned macOS releases, including signed Node and Vision helpers.
- Gatekeeper and notarization ticket checks before release publication.
- Runtime smoke tests exercise binaries from the built app bundle.

## 0.1.0 — 2026-11-29

First public release.

- Native Tauri Mac app with a bundled local server and Node.js runtime.
- Saved whiteboards, named sections, text, sticky notes, and image/file attachments.
- Drawing, highlighting, six ink colours, lasso selection, copy, move, resize, undo, and redo.
- Live sync with an iPad or iPhone on the same network, with Pencil and touch controls.
- Local handwriting recognition through Apple Vision and an optional installed Ollama vision model.
- PNG export and portable JSON backups with attachments.
- Layers app icon on a white background.
- CI checks, native Apple Silicon and Intel builds, versioned downloads, and checksums.
- MIT licensing for the app and source, with end-user and third-party notices.
