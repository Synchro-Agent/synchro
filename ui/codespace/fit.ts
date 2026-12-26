"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Đo chỗ thật của những hàng không biết trước nội dung dài bao nhiêu: thanh dưới ô soạn, nhóm nút phân đoạn xuống dòng,
// hàng gợi ý ở màn phiên mới. CSS theo bậc cỡ không đủ: tên model, số đo của Prism và ngôn ngữ đều đổi độ dài.
import { useEffect, useLayoutEffect, type RefObject } from "react";

// Thứ tự nhường chỗ của thanh dưới ô soạn, bậc sau gồm cả bậc trước: 1 hai vòng số đo, 2 tên chế độ, rồi mức của model
// (vẫn đọc và đổi được trong bảng model), 3 tên quyền: người dùng cần thấy agent đang được tự làm tới đâu. Vẫn thiếu
// thì 4: cả tên model, còn biểu tượng hãng, đúng cách Prism thu khi thanh hẹp.
const STEPS: [number, boolean][] = [[0, false], [1, false], [2, false], [2, true], [3, false], [3, true]];

/** Thanh dưới ô soạn: chọn bậc nhường nhỏ nhất mà tên model hiện trọn. Bậc nào bỏ mức của model thì
 *  ghi data-name-only. Bậc ghi ở data-yield của ô phải, structure.css ẩn theo đó.
 *  Prism tự thu tên model khi thanh hẹp hơn 440px; lúc đó chỉ cần nút model không bị ép. */
export function useFootFit(foot: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const f = foot.current;
    const left = f?.querySelector<HTMLElement>(".cs-foot-l"), right = f?.querySelector<HTMLElement>(".cs-foot-r");
    if (!f || !left || !right) return;
    const set = (n: number, nameOnly: boolean) => {
      right.dataset.yield = String(n);
      right.toggleAttribute("data-name-only", nameOnly);
      const trig = left.querySelector(".cs-mtrig");
      // Còn khoảng trống sau nút model nghĩa là không gì bị ép: chữ trong nút đang ở đúng độ dài của nó.
      return !trig || left.getBoundingClientRect().right - trig.getBoundingClientRect().right > 0.5;
    };
    const fit = () => {
      if (!f.clientWidth) return;
      for (const [n, nameOnly] of STEPS) if (set(n, nameOnly)) return;
      set(4, false);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(f);
    // Cụm số đo do Prism chèn vào sau: theo dõi cỡ của nó từ lúc nó có mặt.
    const watch = () => { for (const x of f.children) if (x !== left && x !== right) ro.observe(x); };
    watch();
    const mo = new MutationObserver(() => { watch(); fit(); });
    mo.observe(f, { childList: true, subtree: true, characterData: true, attributes: true,
      attributeFilter: ["data-t", "hidden"] });
    let live = true;
    void document.fonts?.ready.then(() => { if (live) fit(); });
    return () => { live = false; ro.disconnect(); mo.disconnect(); };
  }, [foot]);
}

/** Nhóm nút phân đoạn xuống dòng: đánh dấu nút đứng đầu mỗi dòng sau. Prism vẽ vạch ngăn trước mọi nút trừ nút đầu
 *  nhóm, nên ở đầu dòng vạch đó không ngăn gì cả. */
export function useRowStarts(group: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const g = group.current;
    if (!g) return;
    const mark = () => {
      let top = NaN;
      for (const b of g.children as HTMLCollectionOf<HTMLElement>) {
        b.toggleAttribute("data-row-start", !Number.isNaN(top) && b.offsetTop > top + 4);
        top = b.offsetTop;
      }
    };
    mark();
    const ro = new ResizeObserver(mark);
    ro.observe(g);
    return () => ro.disconnect();
  }, [group]);
}

/** Hàng gợi ý chỉ hiện khi nằm trọn trong khung: màn thấp thì ô soạn dính đáy, một mẩu gợi ý ló ra dưới nó trông như bị
 *  cắt. Cuộn tới, hay đi tới bằng phím Tab, thì hàng hiện ra. */
export function useWholeOnly(row: RefObject<HTMLElement | null>, on: boolean) {
  useEffect(() => {
    const el = row.current;
    if (!on || !el) return;
    const io = new IntersectionObserver(([e]) => el.toggleAttribute("data-cut", e.intersectionRatio < 0.98),
      { threshold: [0, 0.5, 0.98] });
    io.observe(el);
    return () => io.disconnect();
  }, [row, on]);
}

/** Màn phiên mới: ô soạn dính đáy khung nên khi nó cao lên (gõ nhiều dòng, dán log) hay khung thấp, nó phủ lên cuối thẻ
 *  Home Studio, cùng dải linh vật đứng trên mép ô. Trang cuộn theo đúng phần thiếu để ô soạn đứng ở chỗ tự nhiên của
 *  nó, dưới thẻ. Người dùng tự cuộn thì thôi, tới khi ô soạn cao thêm. */
export function useHomeClear(home: RefObject<HTMLElement | null>, on: boolean) {
  useLayoutEffect(() => {
    const h = home.current;
    const box = h?.querySelector<HTMLElement>(".cs-composer"), hello = h?.querySelector<HTMLElement>(".cs-hello");
    const next = box?.nextElementSibling;
    if (!on || !h || !box || !hello || !next) return;
    const words = document.createRange();
    const title = hello.querySelector("h1")?.lastChild, mark = hello.querySelector(".home-greeting-mark");
    if (title) words.selectNode(title);
    const greet = [mark, title && words].filter((x) => !!x);
    let last = h.scrollTop, tall = box.offsetHeight, held = false;
    // Chỗ tự nhiên của ô soạn suy từ phần đứng ngay sau nó: phần đó không dính nên luôn nằm đúng dòng chảy của trang.
    const need = () => {
      const b = getComputedStyle(box), c = getComputedStyle(h);
      const gap = parseFloat(b.marginBottom) + (parseFloat(c.rowGap) || 0);
      const end = next.getBoundingClientRect().top - gap - h.getBoundingClientRect().top + h.scrollTop;
      const floor = h.clientHeight - parseFloat(c.paddingBottom) - (parseFloat(b.bottom) || 0);
      const to = Math.max(0, Math.ceil(end - floor));
      // Mép trên không cắt ngang dấu hay chữ lời chào: chạm vào phần nào thì cuộn qua hết phần đó.
      const zero = h.getBoundingClientRect().top - h.scrollTop;
      for (const b of greet) {
        const r = b.getBoundingClientRect(), top = r.top - zero, bottom = r.bottom - zero;
        if (to > top + 5 && to < bottom) return Math.ceil(bottom);
      }
      return to;
    };
    const fit = (grew: boolean) => {
      const to = need();
      if (Math.abs(h.scrollTop - last) > 1 && !(grew && to > h.scrollTop)) return;
      h.scrollTop = to;
      last = h.scrollTop;
    };
    const frame = new ResizeObserver(() => {
      const now = box.offsetHeight, grew = now > tall;
      tall = now;
      fit(grew);
    });
    frame.observe(box);
    frame.observe(h);
    // Thẻ Home Studio do Prism chèn vào sau. Người dùng tự mở rộng thẻ hay đổi thẻ con thì trang đứng yên: nút vừa bấm
    // không được chạy khỏi con trỏ.
    const card = new ResizeObserver(() => { if (!held) fit(false); });
    card.observe(hello);
    // Khay bàn phím 3D của Prism mở ở cuối cột và cao dần lên: cột cuộn theo để thấy trọn khay cùng ô soạn. Khay đóng
    // thì cột về chỗ cũ.
    const DRAWER = "#ag-prism-periodic-picker-root";
    let back = 0;
    const drawer = new ResizeObserver(() => { h.scrollTop = h.scrollHeight; });
    const kids = new MutationObserver((ms) => {
      for (const m of ms) {
        for (const n of m.addedNodes) if (n instanceof HTMLElement && n.matches(DRAWER)) {
          back = h.scrollTop;
          drawer.observe(n);
        }
        for (const n of m.removedNodes) if (n instanceof HTMLElement && n.matches(DRAWER)) {
          drawer.unobserve(n);
          h.scrollTop = back;
          last = h.scrollTop;
        }
      }
    });
    kids.observe(h, { childList: true });
    const hold = () => { held = true; };
    hello.addEventListener("pointerdown", hold);
    hello.addEventListener("keydown", hold);
    return () => {
      frame.disconnect(); card.disconnect(); drawer.disconnect(); kids.disconnect();
      hello.removeEventListener("pointerdown", hold); hello.removeEventListener("keydown", hold);
    };
  }, [home, on]);
}
