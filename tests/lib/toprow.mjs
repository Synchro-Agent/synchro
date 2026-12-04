// Đo hàng đầu trang bằng khung thật của từng nút (tests/ui/toprow.mjs trong Chrome, desktop/test/shell/web.e2e.mjs
// trong app thật). Số đo của app: shared/desktop/toprow.ts.

// shared/desktop/toprow.ts: hàng 52px, đèn 14px cách nhau 23px bắt đầu ở (16, 19), cột thanh điều hướng 92px.
export const ROW = 52;
export const LIGHTS = { x: 16, y: 19, w: 14 + 2 * 23, h: 14 };
export const RAIL_W = 92;
export const INSET = 16;
// Khung kính của thanh điều hướng (synchro-ds.css): viên thuốc rộng 74px; logo 36px nằm đúng tâm đầu tròn, cách mép
// trên khung 74 / 2 − 18 = 19px. Web: cột rộng 86px, khung cách mép cửa sổ 6px.
export const FRAME = 74, LOGO_IN = FRAME / 2 - 18, WEB_RAIL_W = FRAME + 12;
export const near = (a, b, tol = 1) => Math.abs(a - b) <= tol;

// Biểu thức chạy trong trang: khung của logo, bảng đoạn chat, các nút của hàng đầu (Lùi / Tới, thanh trên, thanh
// công cụ khung).
export const MEASURE = `(() => {
  const vis = (el) => {
    if (!el) return false;
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none"
      && Number(cs.opacity) > 0.05 && r.right > 0 && r.left < innerWidth;
  };
  // Khung artifact mở bên phải: hàng đầu của trang kết thúc ở mép trái khung, lề phải đo từ đó.
  const art = document.querySelector(".main.has-art .art-panel");
  const edge = art && vis(art) ? art.getBoundingClientRect().left : innerWidth;
  const box = (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2,
      right: edge - r.right, name: el.getAttribute("aria-label") || el.className || el.tagName };
  };
  const html = document.documentElement;
  const rowSel = ".deskrow .dr-btn, .main>.topbar :is(button,.btn), :is(.cv-bar,.sp-bar,.bw-top) button";
  const rowEls = [...document.querySelectorAll(rowSel)].filter((b) => vis(b) && !b.closest(".menu"));
  const row = rowEls.map(box);
  // Nút icon của hàng: cỡ (mọi nút icon cùng cỡ) và hình (không hai nút cùng một hình, ví dụ hai nút Terminal).
  const icons = rowEls.filter((b) => b.classList.contains("icon-btn")).map((b) => ({ ...box(b),
    svg: b.querySelector("svg")?.innerHTML ?? "" }));
  const seen = new Map();
  const dups = [];
  for (const b of icons) {
    if (!b.svg) continue;
    if (seen.has(b.svg)) dups.push([seen.get(b.svg), b.name]);
    else seen.set(b.svg, b.name);
  }
  // Đầu khung artifact / tệp / trình duyệt đang mở: nằm trên cùng hàng với thanh trên.
  const headEl = [...document.querySelectorAll(".main .art-head, .main .sk-art-head, .main .brw-panel .bh-h")]
    .find(vis);
  // Đầu khung hẹp xuống hai dòng (tên ở trên, Xem trước / Mã và các nút ở dưới): chỉ nút của dòng đầu nằm trên hàng.
  const headTop = headEl ? headEl.getBoundingClientRect().top : 0;
  const head = headEl ? [...headEl.querySelectorAll("button")].filter(vis).map(box).filter((b) => b.y < headTop + 40)
    : [];
  // Lỗi của Next khi chạy dev (huy hiệu "N Issue" trong nextjs-portal): trang có lỗi lúc chạy.
  const portal = document.querySelector("nextjs-portal")?.shadowRoot?.textContent ?? "";
  const issues = /\d+\s*Issues?/.test(portal) ? portal.slice(0, 160) : "";
  const logo = document.querySelector(".rail-mark");
  const rail = document.querySelector(".rail");
  const side = document.querySelector(".shell-side:not(.closed) .sidebar");
  const toggles = [...document.querySelectorAll(".rail-mark, .side-toggle, [aria-label*='bảng đoạn chat'],"
    + " [aria-label*='chat list' i], [aria-label*='thanh bên'], [aria-label*='sidebar' i]")].filter(vis);
  const strip = document.querySelector(".deskrow");
  const L = ${JSON.stringify(LIGHTS)};
  const hit = (b) => b.x < L.x + L.w + 2 && b.x + b.w > L.x - 2 && b.y < L.y + L.h + 2 && b.y + b.h > L.y - 2;
  const under = [...document.querySelectorAll("button, a, input, textarea, svg, img, h1, h2, h3, p, span, b, .sidebar,"
    + " .side-top, .topbar .left > *, .modal, .art-head-t, .auth-head")].filter(vis).map(box).filter(hit)
    .map((b) => String(b.name).slice(0, 60));
  // Lùi / Tới của app (khi có): không gì khác của trang được nằm dưới hai nút này.
  const navEl = [...document.querySelectorAll(".deskrow .dr-btn")].filter(vis);
  const nav = navEl.map(box);
  const overNav = nav.length ? [...document.querySelectorAll("button, a, input, svg, img, h1, h2, b, .art-head-t,"
    + " .auth-head")].filter((el) => vis(el) && !el.closest(".deskrow")).map(box).filter((b) => nav.some((n) =>
      b.x < n.x + n.w - 1 && b.x + b.w > n.x + 1 && b.y < n.y + n.h - 1 && b.y + b.h > n.y + 1))
    .map((b) => String(b.name).slice(0, 60)) : [];
  return {
    desk: html.hasAttribute("data-desktop"), full: html.hasAttribute("data-fullscreen"), w: innerWidth,
    row, logo: vis(logo) ? box(logo) : null, rail: vis(rail) ? box(rail) : null, side: vis(side) ? box(side) : null,
    toggles: toggles.length, toggleNames: toggles.map((t) => t.getAttribute("aria-label") || t.className),
    strip: vis(strip) ? { ...box(strip), region: getComputedStyle(strip).getPropertyValue("-webkit-app-region")
      || getComputedStyle(strip).getPropertyValue("app-region") } : null,
    under, overNav, topbar: vis(document.querySelector(".main>.topbar")), icons, dups, head, issues,
  };
})()`;

/**
 * Kiểm một lần đo, báo từng điều qua ok(điều kiện, tên, chi tiết). mode: "web" | "desk" | "full" (desktop toàn màn
 * hình: như web). narrow: cửa sổ ≤ 760px, thanh điều hướng nằm trong ngăn kéo.
 */
export function rowCheck(m, tag, mode, ok, { narrow = false } = {}) {
  const desk = mode === "desk";
  ok(m.toggles === 1, `${tag}: đúng một nút mở bảng đoạn chat`, m.toggleNames);
  if (!m.row.length) return ok(false, `${tag}: hàng đầu có nút`, m);
  const centre = desk ? ROW / 2 : (m.logo && !narrow ? m.logo.cy : m.row[0].cy);
  const off = m.row.filter((b) => !near(b.cy, centre));
  ok(!off.length, `${tag}: ${m.row.length} nút cùng tâm ${centre}`, off);
  const last = Math.min(...m.row.map((b) => b.right));
  ok(near(last, INSET), `${tag}: nút cuối cách mép phải ${INSET}px (${last})`);
  iconCheck(m, tag, ok);
  ok(!m.issues, `${tag}: không có lỗi Next lúc chạy`, m.issues);
  if (m.head.length) {
    const offHead = m.head.filter((b) => !near(b.cy, centre));
    ok(!offHead.length, `${tag}: nút đầu khung cùng tâm ${centre}`, offHead);
  }
  if (desk) {
    ok(m.strip && m.strip.y === 0 && m.strip.h === ROW && m.strip.w === m.w, `${tag}: dải hàng trên cùng ${ROW}px`,
      m.strip);
    if (m.strip?.region) ok(m.strip.region === "drag", `${tag}: dải là vùng kéo cửa sổ`, m.strip.region);
    ok(!m.under.length, `${tag}: không gì nằm dưới đèn giao thông`, m.under);
    ok(!m.overNav.length, `${tag}: không gì của trang nằm dưới Lùi / Tới`, m.overNav);
    const back = m.row.find((b) => /Quay lại|Back/.test(b.name));
    ok(back && near(back.x, RAIL_W), `${tag}: Lùi bắt đầu đúng mép trái bảng đoạn chat (${back?.x})`);
    if (!narrow) {
      ok(m.rail && m.rail.w === RAIL_W && near(m.rail.cx, LIGHTS.x + LIGHTS.w / 2), `${tag}: tâm cột = tâm nhóm đèn`,
        m.rail);
      ok(m.logo && near(m.logo.y, ROW + LOGO_IN),
        `${tag}: khung bắt đầu ngay dưới hàng, logo giữa đầu tròn (${m.logo?.y})`);
    }
    // Nút đầu của thanh trên không đè lên Lùi / Tới khi nó ở ngay cạnh đèn.
    const fwd = m.row.find((b) => /Tiến tới|Forward/.test(b.name));
    const page = m.row.filter((b) => !/Quay lại|Back|Tiến tới|Forward/.test(b.name));
    const clash = page.filter((b) => fwd && b.x < fwd.x + fwd.w + 6 - 0.5 && b.x + b.w > back.x);
    ok(!clash.length, `${tag}: nút của trang không chồng lên Lùi / Tới`, clash);
  } else {
    ok(!m.strip, `${tag}: không có dải hàng của app`);
    if (!narrow) {
      ok(m.logo && near(m.logo.x, (WEB_RAIL_W - FRAME) / 2 + LOGO_IN),
        `${tag}: logo giữa đầu tròn của khung (${m.logo?.x})`);
      ok(m.rail && m.rail.w === WEB_RAIL_W, `${tag}: cột thanh điều hướng ${WEB_RAIL_W}px như web`, m.rail);
    }
  }
  if (m.side && m.logo && !narrow) {
    ok(near(m.side.y, m.logo.y - LOGO_IN), `${tag}: bảng đoạn chat và khung cùng mép trên`, [m.side.y, m.logo.y]);
  }
}


/** Mọi nút icon của hàng cùng cỡ, không hai nút cùng một hình (hai nút Terminal, hai nút thư mục cạnh nhau). */
export function iconCheck(m, tag, ok) {
  const w = m.icons[0]?.w, h = m.icons[0]?.h;
  const odd = m.icons.filter((b) => Math.abs(b.w - w) > 0.5 || Math.abs(b.h - h) > 0.5);
  ok(!odd.length, `${tag}: ${m.icons.length} nút icon cùng cỡ ${w}×${h}`, odd.map((b) => [b.name, b.w, b.h]));
  ok(!m.dups.length, `${tag}: không hai nút cùng một hình`, m.dups);
}
