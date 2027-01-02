# Levitate (Synchro's coding space): vendored Obsidian Prism

`prism/` holds the only files of Obsidian Prism (by RMvdesi) that a browser fetches by URL: the two wallpaper master
images in `prism/vendor/wallpaper/masters/`, byte-identical to https://github.com/RMvdesi/obsidian-prism at commit
f7568cea57672d0d51dcee96d4f2e52b4a87601e (v1.0.9), with the legal files that go with them.
License: GPL-3.0-only, see `prism/LICENSE`, `prism/NOTICE` and `prism/THIRD_PARTY_NOTICES.md`.
`PRISM.sha256` lists the SHA-256 of every vendored file; `tests/api/code-space.test.mjs` checks them.

Prism's code is not here. Its builders and daemon are server-only and live in `vendor/obsidian-prism/`; the Prism
daemon there delivers Prism's own payload into the `/code` tab. Installer, CDP injector, tools, scripts and workbench
pages are not in this folder and nothing here patches another application. That tree is byte-identical to upstream
except for one change, since 2026-12-12: Vietnamese (vi) as a tenth interface language, inserted without removing or
rewriting anything. Each changed source file starts with a line saying so. `prism/NOTICE` and
`vendor/obsidian-prism/NOTICE` are the same file and list the modified files; `vendor/README.md` says how they are
built and checked.

`adapter/structure.css` and `ui/codespace/` are the adapter that renders Levitate into the page structure Prism
decorates, published under GPL-3.0-only (see `ui/codespace/README.md`). Inside Prism's own panels the adapter keeps
Prism's font stacks and weights. Levitate has no logo: the space is named in text only, and `/code` keeps Synchro's
normal favicon. Synchro is not Obsidian Prism and is not endorsed by its author.

`fonts/` self-hosts the three typefaces Prism's `style.css` names (Google Sans Flex, Google Sans Code, Newsreader), so
the page needs no third-party font host. The woff2 files are Google Fonts' latin, latin-ext and vietnamese subsets
(variable weight), unmodified; each family is SIL Open Font License 1.1 (`fonts/OFL-*.txt`). `fonts/fonts.css`
declares them under Prism's exact family names. The parts Levitate draws
itself (`adapter/type.css`) use Google Sans Flex as well, at its normal width and with the weights of the rest of
Synchro. The Be Vietnam Pro files are what the previous release used; no page loads them.