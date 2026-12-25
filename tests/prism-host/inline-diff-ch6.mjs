// Kiểm thử hành vi của diff trong lượt (Prism kênh 6: vendor/inline-diff/inline-diff-client.js), chạy y hệt trên /code
// của Levitate và trên replica gốc của upstream (tests/prism-host/run.mjs, PRISM_SUITE=diff, so phần `same`).
// Mỗi mục ứng với một bộ test upstream (inline-diff-ux, v107-channel6-inline-diff, r2-p0-fixes,
// v107-redteam-regressions) vốn dựng DOM giả rồi gọi thẳng mã kênh 6; ở đây là chính mã kênh 6 do daemon giao vào
// trang thật, bấm bằng chuột thật của Chrome (Input.*), đọc DOM mà kênh để lại.
// Dòng thử: trên replica là hai dòng Edited có sẵn (step-patch trong data-ag-diff-json, Prism không hỏi daemon); dòng
// tệp nhạy cảm trỏ vào .env của một kho git dựng trong thư mục tạm (replica không có dòng nào trỏ tệp thật). Trên /code
// là lượt sửa thật của agent (inline-diff-fixture.mjs), Prism hỏi daemon và daemon đọc trong workspace của phiên.
// Phần `same` không chứa chữ hiển thị hay nội dung dòng (hai bên khác ngôn ngữ, khác nguồn dòng), chỉ cấu trúc.
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { sleep } from "../prism-ref/lib.mjs";
import { PRISM_READY, settlePrism } from "../prism-ref/states.mjs";
import { adminId, buildRepo, levitateDiffSession, unfoldLastTurn } from "./inline-diff-fixture.mjs";

const J = JSON.stringify;
const BOX = ".ag-cs-inline-diff-box";
const PORTAL = "ag-prism-overlay-portal";
// Thông báo "tệp được quy tắc riêng tư bảo vệ" (inlineDiffSensitive) ở các ngôn ngữ hai trang có thể chạy.
const SENSITIVE_RE = /privacy rules|quy tắc riêng tư|隐私安全规则|隱私安全規則/;
const isReplica = (tab) => tab.ev("location.port === '3390'");

let replicaRepo = "";
/**
 * Đưa tab về trang có dòng diff và trả biểu thức của ba huy hiệu: { edit, edit2, sensitive }.
 * Replica: màn hội thoại mặc định (lượt giàu có hai dòng Edited). /code: phiên của inline-diff-fixture.mjs.
 */
export async function rows(tab) {
  if (await isReplica(tab)) {
    if (!(await tab.ev(`document.querySelectorAll('[data-testid="diff-line-count"]').length >= 2`))) {
      await tab.navigate("http://127.0.0.1:3390/?prism=1",
        `document.querySelectorAll('[data-testid="diff-line-count"]').length >= 2`, 60000);
      await tab.until(PRISM_READY, 60000);
      await settlePrism(tab);
      await tab.until("!!window.__agPrismInlineDiff", 60000);
    }
    if (!replicaRepo) {
      replicaRepo = buildRepo(mkdtempSync(path.join(os.tmpdir(), "prism-ch6-replica-")), { edited: true });
      const dir = replicaRepo;
      process.once("exit", () => rmSync(dir, { recursive: true, force: true }));
    }
    const all = `[...document.querySelectorAll('[data-testid="diff-line-count"]')]`;
    // Dòng thứ ba: bản sao dòng Edited thứ hai của replica, trỏ vào .env thật (Prism hỏi daemon upstream).
    await tab.ev(`(() => { if (document.querySelector('[data-prism-ch6-sensitive]')) return 1;
      const src = ${all}[1].closest('[data-testid="tool-call-row"]'), row = src.cloneNode(true);
      row.setAttribute('data-prism-ch6-sensitive', '1');
      row.querySelector('span.truncate').textContent = '.env';
      const b = row.querySelector('[data-testid="diff-line-count"]');
      b.setAttribute('data-ag-diff-json', ${J(J({ file: ".env", uri: pathToFileURL(path.join(replicaRepo, ".env"))
        .href, additions: 1, deletions: 1 }))});
      b.removeAttribute('data-ag-diff-chip');
      src.after(row); return 1; })()`);
    return { edit: `${all}[0]`, edit2: `${all}[1]`, sensitive: `${all}[2]` };
  }
  if (!tab.diffSession) tab.diffSession = await levitateDiffSession(tab, adminId());
  else if ((await tab.ev("location.href")) !== tab.diffSession.url) {
    await tab.navigate(tab.diffSession.url, `!!document.querySelector('.cs-turn')`, 120000);
    await settlePrism(tab);
  }
  await unfoldLastTurn(tab);
  const all = `[...[...document.querySelectorAll(".cs-turn")].at(-1)
    .querySelectorAll('[data-testid="diff-line-count"]')]`;
  return { edit: `${all}[0]`, edit2: `${all}[1]`, sensitive: `${all}[2]` };
}

const centerOf = (tab, expr, scroll = true) => tab.ev(`(() => { const e = ${expr}; if (!e) return null;
  if (${scroll}) e.scrollIntoView({ block: 'center' }); const b = e.getBoundingClientRect();
  return b.width && b.height ? [b.x + b.width / 2, b.y + b.height / 2] : null; })()`);
export async function press(tab, expr, { button = "left", modifiers = 0 } = {}) {
  // Trang còn đang cuộn hay đổi bố cục (replica tự cuộn xuống cuối) thì bấm trượt, và
  // Prism đóng menu khi trang cuộn: đợi huy hiệu đứng yên đã.
  let p = await centerOf(tab, expr);
  for (let i = 0, still = 0; i < 30 && still < 3; i++) {
    await sleep(120);
    const q = await centerOf(tab, expr, i > 0 && !still);
    still = p && q && Math.abs(p[0] - q[0]) < 1 && Math.abs(p[1] - q[1]) < 1 ? still + 1 : 0;
    p = q;
  }
  if (!p) throw new Error("không thấy huy hiệu");
  for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
    await tab.P("Input.dispatchMouseEvent", { type, x: p[0], y: p[1], button: type === "mouseMoved" ? "none" : button,
      buttons: type === "mousePressed" ? (button === "right" ? 2 : 1) : 0, clickCount: 1, modifiers });
  }
  await sleep(300);
}
/** Hộp diff đang mở ngay sau dòng của huy hiệu (Prism chèn hộp vào luồng hội thoại). */
const ROW = '[data-testid="tool-call-row"], [data-ag-tool-row="1"]';
const boxOf = (badge) => `(() => { const b = ${badge}; const row = b && b.closest(${J(ROW)});
  const boxes = [...document.querySelectorAll(${J(BOX)})];
  return boxes.find((x) => row && (row.nextElementSibling === x || row.parentElement?.nextElementSibling === x
    || x.previousElementSibling?.contains?.(b))) || boxes.find((x) => x.isConnected) || null; })()`;
export async function openBox(tab, badge) {
  await closeAll(tab);
  await press(tab, badge);
  const loaded = await tab.until(`(() => { const x = ${boxOf(badge)}; return !!x
    && !x.querySelector('.ag-cs-inline-diff-loading'); })()`, 15000);
  await sleep(400);
  return Boolean(loaded);
}
export async function closeAll(tab) {
  await tab.ev(`window.__agPrismInlineDiff?.closeMenuIfOpen?.()`);
  for (let i = 0; i < 4; i++) {
    const open = await tab.ev(`(() => { const x = document.querySelector(${J(BOX)}); if (!x) return null;
      const c = x.querySelector('[data-ag-diff-act="collapse"]'); c?.click(); return !!c; })()`);
    if (open === null) break;
    await sleep(300);
  }
}

const setting = (tab, key, value) => tab.ev(`window.__agPrismSetting(${J(J({ key, value }))})`);
const mounted = (tab) => tab.ev(`({ styles: document.querySelectorAll('#ag-prism-inline-diff-css').length,
  api: typeof window.__agPrismInlineDiff?.toggleInlineDiffPreview === 'function',
  boxes: document.querySelectorAll(${J(BOX)}).length })`);

export const DIFF_CHECKS = [
  {
    name: "bấm huy hiệu mở hộp diff; thanh trên cố định nằm ngoài thân cuộn, nút căn phải không đè chữ",
    upstream: "inline-diff-ux",
    async run(tab) {
      const r = await rows(tab);
      const opened = await openBox(tab, r.edit);
      const m = await tab.ev(`(() => { const x = ${boxOf(r.edit)}; if (!x) return null;
        const top = x.querySelector('.ag-cs-inline-diff-top'), body = x.querySelector('.ag-cs-inline-diff-body');
        const acts = x.querySelector('.ag-cs-inline-diff-float-acts');
        const note = x.querySelector('.ag-cs-inline-diff-note');
        const tb = top?.getBoundingClientRect(), bb = body?.getBoundingClientRect(), ab = acts?.getBoundingClientRect();
        const nb = note?.getBoundingClientRect();
        return { top: !!top, body: !!body, topOutsideBody: !!top && !!body && !body.contains(top),
          topAboveBody: !!tb && !!bb && tb.bottom <= bb.top + 0.5,
          actsInTop: !!acts && !!top && top.contains(acts), actsRight: !!ab && !!tb && tb.right - ab.right < 16,
          noteClear: !nb || !ab || nb.right <= ab.left + 0.5,
          bodyScrolls: !!body && ['auto', 'scroll'].includes(getComputedStyle(body).overflowY),
          actions: [...x.querySelectorAll('[data-ag-diff-act]')].map((b) => b.getAttribute('data-ag-diff-act')),
        }; })()`);
      return { ok: opened && !!m?.topOutsideBody && m.topAboveBody && m.actsInTop && m.actsRight && m.noteClear,
        same: m, opened };
    },
  },
  {
    name: "số dòng tăng dần trong hộp, không đảo khối",
    upstream: "inline-diff-ux",
    async run(tab) {
      const r = await rows(tab);
      await openBox(tab, r.edit);
      const m = await tab.ev(`(() => { const x = ${boxOf(r.edit)}; if (!x) return null;
        // Dòng xóa mang số dòng cũ, dòng thêm / ngữ cảnh mang số dòng mới: mỗi dãy phải tăng dần theo thứ tự hiện.
        const rs = [...x.querySelectorAll('.ag-cs-inline-diff-line:not(.is-hunk)')].map((e) => ({
          n: Number(e.querySelector('.ag-cs-inline-diff-ln')?.textContent.trim()),
          s: e.classList.contains('is-del') ? '-' : e.classList.contains('is-add') ? '+' : ' ' }))
          .filter((r) => Number.isFinite(r.n) && r.n > 0);
        const up = (a) => a.every((v, i) => !i || v >= a[i - 1]);
        const ascending = up(rs.filter((r) => r.s !== '-').map((r) => r.n)) && up(rs.filter((r) => r.s === '-')
          .map((r) => r.n));
        return { rows: rs.length, ascending, hasAdd: rs.some((r) => r.s === '+'), hasDel: rs.some((r) => r.s === '-') };
      })()`);
      return { ok: !!m && m.rows > 0 && m.ascending && m.hasAdd && m.hasDel,
        same: m && { ascending: m.ascending, hasAdd: m.hasAdd, hasDel: m.hasDel }, rows: m?.rows };
    },
  },
  {
    name: "#ag-prism-overlay-portal tạo khi cần, dùng lại, contain:layout style; bấm lại thì thu hộp",
    upstream: "inline-diff-ux",
    async run(tab) {
      const r = await rows(tab);
      await openBox(tab, r.edit);
      await press(tab, r.edit, { button: "right" });
      const a = await tab.ev(`(() => { const p = document.getElementById(${J(PORTAL)});
        return { n: document.querySelectorAll('#${PORTAL}').length, contain: p?.style.contain || '',
          fixed: p ? getComputedStyle(p).position : '',
          menuInPortal: !!p?.querySelector('.ag-cs-diff-ctx-menu') }; })()`);
      await tab.key("Escape", "Escape", 27);
      await sleep(300);
      await press(tab, r.edit, { button: "right" });
      const again = await tab.ev(`document.querySelectorAll('#${PORTAL}').length`);
      await tab.key("Escape", "Escape", 27);
      await sleep(300);
      await press(tab, r.edit);
      const gone = Boolean(await tab.until(`!${boxOf(r.edit)}`, 5000));
      const m = { portals: a.n, reused: again === 1, contain: a.contain, fixed: a.fixed, menuInPortal: a.menuInPortal,
        collapsedByBadge: gone };
      return { ok: a.n === 1 && again === 1 && a.contain.includes("layout") && a.menuInPortal && gone, same: m };
    },
  },
  {
    // Dòng trỏ tệp thật (có đường dẫn) ở cả hai bên: menu có thêm "Sao chép đường dẫn tệp". Hai dòng Edited của replica
    // chỉ mang step-patch, không đường dẫn, nên menu của chúng chỉ có hai mục.
    name: "chuột phải: menu riêng 3 mục, chỉ một menu, Esc đóng; Shift+chuột phải để menu gốc",
    upstream: "v107-redteam-regressions",
    async run(tab) {
      const r = await rows(tab);
      await closeAll(tab);
      // Prism đóng menu khi trang cuộn; replica còn tự cuộn một nhịp sau khi hộp diff trước vừa đóng thì menu mất
      // ngay. Bấm lại như người dùng, và ghi số lần bấm vào báo cáo.
      let tries = 0, shown = false;
      while (!shown && tries < 3) {
        tries++;
        await press(tab, r.sensitive, { button: "right" });
        shown = Boolean(await tab.until("!!document.querySelector('.ag-cs-diff-ctx-menu')", 1500));
      }
      const m = await tab.ev(`(() => { const menus = [...document.querySelectorAll('.ag-cs-diff-ctx-menu')];
        const v = menus.filter((x) => x.getBoundingClientRect().width > 0);
        return { menus: v.length, role: v[0]?.getAttribute('role') || '',
          items: v[0] ? v[0].querySelectorAll('[role="menuitem"]').length : 0 }; })()`);
      await tab.key("Escape", "Escape", 27);
      await sleep(300);
      m.closedByEsc = await tab.ev(`!document.querySelector('.ag-cs-diff-ctx-menu')`);
      await press(tab, r.sensitive, { button: "right", modifiers: 8 });
      m.shiftNative = await tab.ev(`!document.querySelector('.ag-cs-diff-ctx-menu')`);
      await tab.key("Escape", "Escape", 27);
      return { ok: m.menus === 1 && m.role === "menu" && m.items === 3 && m.closedByEsc && m.shiftNative, same: m,
        info: [`số lần bấm chuột phải: ${tries}`] };
    },
  },
  {
    name: "tệp nhạy cảm: hộp báo quy tắc riêng tư, không hiện dòng nào, không có nội dung tệp",
    upstream: "r2-p0-fixes",
    async run(tab) {
      const r = await rows(tab);
      const opened = await openBox(tab, r.sensitive);
      const m = await tab.ev(`(() => { const x = ${boxOf(r.sensitive)}; if (!x) return null;
        return { text: x.textContent, lines: x.querySelectorAll('.ag-cs-inline-diff-ln').length,
          empty: !!x.querySelector('.ag-cs-inline-diff-empty') }; })()`);
      await closeAll(tab);
      const msg = SENSITIVE_RE.test(m?.text ?? "");
      const leak = /API_KEY|dev-placeholder/.test(m?.text ?? "");
      return { ok: opened && msg && m.lines === 0 && !leak,
        same: m && { privacyMessage: msg, lines: m.lines, empty: m.empty, leak }, text: m?.text?.slice(0, 160) };
    },
  },
  {
    name: "kênh 6 gắn đúng một lần; tắt diff trong lượt thì gỡ sạch (CSS, hộp, API), bật lại thì gắn lại",
    upstream: "v107-channel6-inline-diff",
    async run(tab) {
      const r = await rows(tab);
      const first = await mounted(tab);
      await openBox(tab, r.edit);
      await setting(tab, "inlineDiff", "off");
      const offOk = Boolean(await tab.until(`!document.getElementById('ag-prism-inline-diff-css')
        && !document.querySelector(${J(BOX)})`, 20000));
      const off = await mounted(tab);
      await setting(tab, "inlineDiff", "on");
      const onOk = Boolean(await tab.until(`!!document.getElementById('ag-prism-inline-diff-css')
        && typeof window.__agPrismInlineDiff?.toggleInlineDiffPreview === 'function'`, 30000));
      const on = await mounted(tab);
      const reopened = await openBox(tab, r.edit);
      await closeAll(tab);
      const m = { first, off, on, reopened };
      return { ok: first.styles === 1 && first.api && offOk && off.styles === 0 && off.boxes === 0 && onOk
        && on.styles === 1 && reopened, same: m };
    },
  },
  {
    name: "hộp diff và menu mang dấu không dịch, để bộ dịch giao diện chủ nhà bỏ qua",
    upstream: "w5-diff-and-i112",
    async run(tab) {
      const r = await rows(tab);
      await openBox(tab, r.edit);
      const marks = `(e) => !!e && e.getAttribute('translate') === 'no' && e.getAttribute('data-ag-no-i18n') === ''
        && e.getAttribute('data-ag-owned') === '1'`;
      const box = await tab.ev(`(${marks})(${boxOf(r.edit)})`);
      await press(tab, r.sensitive, { button: "right" });
      const menu = await tab.ev(`(${marks})(document.querySelector('.ag-cs-diff-ctx-menu'))`);
      await tab.key("Escape", "Escape", 27);
      await closeAll(tab);
      return { ok: box && menu, same: { box, menu } };
    },
  },
  {
    name: "rê chuột qua các dòng: trình nghe pointerover của kênh 6 không gọi getComputedStyle/getBoundingClientRect",
    upstream: "inline-diff-ux",
    async run(tab) {
      const r = await rows(tab);
      await closeAll(tab);
      await tab.ev(`(() => { const w = window; if (w.__ch6Probe) return;
        const inPtr = () => /onPtrOver|prefetch/i.test(new Error().stack || '');
        const gcs = w.getComputedStyle, gb = Element.prototype.getBoundingClientRect;
        w.__ch6Probe = { gcs: 0, gbcr: 0, restore() {
          w.getComputedStyle = gcs; Element.prototype.getBoundingClientRect = gb; delete w.__ch6Probe; } };
        w.getComputedStyle = function (...a) { if (inPtr()) w.__ch6Probe.gcs++; return gcs.apply(this, a); };
        Element.prototype.getBoundingClientRect = function () {
          if (inPtr()) w.__ch6Probe.gbcr++; return gb.call(this); };
      })()`);
      const pts = [];
      for (const k of ["edit", "edit2", "sensitive"]) pts.push(await centerOf(tab, r[k]));
      for (const p of pts.filter(Boolean)) {
        for (let dx = -60; dx <= 0; dx += 20) {
          await tab.P("Input.dispatchMouseEvent", { type: "mouseMoved", x: p[0] + dx, y: p[1], button: "none" });
          await sleep(40);
        }
      }
      await sleep(400);
      const m = await tab.ev(`(() => { const p = window.__ch6Probe; const v = { gcs: p.gcs, gbcr: p.gbcr }; p.restore();
        return v; })()`);
      await tab.P("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1430, y: 890, button: "none" });
      return { ok: m.gcs === 0 && m.gbcr === 0, same: m };
    },
  },
];
