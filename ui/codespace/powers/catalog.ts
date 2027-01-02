// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Connector, kỹ năng và ghi chú Brain mà ô soạn chọn được. Tải khi menu đầu tiên cần tới, giữ dùng chung cho nút +, @
// và /, tải lại khi connector đổi (đăng nhập xong ở cửa sổ khác) hay khi mở menu sau hơn một phút.
import { useEffect, useState } from "react";
import { create } from "zustand";
import { CONN_CHANGED } from "../../connwatch";
import { desk } from "../../desktop/bridge";
import { tf, tr } from "../../i18n";
import { json } from "../../wsclient";

/** state: ok dùng được ngay; login cần đăng nhập lại; off người dùng đã tắt; block quản trị viên không cho. */
export type ConnRow = { id: string; label: string; desc?: string; state: "ok" | "login" | "off" | "block";
  token: boolean;
  logo?: string; color?: string; icon?: string; site?: string };
export type SkillRow = { id: string; label: string; desc?: string; lib?: boolean };
type Conn = { id: string; name: string; status: string; enabled: boolean; adminBlocked?: boolean; auth: string;
  error?: string | null;
  logo?: string; color?: string; icon?: string; site?: string };
type Lib = { slug: string; name: string; enabled: boolean; mine: { enabled: boolean }; skillCount: number };
type Store = { conns: ConnRow[] | null; skills: SkillRow[] | null; bad: { conns?: boolean; skills?: boolean } };
export const useCatalog = create<Store>(() => ({ conns: null, skills: null, bad: {} }));

const at = { conns: 0, skills: 0 };
const FRESH = 60_000;
const get = <T,>(url: string) => fetch(url, { cache: "no-store" }).then((r) => json<T>(r));
async function load(k: "conns" | "skills", f: () => Promise<Partial<Store>>, force?: boolean) {
  if (!force && Date.now() - at[k] < FRESH) return;
  at[k] = Date.now();
  try {
    const got = await f();
    useCatalog.setState((s) => ({ ...got, bad: { ...s.bad, [k]: false } }));
  } catch (e) {
    console.warn("[code-space] danh sách để chọn:", k, e);
    at[k] = 0;
    useCatalog.setState((s) => ({ bad: { ...s.bad, [k]: true } }));
  }
}
const connRow = (c: Conn): ConnRow => ({ id: c.id, label: c.name, logo: c.logo, color: c.color,
  icon: c.icon, site: c.site,
  token: c.auth === "token", desc: c.adminBlocked || c.status === "ok" ? undefined : c.error ?? undefined,
  state: c.adminBlocked ? "block" : !c.enabled ? "off" : c.status === "ok" ? "ok" : "login" });
export const loadConns = (force?: boolean) => load("conns", async () => {
  const j = await get<{ connectors: Conn[]; composio?: { state: string; connector: Conn | null } }>("/api/connectors");
  const cx = j.composio?.state === "linked" && j.composio.connector ? [{ ...connRow(j.composio.connector),
      label: "Composio",
    logo: "composio", color: "#5B4BDB" }] : [];
  return { conns: [...cx, ...j.connectors.map(connRow)] };
}, force);
const libRow = (p: Lib): SkillRow => ({ id: `lib-${p.slug}`, label: p.name, lib: true,
  desc: tf("{n} skill", { n: p.skillCount }) });
const live = (p: Lib) => p.enabled && p.mine?.enabled !== false;
export const loadSkills = (force?: boolean) => load("skills", async () => {
  const [own, libs] = await Promise.all([
    get<{ skills: { name: string; description: string; enabled: boolean }[] }>("/api/skills"),
    get<{ plugins: Lib[] }>("/api/plugins?view=lite")]);
  return { skills: [...own.skills.filter((s) => s.enabled)
      .map((s) => ({ id: s.name, label: s.name, desc: s.description })),
    ...libs.plugins.filter(live).map(libRow)] };
}, force);

/** Kết nối đổi ở nơi khác (đăng nhập xong): đọc lại nếu đã từng tải. */
export function useCatalogWatch() {
  useEffect(() => {
    const again = () => { if (useCatalog.getState().conns) void loadConns(true); };
    window.addEventListener(CONN_CHANGED, again);
    return () => window.removeEventListener(CONN_CHANGED, again);
  }, []);
}

/** Danh sách máy chủ tìm theo chữ đang gõ. null: đang tìm. */
function useFound<T>(on: boolean, q: string, ask: (q: string) => Promise<T[]>):
  { rows: T[] | null; bad: boolean; again: () => void } {
  const [st, setSt] = useState<{ rows: T[] | null; bad: boolean }>({ rows: null, bad: false });
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!on) return;
    let dead = false;
    const t = setTimeout(() => {
      ask(q).then((rows) => { if (!dead) setSt({ rows, bad: false }); }, (e: unknown) => {
        console.warn("[code-space] tìm để chọn:", e);
        if (!dead) setSt({ rows: [], bad: true });
      });
    }, q ? 180 : 0);
    return () => { dead = true; clearTimeout(t); };
  }, [on, q, n]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ...st, again: () => { setSt({ rows: null, bad: false }); setN((x) => x + 1); } };
}
export type NoteRow = { id: string; label: string; desc?: string };
/** Đoạn đầu ghi chú là markdown thô: hàng một dòng chỉ cần chữ, bỏ dấu liên kết, đậm, nghiêng, tiêu đề. */
const plain = (s: string) => s.replace(/!?\[\[(?:[^\]|]*\|)?([^\]|]*)\]\]/g, "$1")
  .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
  .replace(/[*`]+|~~|(^|\s)(?:#{1,6}|>|-)(?=\s)/g, "$1").replace(/(^|\s)_+(?=\S)|(\S)_+(?=\s|$)/g, "$1$2")
  .replace(/\s+/g, " ").trim();
/** Ghi chú Brain khớp chữ đang gõ; ô trống thì các ghi chú mới sửa. */
export const useNotes = (on: boolean, q: string) => useFound<NoteRow>(on, q, async (x) => (await get<{
  results: { title: string; snippet?: string }[] }>(`/api/brain?q=${encodeURIComponent(x.slice(0, 200))}`)).results
  .map((r) => ({ id: r.title, label: r.title, desc: r.snippet && plain(r.snippet).slice(0, 160) })));
/** Thư viện từ danh mục lớn không nằm trong danh sách tải sẵn: hỏi máy chủ khi đã gõ hai chữ. */
export const useLibs = (on: boolean, q: string) => useFound<SkillRow>(on && q.trim().length > 1, q,
  async (x) => (await get<{
  plugins: Lib[] }>(`/api/plugins?view=lite&q=${encodeURIComponent(x)}`)).plugins.filter(live).map(libRow));

/** Đăng nhập lại một connector ngay tại chỗ. open: mở trang Connectors (connector dùng khóa, hay trình duyệt chặn cửa
 *  sổ đăng nhập). Kết quả tới qua CONN_CHANGED. */
export async function signIn(c: ConnRow, say: (m: string) => void, open: () => void) {
  if (c.token) { open(); return; }
  try {
    const { authorizeUrl: u } = await json<{ authorizeUrl?: string }>(await fetch(`/api/connectors/${c.id}/connect`, {
      method: "POST", headers: { "content-type": "application/json" }, body: "{}" }));
    if (!u) { await loadConns(true); say(tf("Đã kết nối {name}", { name: c.label })); return; }
    // Địa chỉ do máy chủ của connector khai: javascript: mà mở được thì chạy mã với quyền của trang này.
    const { protocol } = new URL(u);
    if (protocol !== "https:" && !(protocol === "http:" && location.protocol === "http:"))
      throw new Error(tr("Connector đưa địa chỉ đăng nhập không an toàn nên không mở."));
    // Trong Synchro Desktop window.open trả về rỗng vì trang đăng nhập mở ở trình duyệt của máy.
    if (!window.open(u, "synchro-connector", "popup,width=560,height=720") && !desk()) open();
  } catch (e) {
    console.warn("[code-space] đăng nhập connector:", e);
    say((e as Error).message);
  }
}
