# Levitate: Synchro's coding space on Obsidian Prism

SPDX-License-Identifier: GPL-3.0-only

Everything in this folder (`ui/codespace/`), together with `public/code-space/adapter/` and `app/code/page.tsx`, is
the adapter that renders Synchro's coding space (Levitate, route `/code`) into the page structure that Obsidian Prism
decorates. Because it is written to drive Prism's GPL-3.0 user interface, this adapter is published under
GPL-3.0-only (see `public/code-space/prism/LICENSE`).

Obsidian Prism itself lives in `vendor/obsidian-prism/` (by RMvdesi, https://github.com/RMvdesi/obsidian-prism, commit
f7568cea57672d0d51dcee96d4f2e52b4a87601e, GPL-3.0-only with the terms in `NOTICE`), unmodified except for the inserted
Vietnamese translations listed in that `NOTICE`. It runs on the server as Prism's own daemon and reaches the page
through the transport below; `public/code-space/prism/` only holds the two wallpaper images the page fetches by URL.
`vendor/PRISM.sha256` with `tests/api/code-prism-vendor.test.mjs`, and `public/code-space/PRISM.sha256` with
`tests/api/code-space.test.mjs`, check that every vendored file stays byte-identical. Synchro is not Obsidian Prism and
is not endorsed by its author.

Files:
- `brand.ts`, `name.ts`: the space name, set by the host (`shared/spacename.ts`, `ui/spacename.ts`).
  Levitate has no logo: the top-right switch, the sidebar header and the tab title show the name in text only.
- `prismhost.ts`: the page end of the transport that replaces CDP: the Prism daemon (running on the server) delivers
  Prism's own payload into the tab, and the page forwards Prism's bindings back to it. Prism's surfaces are left as
  Prism draws them: when it calls something that needs the user's own computer (Sidebar Studio's chat, wallpapers from
  a local path or a game library), Prism's own error reply shows and the host says why in its own toast. Two things
  touch what Prism puts on the page: the `src` of the Dock's wallpaper previews is pointed at the same-origin copy of
  the same file, and clicks Prism makes from script (a download link, the settings button) pass the open Dock's
  outside-click guard.
- `hosttheme.ts`, `hostthemeboot.ts`, `hoststore.tsx`: the host's light / dark classes and the store shapes Prism reads,
  including the conversation service (getUserStatus, getAllCascadeTrajectories, getCascadeTrajectory,
  retrieveUserQuotaSummary) on a React Provider, where Prism's Home Studio reads usage.
- Usage records behind that service: `server/prismls.ts` and `app/api/code/prism/ls/route.ts` serve the account's
  Levitate sessions as conversations, each model call (table `code_usage`, written by `server/usage.ts` for turns,
  Orchestra members and plan CLIs) as one step with its token usage and, when measured, its timing (time to the first
  streamed text and generation time, which Prism's pulse bar turns into tok/s) and the model's context size from the
  model registry, Orchestra members as subagent conversations, and the plan / Synchro API limits as quota groups. A
  forced quota refresh from the pulse bar re-reads plan limits at most once a minute per account
  (`server/quotaforce.ts`, the same cooldown as Prism's daemon). `shared/prismid.ts` maps session ids to the GUIDs
  Prism accepts.
  `shared/prismusage.ts` keeps Prism's in-browser usage cache to one account per browser.
- `webtabs.ts`: the side-panel web tabs Prism's Omni file viewer opens, backed by the same-origin route
  `app/api/code/prism/omni/` in front of Prism's own `omni-server.mjs`.
- `hostlang.ts`: the language `/code` shows follows the language picked in Prism (Vietnamese, or English for every
  language Synchro does not have) without touching Synchro's own saved choice or Prism's settings; Prism on "auto"
  leaves Synchro's choice in charge.
- `hostpage.ts`: marks the document as already translated (`data-translated`), the signal Prism's host translation
  reads to leave a host with its own translation alone.
- `hostlocale.ts`: the host language Prism reads (`navigator.language` in the `/code` tab follows Synchro's interface
  language), so Prism's "auto" language is Vietnamese when Synchro is in Vietnamese.
- `public/code-space/adapter/type.css`: Levitate's own type (family, size, weight, spacing) for the components it shares
  with the chat page. It undoes the chat page's type and sets Levitate's back, so a new look of the chat page does not
  reach this route. The icons do the same through `ui/levitateicons.ts` (Synchro's file, handed down by `space.tsx`).
  `tests/ui/levitate-look.mjs` and `desktop/test/levitate/look.test.ts` compare every kind of element with a baseline.
- `hostlayers.ts`: flags on `<html>` for the two Prism layers the host makes room for (the open Dock, the wallpaper bar),
  so the adapter's CSS needs no `:has()` anchored at the page, which would restyle the whole page on every key.
- `smooth.ts`: Prism's effects follow what each device can draw: it measures real frame times while the user works and,
  when frames stay late, moves this browser (never the account's settings) to Prism's performance mode, then stops the
  ripple. A mode the user picks in Prism always wins.
- `space.tsx`, `session.ts`, `turn.tsx`, `composer.tsx`: sessions list (rename / delete menu), conversation, composer;
  data and runs come from Synchro Code's existing APIs.
- `thread.tsx`: the conversation thread (sent files, edit into a new branch and the branch pager, copy / retry, code
  selection actions, Inline Edit, older turns on demand).
- `team.tsx`: an Orchestra team inside a turn, drawn with Prism's subagent rows (data shared with the chat page through
  `ui/orchtext.ts`).
- `compose.ts`, `menus.tsx`, `attach.tsx`: the pure composer helpers, the composer menus and palette, attachments and
  dialogs.
- `modelmenu.tsx`, `modelicon.ts`, `teampref.ts`: the composer's model picker in the host's 2.38 shape (brand icon on
  the trigger and every row, a per-row effort label Prism colours, a per-row effort submenu Prism replaces with its
  slider, the Orchestra row with its leader submenu, View usage and the plan row with Upgrade); the brand icons as
  host `data-icon` images; the Orchestra choice sent with the next turn (`team: true`).
- `frame/`: the frame of the page. No bar stands above the columns: sidebar, conversation and right pane touch all four
  window edges.
  - `fold.ts`, `turnline.tsx`, `steady.tsx`: a finished turn folds to one line ("17 files changed · 10 tasks done") that
    opens on click; failed or unfinished parts stay. `fold.ts` is pure and works from the saved steps, so a reload looks
    the same. `steady.tsx` keeps the reader's place while a part folds.
  - `contextbar.tsx`, `chips.tsx`, `desk/deskbar.tsx`, `desk/usefolder.ts`: the row under the composer (folder or repo,
    branch, Mac or cloud, waiting approvals, published page); one chip with a sheet where the row is narrow.
  - `panes.ts`, `panehost.tsx`, `headtools.tsx`: one list of panes, one tab strip, one Terminal. A part adds its pane in
    its own `pane.ts`; the header buttons, the "+" menu, the more menu and the palette read the same list. The more menu leaves out a
    pane whose button is visible. `where.tsx`: the choice of where a pane runs (this Mac or cloud, Synchro's browser or
    yours), drawn in the tab strip's row. A command of the agent never opens the terminal: its button gets a dot.
  - `sight.ts`: whether a card is on screen. The composer and the notices only repeat what has scrolled away.
  - `useslot.ts`, `palette.ts`: in Synchro Desktop the page names a rectangle and its colours, and the app puts its own
    panel (Mac terminal, files, changes, Xcode) there. The page never sees what is inside. A menu or dialog that would
    lie under the panel hides it for that time.
  - `spacectx.ts`, `commands.ts`: what a mounted part gets from the page, and the registry for its palette and menu entries.
- `powers/`: what Synchro can do elsewhere, inside a Levitate session. The rules live on the server and are the chat's own
  (`server/agentpowers.ts`, `agentconnect.ts`, `agentask.ts`, `chat/skillset.ts`): every new tool path keeps approvals,
  the untrusted-content rule, pause and the audit log.
  - `questioncard.tsx`, `questions.ts`, `askcards.tsx`: the model's question inside a running turn, approvals, and a
    connector that needs a new sign-in. The answer goes back to the same turn.
  - `picks.ts`, `catalog.ts`, `pickui.tsx`, `pickmenus.ts`, `projectchip.tsx`: choosing connectors, skills, Brain notes
    and the project with `+`, `@` and `/`. A choice is a chip and travels as its own field of the request.
  - `places.tsx`, `placestore.ts`, `placeview.tsx`, `projectsplace.tsx`, `projects.ts`: Skills and tools, Brain,
    Projects and Artifacts opened over the conversation (`/code#p=brain`). They are Synchro's own panels, loaded on
    first use; `.cs-place` in `powers.css` hands them Levitate's font, icons and colours.
  - `saveartifact.ts`: a session file saved as an artifact (its CSS, JS and images inlined) and an artifact copied into
    the workspace.
  - `workflow.ts`, `partresult.tsx`: the phases and parts of an Orchestra team, drawn by `team.tsx`.
  - `effort.tsx`: the reasoning slider of the model picker and its Auto switch.
- `machine/`: control of the Mac and of the user's Chrome.
  - `mode.ts`, `permmenu.tsx`, `permtab.tsx`: Ask first, Edit files, Auto, and apart from them Full control. In Synchro
    Desktop the mode shown is what the Mac says; the page can only read it, lower it, or ask for the app's own card. On
    the web Full control is a mode of the session and covers the user's Chrome and the connectors only.
  - `livebar.tsx`, `livebars.tsx`, `steps.ts`, `words.ts`, `actlog.tsx`, `useweb.ts`: one row of fixed height above the
    composer while the agent uses an app, the screen or the user's Chrome: what it does in plain words, back to Auto,
    watch, log, pause, stop. A pause made in Chrome itself can only be ended there.
  - `browserwork.tsx`, `screen.tsx`, `pane.ts`: the Browser pane (Synchro's browser or the user's Chrome) and, in the Mac
    app, the Screen pane with the local MCP servers.
  - `exttab.tsx`: the Extension tab of the settings, same data as Synchro's own.
- `studio/`: the Preview pane as a design studio. The editing core is plain code shared with the chat page's artifacts and
  the Mac app (`shared/visualedit/`): it finds the source of a clicked element and changes only those characters.
  - `preview.tsx`, `bar.tsx`, `device.tsx`: pages, slides, SVG, images and PDF of the session or a dev server; widths,
    light and dark, full screen, edit, undo, redo, publish. The page is served by `server/codesite.ts` on a signed,
    expiring address with its own CSP sandbox, so its scripts never share an origin with Synchro.
  - `live.tsx`: a dev server's page, seen through the workspace browser's live screen; no port leaves the workspace.
  - `editing.ts`, `api.ts`: one editing session: writes name the version they were based on, only a click or a key press
    in the inspector writes, and what cannot be placed with certainty is asked of the model instead of guessed.
  - `versions.tsx`: before and after of every turn and every editing session, to look at only.
  - `open.ts`, `host.tsx`, `pane.ts`: opening the pane from a finished turn, from a file, or from the other parts.
- `solid/`: what a session keeps and how its files are handled on the cloud.
  - `drafts.ts`, `keys.ts`, `sessionlist.ts`, `keynote.tsx`: unsent text and queued messages per session, the hidden keys
    of a session, search in session titles and messages, deleting a session everywhere. Nothing secret is written to disk.
  - `filedocs.ts`, `fileops.ts`, `filespane.tsx`, `fileview.tsx`: the Files pane. Open files live outside React, so edits
    survive a session change; a save names the version it was based on and the server refuses to overwrite a newer one.
  - `../treeup.tsx`: uploads into the file tree (button, drag and drop, folders): in parts up to 100 MB, with Cancel,
    sent through `/api/ws/upload` like every other upload.
  - `changes.tsx`, `difflines.tsx`, `pane.ts`: the Changes pane, a turn or the whole session against the snapshots of
    `server/codesnap.ts`.
  - `accept.ts`, `gitacts.tsx`: writing a code block into the workspace; commit, push, pull and pull request from the
    overview and the palette.
- `ship/`: what leaves the session, each step a click of the user. No tool of the model reaches it.
  - `shipdialog.tsx`, `turnship.tsx`, `shiphost.tsx`, `open.ts`: "Publish": pick a page or folder, build it with
    the project's own command, look at the exact copy that becomes public, publish, update, take down. The server
    (`server/codeship.ts`, `server/appfiles.ts`) reads the files again, scans them for secrets and serves each one from a
    signed address with its own CSP sandbox. For a folder on the Mac the app reads, scans and asks
    (`desktop/src/ship/pack.ts`) and sends the files with its own signature.
  - `sharedialog.tsx`, `shareapi.ts`: "Share session": a read-only copy that the server builds from the saved session
    without keys, home folders, reasoning or tool output (`server/codeshare.ts`), with an end date.
  - `datapane.tsx`, `pane.ts`: the Data pane, always read-only: SQLite files, and Postgres or MySQL through the driver
    the project has (`server/codedata.ts`). The grid is shared plain code (`shared/datagrid/`); a folder on the Mac is
    read by the app's own panel (`desktop/ui/panels/data/`) and no row leaves the Mac.
  - `deleteask.tsx`: deleting a session asks what happens to its published page.
- `hostpacks.ts`: Prism's optional packs that cannot run here say why on their card in the Dock instead of Install.
- `panes.tsx`, `work.ts`: the state of the right pane (which panes are open, opened by the user or by the agent) and the
  code block editor / runner with Auto-Fix; `work.ts` holds the pure parts.
- `review.tsx`: the session overview (workspace status and stop, git status, commit, pull, push, new branch, pull
  request, open pull requests, context files).
- `repo.tsx`: the GitHub repo dialog, the branch question and the one-line question dialog.
- `settingsdialog.tsx`: the host's native Settings dialog. Prism mounts its own settings card under Appearance; the
  rest of the dialog (frame, tabs, the thinking switch) is the host's.
- `sourcerow.tsx`: the licence row in that dialog, with the link to this source.
- `settings.tsx`: Synchro's own setting tabs in that dialog (sessions, permissions, browser, GitHub, editor, running
  code). Cards, choice groups and fields carry the host classes Prism's style.css skins inside the dialog
  (`.agy-card.divide-y`, `[data-slot=toggle-group]`, `.agy-field`). The switch and the row layout (`cs-setdlg-*` in
  `structure.css`) are written by hand to the look of Prism's settings card, because Prism scopes its own rules for
  them to the id of its card (`#ag-cs-settings-sec`), which the host must not reuse. No editor font rows (Prism's
  font-customizer owns `.monaco-editor .view-lines`) and no next-message suggestion (Prism's Prompt Suggester).
- `viewpref.ts`: the default view of a session, as two separate choices: tool steps folded or open, and model thinking
  shown or hidden (the host switch Prism Dock also reads and presses).
- `guide.tsx`: the guide (start, modes, commands and @, shortcuts, running code, context, security).
