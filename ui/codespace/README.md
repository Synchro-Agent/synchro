# Runo: Synchro's coding space on Obsidian Prism

SPDX-License-Identifier: GPL-3.0-only

Everything in this folder (`ui/codespace/`), together with `public/code-space/adapter/`, `public/code-space/mark.svg`
and `app/code/page.tsx`, is the adapter that renders Synchro's coding space (Runo, route `/code`) into the page
structure that Obsidian Prism decorates. Because it is written to drive Prism's GPL-3.0 user interface, this adapter
is published under GPL-3.0-only (see `public/code-space/prism/LICENSE`).

Obsidian Prism itself lives unmodified in `public/code-space/prism/` (by RMvdesi,
https://github.com/RMvdesi/obsidian-prism, commit f7568cea57672d0d51dcee96d4f2e52b4a87601e, GPL-3.0-only with the
terms in `NOTICE`). `public/code-space/PRISM.sha256` and `tests/api/code-space.test.mjs` check that every vendored file
stays byte-identical. Synchro is not Obsidian Prism and is not endorsed by its author.

Files:
- `brand.ts`, `mark.tsx`, `mark.css`: the space name (one constant) and the Runo mark (one component).
- `prism.ts`: loads Prism's files in Prism's own order and answers the two channels Prism asks the host for (Prism Dock
  settings, inline diff content).
- `space.tsx`, `session.ts`, `turn.tsx`, `composer.tsx`: sessions list, conversation, composer, Settings; data and runs
  come from Synchro Code's existing APIs.
