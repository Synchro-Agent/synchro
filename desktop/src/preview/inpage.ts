// Hàm chạy trong trang đang xem, ở thế giới tách riêng: mã của trang không thấy và không sửa được chúng. Mỗi hàm đứng
// một mình (được chuyển thành chữ rồi chạy trong trang), nên không dùng gì ở ngoài thân hàm.
export type Item = { kind: string; name: string; value?: string; x: number; y: number; off?: true };

export function outline(want: string | null): Item[] {
  const SEL = "a[href],button,input,select,textarea,summary,[role=button],[role=link],[role=tab],[role=menuitem],"
    + "[role=checkbox],[role=switch],[role=option],[contenteditable=true],[onclick]";
  const name = (e: HTMLElement) => (e.getAttribute("aria-label") || (e as HTMLInputElement).labels?.[0]?.innerText
    || e.innerText || e.getAttribute("placeholder") || e.getAttribute("title") || e.getAttribute("name")
    || e.querySelector("img")?.alt || "").replace(/\s+/g, " ").trim().slice(0, 100);
  const list: Item[] = [];
  let all = [...document.querySelectorAll<HTMLElement>(SEL)].filter((e) => e.checkVisibility());
  if (want !== null) {
    const w = want.toLowerCase();
    const hit = all.find((e) => name(e).toLowerCase() === w) ?? all.find((e) => name(e).toLowerCase().includes(w));
    hit?.scrollIntoView({ block: "center", behavior: "instant" });
    all = hit ? [hit] : [];
  }
  for (const e of all) {
    const b = e.getBoundingClientRect();
    if (!b.width || !b.height || b.bottom < 0 || b.right < 0 || b.top > innerHeight || b.left > innerWidth) continue;
    const i = e as HTMLInputElement;
    const kind = e.getAttribute("role") || (e.tagName === "INPUT" ? `input ${i.type}` : e.tagName.toLowerCase());
    const box = i.type === "checkbox" || i.type === "radio";
    const value = i.type === "password" ? undefined : box ? (i.checked ? "đang chọn" : "chưa chọn")
      : /^(?:INPUT|TEXTAREA|SELECT)$/.test(e.tagName) ? i.value.slice(0, 100) : undefined;
    list.push({ kind, name: name(e), ...(value ? { value } : {}), x: Math.round(b.left + b.width / 2),
      y: Math.round(b.top + b.height / 2), ...(i.disabled ? { off: true as const } : {}) });
    if (list.length >= 120) break;
  }
  return list;
}

/** Ô đang có con trỏ: mật khẩu thì model không được gõ. */
export function focused(): "text" | "password" | "none" {
  let e = document.activeElement;
  while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement;
  if (!e || e === document.body) return "none";
  if (e.tagName === "INPUT" && (e as HTMLInputElement).type === "password") return "password";
  return "text";
}

export const pageText = () => (document.body?.innerText ?? "").replace(/\n{3,}/g, "\n\n").slice(0, 12_000);
export const scrollBy = (y: number) => {
  // Trang hay cuộn trong một khối bên trong chứ không phải cả trang: cuộn khối nằm giữa màn hình.
  let e = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
  while (e && !(e.scrollHeight > e.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(e).overflowY)))
    e = e.parentElement;
  (e ?? window).scrollBy({ top: y, behavior: "instant" });
};
