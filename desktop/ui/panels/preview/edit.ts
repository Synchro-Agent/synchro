// Chỉnh trực tiếp trên trang đang xem: khung chỉnh dùng chung (shared/visualedit) chạy ở đây, đọc và ghi tệp qua tiến
// trình chính. Trang nằm ở view khác; mọi tin của nó đi qua tiến trình chính.
import type { EditSaved, EditText, EditWhere, SeenPages } from "../../../src/preview/editing";
import type { Ask } from "../../../../shared/visualedit/ask";
import { Engine } from "../../../../shared/visualedit/engine";
import { imagePlace } from "../../../../shared/visualedit/place";
import { EditSession } from "../../../../shared/visualedit/session";
import { VE_VI2EN } from "../../../../shared/visualedit/texts";
import type { FromPage } from "../../../../shared/visualedit/protocol";
import "../../../../shared/visualedit/inspector.css";
import { icon, lang, t } from "../../approval/local";

type Call = <T>(ch: string, p?: Record<string, unknown>) => Promise<T>;
export type Editing = { can: { undo: boolean; redo: boolean }; back(k: "undo" | "redo"): void; said(m: FromPage): void;
  moved(): void; close(): Promise<void> };

const ICONS = { earlier: "Arrow", later: "Arrow", copy: "Copy", trash: "Trash", image: "Image", send: "Arrow",
  chevron: "ChevronR", file: "File" } as const;
const chooseImage = () => new Promise<File | null>((ok) => {
  const i = document.createElement("input");
  i.type = "file";
  i.accept = "image/*";
  i.addEventListener("change", () => ok(i.files?.[0] ?? null));
  i.addEventListener("cancel", () => ok(null));
  i.click();
});

export async function startEditing(box: HTMLElement, o: { call: Call; levitate: boolean; root: () => string;
  changed: () => void; leave: () => void; wrong: (e: unknown) => void }): Promise<Editing> {
  const id = String(Date.now()), { call } = o;
  const say = (vi: string) => {
    const s = lang() === "en" ? VE_VI2EN[vi] ?? t(vi) : vi;
    return o.levitate ? s : s.replaceAll("Levitate", "Synchro");
  };
  // Ảnh trước khi chỉnh, cho trang không dựng lại được bản cũ. Chụp trước khi khung chỉnh vẽ viền lên trang.
  await call("snap", { id }).catch((e: unknown) => console.warn("[preview] ảnh trước khi chỉnh:", e));
  const { page } = await call<EditWhere>("edit", { on: true });
  let path: number[] | null = null, closed = false;
  const can = { undo: false, redo: false };
  const tell = (m: Record<string, unknown>) => {
    if (!closed) call("tell", { m }).catch((e: unknown) => console.warn("[preview] gửi vào trang:", e));
  };
  const eng = new Engine({
    load: async (p) => ({ ...await call<{ files: { path: string; text: string }[]; more: boolean }>("sources", { page,
      needles: p ? [...p.texts, ...p.cls, ...Object.values(p.attrs)] : [] }), ...(page ? { page } : {}) }),
    read: async (at) => {
      const r = await call<EditText>("read", { path: at });
      return r && { text: r.text, hash: r.rev };
    },
    write: async (at, text, base) => {
      const r = await call<EditSaved>("save", { path: at, text, rev: base, edit: id });
      return "moved" in r ? "moved" : { hash: r.rev };
    },
  }, () => {
    can.undo = eng.canUndo;
    can.redo = eng.canRedo;
    o.changed();
  });
  const ses = new EditSession({ box, writer: eng, t: say, hot: !page,
    icon: (k, size) => {
      const s = icon(ICONS[k], size);
      if (k === "later") s.style.rotate = "180deg";
      return s.outerHTML;
    },
    send: tell,
    reload: (at) => {
      path = at;
      call("nav", { to: "reload" }).catch(o.wrong);
    },
    ask: (a: Ask) => {
      call("ask", { title: a.title, text: a.text, pic: !!ses.current && a.text.includes("<phan_tu>") }).catch(o.wrong);
    },
    page: () => page,
    leave: o.leave,
    pickImage: async () => {
      const f = await chooseImage();
      if (!f) return null;
      try {
        const seen = (await call<SeenPages>("pages")).find((r) => r.root === o.root());
        const at = imagePlace(page, seen?.pages ?? []);
        return at.ref(await call<string>("image", { dir: at.dir, name: f.name,
          bytes: new Uint8Array(await f.arrayBuffer()) }));
      } catch (e) {
        o.wrong(e);
        return null;
      }
    } });
  return {
    can,
    back: (k) => void ses.back(k),
    said: (m) => {
      if (m.t !== "ready") return ses.recv(m);
      if (m.rev) eng.frame(m.rev);
      tell({ t: "sel", path: page ? path : ses.current?.path ?? null });
    },
    // Tệp vừa đổi ở nơi khác, thường là Levitate làm xong điều vừa nhờ.
    moved: () => {
      eng.stale();
      ses.settled();
      if (!page) return;
      path = ses.current?.path ?? null;
      call("nav", { to: "reload" }).catch(o.wrong);
    },
    close: async () => {
      ses.close();
      closed = true;
      await call("edit", { on: false });
      if (can.undo) await call("snap", { id });
    },
  };
}
