# Levitate (Synchro's coding space): vendored Obsidian Prism

`prism/` holds files from Obsidian Prism by RMvdesi, copied unmodified (byte-identical, original names and paths) from
https://github.com/RMvdesi/obsidian-prism at commit f7568cea57672d0d51dcee96d4f2e52b4a87601e (v1.0.9).
License: GPL-3.0-only, see `prism/LICENSE`, `prism/NOTICE` and `prism/THIRD_PARTY_NOTICES.md`.
`PRISM.sha256` lists the SHA-256 of every vendored file; `tests/api/code-space.test.mjs` checks them.

One exception, approved by Synchro's owner on 2026-12-12: Vietnamese (vi) was added as a tenth interface language.
The files that hold per-language tables are upstream plus inserted Vietnamese only (nothing removed or rewritten), each
starts with a line saying so, and `prism/NOTICE` ends with the list of modified files. They are byte-identical to the
same files in `vendor/obsidian-prism/` (see `vendor/README.md` for how they are built and checked).

This folder is the page side: files a browser may fetch by URL (the runtime files the `/code` page loads today and the
wallpaper master images in `prism/vendor/wallpaper/masters/`). Prism's builders and daemon are server-only and live,
equally unmodified, in `vendor/obsidian-prism/` (see `vendor/README.md`). Installer, CDP injector, tools, scripts and
workbench pages are not included and nothing here patches another application.

`adapter/structure.css` and `ui/codespace/` are the adapter that renders Levitate into the page structure Prism
decorates, published under GPL-3.0-only (see `ui/codespace/README.md`). The adapter adds no font of its own: Levitate
uses Prism's own font stacks and weights. Levitate has no logo: the space is named in text only, and `/code` keeps
Synchro's normal favicon. Synchro is not Obsidian Prism and is not endorsed by its author.

`fonts/` self-hosts the three typefaces Prism's `style.css` names (Google Sans Flex, Google Sans Code, Newsreader), so
the page needs no third-party font host. The woff2 files are Google Fonts' latin, latin-ext and vietnamese subsets
(variable weight), unmodified; each family is SIL Open Font License 1.1 (`fonts/OFL-*.txt`). `fonts/fonts.css`
declares them under Prism's exact family names.
