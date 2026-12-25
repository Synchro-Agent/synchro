# Obsidian Prism server tree (Levitate host)

`obsidian-prism/` holds Obsidian Prism by RMvdesi, copied unmodified except for the Vietnamese addition below
(byte-identical, original names and relative paths) from https://github.com/RMvdesi/obsidian-prism at commit
f7568cea57672d0d51dcee96d4f2e52b4a87601e (v1.0.9).
License: GPL-3.0-only, see `obsidian-prism/LICENSE`, `obsidian-prism/NOTICE` and
`obsidian-prism/THIRD_PARTY_NOTICES.md`.
`PRISM.sha256` lists the SHA-256 of every file; `tests/api/code-prism-vendor.test.mjs` checks them and, when an upstream
clone is present, compares every file with it.

## Vietnamese (the one modification)

Approved by Synchro's owner on 2026-12-12: Vietnamese (vi) is added as a tenth interface language, the way upstream
added Turkish. `tools/prism-vi/build.mjs` rebuilds every affected file from the upstream clone: upstream bytes plus
inserted Vietnamese translations (`tools/prism-vi/data/`) and the lines that register "vi" next to "tr"
(`tools/prism-vi/wiring.mjs`), the SHA-256 of the Vietnamese 3D picker files next to upstream's in
`src/config/dlc-trust-roots.cjs` (added 2026-12-25), plus one change-note line at the top of each source file (GPL-3.0
section 5a). Nothing
upstream is removed or rewritten, and no text, layout, default or behaviour changes for the other nine languages.
Three new tables mirror the Turkish ones: `src/runtime/i18n-vi-locale.js`, `vendor/omni-viewer/workbench-i18n-vi.mjs`,
`vendor/sidebar-studio/greetings-vi.mjs`. `obsidian-prism/NOTICE` ends with the list of modified and added files. The
test checks that each modified file equals the rebuild, still contains all of upstream in order, and that every other
file is byte-identical. Not translated: the host-application dictionaries (`vendor/host-i18n/tr.json`,
`swarm-tr.json`, 5,100 entries), which translate the host application's own English interface; Levitate's interface
is Synchro's own and Synchro translates it.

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

## 3D periodic keyboard (`obsidian-prism-dlc/`)

The 3D picker is an add-on pack (GPL-3.0-only, same author and repository) that upstream downloads on demand. The daemon
here makes no outgoing requests, and when the catalogue cannot be reached upstream's own `installPack`
(`src/dlc/dlc-manager.mjs`) uses `dist/dlc/<pack>.zip` in the install folder. `tools/prism-vi/build.mjs --write` builds
that archive from this tree with upstream's `scripts/build-dlc-pack.mjs`, and `server/codeprism.ts` puts a copy in each
account's install folder. Users still install it from the Dock, and Prism still verifies every file against the SHA-256
pinned in `src/config/dlc-trust-roots.cjs`. The Wallpaper Engine scene pack is a Windows program and is not included.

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
