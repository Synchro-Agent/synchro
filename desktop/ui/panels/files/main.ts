// Khung Tệp (view cục bộ app://local/files/): thư mục đã cấp cho đoạn chat đang mở và thư mục nháp; mở bằng app, hiện
// trong Finder, gỡ quyền; danh sách bản sao trước khi ghi đè / chuyển vào Thùng rác, bấm Hoàn tác để chép lại.
import type { GrantView } from "../../../src/contracts";
import type { BackupEntry } from "../../../src/agent/fs/backup";
import { applyTheme, fail, h, icon, invoke, mount, on, t } from "../../approval/local";

type Entry = { name: string; dir: boolean; path: string };
let chat = "";
const root = document.getElementById("root")!;
const open = new Set<string>();

async function list(dir: string, depth: number): Promise<HTMLElement> {
  const box = h("div", { style: `padding-left:${depth ? 14 : 0}px` });
  let ents: Entry[] = [];
  try {
    ents = await invoke<Entry[]>("files:list", { chat, path: dir });
  } catch (e) {
    fail(e);
  }
  ents.sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name));
  for (const e of ents.slice(0, 500)) {
    const row = h(
      "div",
      { class: "row" },
      h(
        "button",
        {
          class: "grow ell",
          style: "border:0;background:none;text-align:left;padding:0",
          title: e.path,
          onclick: async () => {
            if (!e.dir) return void invoke("files:open", { chat, path: e.path }).catch(fail);
            if (open.has(e.path)) open.delete(e.path);
            else open.add(e.path);
            await render();
          },
        },
        `${e.dir ? (open.has(e.path) ? "▾ " : "▸ ") : "· "}${e.name}`,
      ),
      h(
        "button",
        {
          class: "btn",
          title: t("Hiện trong Finder"),
          onclick: () => void invoke("files:reveal", { chat, path: e.path }).catch(fail),
        },
        "↗",
      ),
    );
    box.append(row);
    if (e.dir && open.has(e.path)) box.append(await list(e.path, depth + 1));
  }
  if (!ents.length) box.append(h("div", { class: "muted" }, t("(trống)")));
  return box;
}

async function render() {
  const r = await invoke<{ grants: GrantView[]; draft: string }>("files:roots", { chat });
  const backups = await invoke<BackupEntry[]>("files:backups");
  const sections: HTMLElement[] = [];
  for (const g of r.grants) {
    sections.push(
      h(
        "h2",
        {},
        icon("Folder", 16),
        ` ${g.name} `,
        h("span", { class: "badge" }, g.mode === "rw" ? t("đọc ghi") : t("chỉ đọc")),
      ),
      h("div", { class: "muted ell", title: g.root }, g.root),
      h(
        "div",
        {},
        h(
          "button",
          {
            class: "btn danger",
            onclick: () => void invoke("files:removeGrant", { chat, id: g.id }).then(render, fail),
          },
          t("Gỡ quyền"),
        ),
      ),
      await list(g.root, 0),
    );
  }
  sections.push(
    h("h2", {}, t("Thư mục nháp của đoạn chat")),
    h(
      "div",
      {},
      h(
        "button",
        { class: "btn", onclick: () => void invoke("files:reveal", { chat, path: r.draft }).catch(fail) },
        t("Hiện trong Finder"),
      ),
    ),
    await list(r.draft, 0),
  );
  const recent = backups.filter((b) => !chat || b.chat === chat).slice(0, 20);
  if (recent.length) {
    sections.push(h("h2", {}, t("Bản sao để hoàn tác")));
    for (const b of recent) {
      sections.push(
        h(
          "div",
          { class: "row" },
          h("span", { class: "badge" }, b.op === "trash" ? t("Thùng rác") : t("ghi đè")),
          h("span", { class: "grow ell", title: b.orig }, b.orig),
          h("span", { class: "muted" }, new Date(b.at).toLocaleTimeString()),
          h(
            "button",
            { class: "btn", onclick: () => void invoke("files:restore", { id: b.id }).then(render, fail) },
            t("Hoàn tác"),
          ),
        ),
      );
    }
  }
  mount(
    root,
    h("h1", {}, t("Tệp")),
    r.grants.length
      ? null
      : h("p", {}, t("Chưa có thư mục nào cho đoạn chat này. Bấm + → Thêm thư mục trong ô soạn tin.")),
    ...sections,
    h("div", { id: "err", class: "muted", role: "alert" }),
  );
}

applyTheme();
// Đoạn chat đang mở đổi (setView của web): khung Tệp theo đoạn chat đó.
const follow = (p: unknown) => {
  chat = (p as { chat?: string | null } | null)?.chat ?? "";
  open.clear();
  void render().catch(fail);
};
on("panel:view", follow);
void invoke("panel:view").then(follow, fail);
