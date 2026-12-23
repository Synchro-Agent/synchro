"use client";
// Tải chậm các phần không phải chat (Code, Speech, Bộ não, Kho kỹ năng, Cài đặt…): trang đầu chỉ tải phần chat, mở mục nào mới tải mục đó.
import { lazy, Suspense, useState, type ComponentType } from "react";
import { Spinner } from "./spinner";

export const ViewLoading = () => <div className="view-load" role="status" aria-label="Đang tải">
  <Spinner className="art-spin" /></div>;

// Sau một lần phát hành, tab đang mở có thể đòi tệp cũ đã bị xóa: tải lại trang một lần là có bản mới (bản nháp, lượt đang chạy đều được giữ).
function reloadOnce(e: unknown): never {
  let again = false;
  try { again = Date.now() - Number(sessionStorage.getItem("chunk-reload") ?? 0) < 60_000; if (!again) sessionStorage.setItem("chunk-reload", String(Date.now())); } catch {}
  if (!again) location.reload();
  throw e;
}

/** Thành phần tải chậm. fallback: hiện trong lúc tải (null: không hiện gì, dùng cho hộp thoại và phần phụ; hàm: khung chờ dựng theo props,
 *  như khung artifact đã biết tên). preload: tải trước khi rê chuột vào nút mở. */
export function lazyView<P extends object>(load: () => Promise<ComponentType<P>>, fallback: React.ReactNode | ((p: P) => React.ReactNode) = <ViewLoading />) {
  let p: Promise<{ default: ComponentType<P> }> | null = null;
  let ready: ComponentType<P> | null = null;
  const get = () => (p ??= load().then((c) => { ready = c; return { default: c }; }).catch((e) => { p = null; return reloadOnce(e); }));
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
