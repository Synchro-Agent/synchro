// Hộp thoại Đưa lên web, Chia sẻ phiên, hỏi xóa và khung Dữ liệu (thành phần thật) trên trang trắng có CSS của /code,
// gọi thẳng vào route thật của máy chủ trong cùng tiến trình (tests/lib/shiplab.mjs): bấm nút nào thì đúng việc đó xảy
// ra trên dự án mẫu thật, khung xem trước mở đúng trang đã gửi.
import { openLev, sleep } from "./levbundle.mjs";
import { openShip } from "./shiplab.mjs";

export { sleep };
const ENTRY = `
import { useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { I18n, useLangReady } from "./ui/i18n";
import { usePref } from "./ui/store";
import { ShipChip, ShipHost } from "./ui/codespace/ship/shiphost";
import { TurnShip } from "./ui/codespace/ship/turnship";
import { DeleteAsk } from "./ui/codespace/ship/deleteask";
import { DataPane } from "./ui/codespace/ship/datapane";
import { openShare, openShip } from "./ui/codespace/ship/open";
import { CodeShareView } from "./ui/codeshareview";
Object.assign(window, { openShip, openShare, said: [], seeded: [], panes: [], deleted: [] });
function App() {
  const [o, set] = useState({ sid: 1001, turn: [], view: "", folder: null });
  [, window.setLang] = usePref("uilang", "vi");
  // Vẽ lại khi từ điển mới về, như trang thật.
  useLangReady();
  // Vẽ xong ngay: đổi phiên đóng hộp thoại cũ, lệnh mở hộp thoại ngay sau đó không được bị đóng lây.
  window.put = (p) => flushSync(() => set((x) => ({ ...x, ...p })));
  const say = (m) => window.said.push(m);
  const c = { sid: o.sid, say, seed: (t) => window.seeded.push(t), folder: o.folder, desk: !!o.folder,
    openPane: (k, a) => window.panes.push([k, a]) };
  const steps = o.turn.map((path, i) => ({ k: "tool", id: "t" + i, name: "write_file", input: { path }, ok: true,
    done: true, diff: { path, add: 1, del: 0, patch: "" } }));
  if (o.view === "share") return <><I18n /><CodeShareView {...o.share} /></>;
  return <div className="cs-root" style={{ minHeight: "100vh" }}><I18n />
    <div style={{ display: "flex", gap: 8, padding: 16 }}><TurnShip n={{ id: 1, steps, done: true }} sid={o.sid} />
      <ShipChip c={c} /></div>
    <ShipHost c={c} />
    {o.view === "delete" && <DeleteAsk sid={o.sid} title="Trang quán" say={say}
      onCancel={() => window.put({ view: "" })}
      onOk={() => { window.deleted.push(o.sid); window.put({ view: "" }); }} />}
    {o.view === "data" && <div style={{ position: "fixed", inset: 0, left: o.left ?? 0, display: "flex",
      flexDirection: "column", background: "var(--background)" }}>
      <DataPane sid={o.sid} active say={say} c={c} hold={false} /></div>}
  </div>;
}
createRoot(document.getElementById("app")).render(<App />);
window.ready = true;`;

/** user: email của người đang mở trang. Trả thêm S (phòng thử), me. S.slow = "tables": lời gọi op đó về chậm, để thử
 *  người dùng đổi ý trong lúc chờ; S.late đếm số câu trả lời chậm đã về. */
export async function openShipPage({ port, user = "an@synchro.test" }) {
  const S = await openShip(), me = S.as(user);
  const page = await openLev(ENTRY, { port, name: "levship", css: ["ship", "ui/styles/codeshareview.css",
    "shared/datagrid/datagrid.css"],
    api: async (method, u, body) => {
      if (/^\/api\/apps\/[^/]+\/f\//.test(u.pathname)) {
        // Chính sách của tệp ghi đúng gốc của trang đang mở nó: phải là địa chỉ thật, không thì CSS của trang bị chặn.
        return S.raw(u.pathname, { host: await page.ev("location.host") });
      }
      const known = S.routes.includes(u.pathname);
      const late = S.slow && body?.op === S.slow;
      if (late) await sleep(1500);
      const r = known ? await S.answer(me.cookie, u.pathname + u.search, body, method) : undefined;
      if (late) S.late = (S.late ?? 0) + 1;
      return r;
    } });
  const id = (k, n = 0) => `document.querySelectorAll('[data-testid="${k}"]')[${n}]`;
  /** Chụp và soi một màn: không chữ nào tràn, không nút nào ra ngoài màn hình, không chữ bị cắt ngang. */
  const look = async (name, w, h, th, lang, world, ready) => {
    await page.t.size(w, h);
    await page.theme(th, world);
    await page.ev(`window.setLang("${lang}")`);
    await sleep(450);
    await ready?.();
    await page.t.shot(name);
    return page.ev(`(() => { const bad = [], W = innerWidth;
      const all = document.documentElement.scrollWidth;
      if (all > W) bad.push("trang cuộn ngang " + all);
      for (const e of document.querySelectorAll('[role="dialog"] *, .cv-page *, .cs-ship *, .dg *')) {
        const b = e.getBoundingClientRect(), s = getComputedStyle(e);
        if (!b.width || s.visibility === "hidden" || e.closest("svg,iframe,pre,.dg-grid")) continue;
        const name = (e.dataset.testid || e.className || e.tagName) + ": " + e.textContent.slice(0, 30);
        if (/^(BUTTON|A|INPUT|LABEL)$/.test(e.tagName) && (b.right > W + 1 || b.left < -1))
          bad.push("ngoài màn " + name);
        if (/^(BUTTON|A)$/.test(e.tagName) && e.innerText.trim() && e.scrollWidth > e.clientWidth + 1
          && s.textOverflow !== "ellipsis")
          bad.push("chữ tràn nút " + name);
      }
      return bad; })()`);
  };
  return { ...page, S, me, id, look };
}
