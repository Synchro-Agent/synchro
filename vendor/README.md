# Obsidian Prism server tree (Levitate host)

`obsidian-prism/` holds Obsidian Prism by RMvdesi, copied unmodified (byte-identical, original names and relative paths)
from https://github.com/RMvdesi/obsidian-prism at commit f7568cea57672d0d51dcee96d4f2e52b4a87601e (v1.0.9).
License: GPL-3.0-only, see `obsidian-prism/LICENSE`, `obsidian-prism/NOTICE` and
`obsidian-prism/THIRD_PARTY_NOTICES.md`.
`PRISM.sha256` lists the SHA-256 of every file; `tests/api/code-prism-vendor.test.mjs` checks them and, when an upstream
clone is present, compares every file with it.

This is the server side of Levitate (Synchro's coding space at `/code`): Levitate plays the host, and Prism's own
channel builders (`cdp.js`, `src/compiler`, `src/channels`) and daemon modules (`src/daemon`, `sidecars/daemon`, the
services under `vendor/`) run on Synchro's server unmodified, the way they run next to the host on a PC. It is
server-only: no browser bundle imports it. The page side (static images only) is in `public/code-space/prism/`.

## Which files

The file set is the one upstream installs next to the host: `SYNC_SUBDIRS` (`assets`, `src`, `vendor`,
`sidecars`, without `assets/screenshots`) plus `SYNC_ROOT_FILES` (`src/compiler/part-preprocess.cjs`,
`src/utils/sync-manifest.cjs`, copied by `tools/install-plugin.cjs`), plus `NOTICE`. Left out, and why:

- `inject.js`, `remove.js`: command-line injector/remover that attaches to the host process over CDP; Levitate is the
  host.
- `tools/install-plugin.cjs`, `plugin.json`: installer and the host's plugin manifest; Prism ships inside Synchro and
  updates with each deploy.
- `README.md`, `README.en.md`, `CHANGELOG.md`, `config.example.json`: documentation; no module reads them.
- `workbench/app.js`: developer workbench page; no module reads it.
- `vendor/periodic-picker/` `pbr-grain-assets.js`, `audio-fx.js`, `oled-cyber-screen.js`, `keyboard-3d-gl.js`,
  `bento-ui.js`, `periodic-i18n-9loc.js`: used only by the 3D periodic keyboard DLC. The Ch8 builder reads the 3D
  modules from the verified DLC folder, never from `vendor/` (`src/channels/builders-studio.cjs`), and the 9-locale
  table only in 3D mode; the `vendor/` copies feed `scripts/build-dlc-pack.mjs`, which is not shipped either.

Kept although they serve PC-only features (they are imported or bundled by code that runs here, so removing them would
change what Prism builds or break its imports; the features themselves are reported as not applicable on the web):
`src/cdp/*` and `src/platform/*` (required by `cdp.js`), the Wallpaper Engine / Steam / WGC modules (imported statically
by `vendor/wallpaper/wallpaper-service.mjs`), `vendor/wallpaper/live-scene-*.js` (part of the Ch7 L1 runtime bundle),
`vendor/periodic-picker/periodic-picker.js` (the bundled add-on entry `sidecars/daemon/addon-registry.mjs` checks).

## Runtime files

Like an installed copy (not a git checkout), the daemon writes its bundle cache inside this folder
(`.bundle-cache/` or `.bundle-cache.json`, see `src/daemon/index.mjs` and `src/daemon/channel-orchestrator.mjs`), so the
folder must stay writable on the server; `.gitignore` keeps those files out of git. Per-account Prism settings do not
live here.
