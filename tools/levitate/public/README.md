# Levitate

Levitate is the coding space of [Synchro](https://synchro.net.nz). Its interface is **Obsidian Prism** by RMvdesi, run
on a web page instead of inside a desktop editor. This repository holds the free-software part of it: Obsidian Prism as
Synchro ships it, and the adapter that lets Prism run on a server and draw into a browser page.

License: **GPL-3.0-only** ([LICENSE](LICENSE), [NOTICE](NOTICE), [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)).
Three fonts in `public/code-space/fonts/` are under the SIL Open Font License 1.1.

## Credit

- Project: Obsidian Prism
- Author: RMvdesi
- Source: https://github.com/RMvdesi/obsidian-prism, commit `f7568cea57672d0d51dcee96d4f2e52b4a87601e` (v1.0.9)

Levitate is not Obsidian Prism and is not endorsed by its author. Obsidian Prism in turn builds on the projects named in
`THIRD_PARTY_NOTICES.md`. Please send problems with the adapter here, not to the Obsidian Prism project.

## What we changed

One thing: on 2026-12-12 we added Vietnamese as a tenth interface language. It only inserts translations; nothing from
upstream was removed or rewritten. Every changed source file says so on its first line, and
`vendor/obsidian-prism/NOTICE` lists them all. All other Prism files are byte-identical to upstream.

## What is here

[FILES.md](FILES.md) lists every folder. In short:

- `vendor/obsidian-prism/`: Prism's daemon and builders, which run on the server.
- `public/code-space/`: the files a browser loads, the layout CSS and the fonts.
- `server/`, `app/`, `shared/`, `ui/codespace/`: the adapter. Prism normally talks to an editor window over the Chrome
  DevTools Protocol. The adapter runs one Prism daemon per account and carries the same messages to a web page.
- `tools/prism-vi/`: rebuilds the Vietnamese files from an upstream clone.

## How it meets the rest of Synchro

The adapter is written for Synchro, whose other parts are not free software and are not here. The pages and routes
therefore do not compile by themselves. The two sides meet in these places:

- **Adapter to host.** The adapter imports modules of its host: icons, translation, the store, sign-in, usage records
  and so on. [HOST_INTERFACES.md](HOST_INTERFACES.md) lists every one with the names used. Another host can supply its own.
- **Host to adapter.** No other file of Synchro imports a file from this repository. The host gives the page its name
  (`shared/spacename.ts`), and calls whatever the adapter registered in `server/spacehooks.ts` when an account is
  deleted.
- **Prism to adapter.** Prism's daemon is a separate process on the server. It sends its own scripts to the page, and
  the page sends Prism's calls back, over `app/api/code/prism/`. The messages are those of the Chrome DevTools Protocol.
- **Prism to page.** Prism reads and decorates the page through the element structure and class names that
  `ui/codespace/` renders.

## Build, run and check

You need Node.js 22 or later and a git clone of this repository (not a ZIP: `check` asks git what it ignores). There
is nothing to compile: Prism's builders assemble the scripts at run time. To run the whole space you need a host.
Without one, `npm run smoke` starts the daemon the way the adapter does.

```sh
npm install              # only acorn, used by the two checks and by tools/prism-vi
npm run build            # writes the scripts Prism sends to a page into dist/
npm run smoke            # starts the daemon on its own and checks that it sends Prism to a page
npm run check            # every vendored file against its recorded hash
shasum -a 256 -c PRISM.sha256   # the same hashes, without Node.js
```

`build` and `smoke` need no packages. To compare with upstream and run upstream's own tests, clone it first:

```sh
git clone https://github.com/RMvdesi/obsidian-prism ../obsidian-prism
git -C ../obsidian-prism checkout f7568cea57672d0d51dcee96d4f2e52b4a87601e
export PRISM_UPSTREAM=../obsidian-prism
npm run vi               # rebuilds the Vietnamese files and compares them
npm run check            # now also compares every file with upstream
npm run check:upstream   # upstream's test suites on this tree
```

## Which version is running

`SOURCE.json` names the Synchro commit these files were copied from. The folder is generated, so changes made here by
hand are overwritten by the next release; open an issue or a pull request and we carry the change over.

---

**Tiếng Việt.** Đây là phần mã nguồn mở (GPL-3.0) của Levitate, không gian lập trình trong Synchro: Obsidian Prism của
RMvdesi, thêm bản dịch tiếng Việt, và phần nối để Prism chạy trên trang web. Phần còn lại của Synchro là chương trình
riêng và không nằm ở đây.
