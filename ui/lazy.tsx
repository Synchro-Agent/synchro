"use client";
// Tải chậm các phần không phải chat (Code, Speech, Bộ não, Kho kỹ năng, Cài đặt…): trang đầu chỉ tải phần chat, mở mục nào mới tải mục đó.
import { lazy, Suspense, useState, type ComponentType } from "react";
import { tr } from "./i18n";
import { backOnline, reachable, useOffline } from "./online";
import { Spinner } from "./spinner";

export function ViewLoading() {
  const off = useOffline();
  return <div className="view-load" role="status" aria-label={off ? undefined : tr("Đang tải")}>
    {off ? <p style={{ margin: 0, padding: "0 20px", textAlign: "center", fontSize: "var(--fs-2)" }}>
      {tr("Đang mất mạng. Phần này tự mở khi có mạng lại.")}</p>
      : <Spinner className="art-spin" />}</div>;
}

// Sau một lần phát hành, tab đang mở có thể đòi tệp cũ đã bị xóa: tải lại trang một lần là có bản mới (bản nháp, lượt đang chạy đều được giữ).
function reloadOnce(e: unknown): never {
  // Mất mạng thì tải lại chỉ ra trang lỗi của trình duyệt. Lần mở sau tự xin lại tệp.
  if (navigator.onLine === false) throw e;
  let again = false;
  try { again = Date.now() - Number(sessionStorage.getItem("chunk-reload") ?? 0) < 60_000; if (!again) sessionStorage.setItem("chunk-reload", String(Date.now())); } catch {}
  if (!again) location.reload();
  throw e;
}

// Next báo tệp CSS của phần tải chậm là xong ngay khi vừa xin, nên màn vẽ ra khi chưa có kiểu rồi nhảy chỗ (Cài đặt → Bộ
// não xô xuống 289px). Tự gắn thẻ <link> và chỉ báo xong khi nó đã tải; thẻ mang data-precedence và đứng sau thẻ "next"
// cuối cùng, đúng chỗ React sẽ đặt, nên thứ tự ưu tiên giữa các tệp CSS không đổi và React nhận lại được thẻ này.
const styles = new Map<string, Promise<void>>();
function styleReady(href: string): Promise<void> {
  const had = styles.get(href);
  if (had) return had;
  const p = new Promise<void>((ok, bad) => {
    const links = [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"][data-precedence="next"]')];
    const old = links.find((l) => l.getAttribute("href")?.split("?")[0] === href);
    if (old?.sheet) return ok();
    const l = old ?? document.createElement("link");
    l.addEventListener("load", () => ok());
    l.addEventListener("error", () => { styles.delete(href); l.remove(); bad(new Error(`stylesheet: ${href}`)); });
    if (old) return;
    l.rel = "stylesheet"; l.href = href; l.dataset.precedence = "next";
    const last = links.at(-1);
    if (last) last.after(l); else document.head.append(l);
  });
  styles.set(href, p);
  return p;
}
if (typeof document !== "undefined") globalThis._N_E_STYLE_LOAD = styleReady;

// Phần chưa tải mà mất mạng: tải lại trang lúc này là mất cả trang (trình duyệt hiện trang báo lỗi của nó). Chờ tới được
// Synchro rồi tải lại đúng phần đó; chỉ khi máy chủ trả lời mà tệp vẫn không có mới là tab của bản cũ.
async function loadPart<T>(load: () => Promise<T>): Promise<T> {
  for (;;) {
    try { return await load(); }
    catch (e) {
      if (await reachable()) return reloadOnce(e);
      console.warn("[lazy] mất mạng khi đang tải một phần của trang, chờ có mạng", e);
      await backOnline(reachable);
    }
  }
}

/** Thành phần tải chậm. fallback: hiện trong lúc tải (null: không hiện gì, dùng cho hộp thoại và phần phụ; hàm: khung chờ dựng theo props,
 *  như khung artifact đã biết tên). preload: tải trước khi rê chuột vào nút mở. */
export function lazyView<P extends object>(load: () => Promise<ComponentType<P>>, fallback: React.ReactNode | ((p: P) => React.ReactNode) = <ViewLoading />) {
  let p: Promise<{ default: ComponentType<P> }> | null = null;
  let ready: ComponentType<P> | null = null;
  const get = () => (p ??= loadPart(load).then((c) => { ready = c; return { default: c }; }).catch((e) => { p = null; throw e; }));
  const L = lazy(get) as unknown as ComponentType<P>;
  const C = (props: P) => {
    // React.lazy luôn hiện khung chờ ở lần vẽ đầu dù tệp đã tải xong (menu con của hãng từng trống ở lần bấm đầu).
    // Tệp có sẵn thì vẽ thẳng; chọn một lần lúc gắn vào trang để thành phần không bị gắn lại giữa chừng.
    const [Now] = useState<ComponentType<P>>(() => ready ?? L);
    return <Suspense fallback={typeof fallback === "function" ? fallback(props) : fallback}><Now {...props} /></Suspense>;
  };
  C.preload = () => { void get().catch(() => {}); };
  return C;
}
