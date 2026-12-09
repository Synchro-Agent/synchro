# Synchro Code space: vendored Obsidian Prism

`prism/` holds files from Obsidian Prism by RMvdesi, copied unmodified (byte-identical, original names and paths) from
https://github.com/RMvdesi/obsidian-prism at commit f7568cea57672d0d51dcee96d4f2e52b4a87601e (v1.0.9).
License: GPL-3.0-only, see `prism/LICENSE`, `prism/NOTICE` and `prism/THIRD_PARTY_NOTICES.md`.
`PRISM.sha256` lists the SHA-256 of every vendored file; `tests/api/code-space.test.mjs` checks them.

Only the runtime UI files the `/code` page loads are vendored. Installer, CDP injector, daemon, compiler, tools,
scripts, sidecars and workbench pages are not included and nothing here patches another application.

`adapter/` (structure.css, synchro-fonts.css) and `ui/codespace/` are Synchro's own code that renders Synchro Code
into the page structure Prism decorates. Synchro is not Obsidian Prism and is not endorsed by its author.
