"use client";
// Thanh công cụ ở góc phải trên của trang: một danh mục nút dùng chung cho mọi môi trường. Mỗi nút tự nói nó dùng được
// ở đâu (available), nên web và Synchro Desktop dùng cùng một thanh, mỗi nơi chỉ hiện nút làm được ở đó:
// - nút của trang (ẩn danh, sản phẩm của đoạn chat, trình duyệt của Synchro, chia sẻ): như nhau trên web và trong app;
// - khung của máy Mac (Terminal, Tệp, Màn hình…) và việc chờ duyệt: chỉ trong app. Nút chỉ xin app mở hay đóng một
//   khung theo id (app kiểm id và chỉ mở khung đã có), không có quyền gì thêm trên máy.
// Hai nhóm cách nhau một vạch mảnh. Nút của khung máy Mac mang tên và hình riêng ("Terminal trên máy Mac"), khác nút
// Terminal / Tệp của workspace trên đám mây ở thanh trên của Code.
// Nhóm của máy Mac nằm ở ui/desktop/workmac.ts, chỉ tải trong app: trang đầu của web không mang mã và CSS của nó.
import "./styles/workbar.css";
import { Fragment, useEffect, useState } from "react";
import { useLangVer, tf, tr } from "./i18n";
import { codeSpaceName } from "./spacename";
import * as I from "./icons";
import type { IconName } from "./phosphor-data";
import type { DeskStatus, SynchroDesktopWebApi } from "../shared/desktop/webapi";
import { useDesk } from "./desktop/bridge";

/** Việc của trang mà thanh công cụ bày ra; màn nào không có việc đó thì bỏ trống. */
export type PageTools = {
  /** Đoạn chat ẩn danh (trang chat mới). */
  incognito?: { on: boolean; toggle(): void };
  /** Sản phẩm của đoạn chat (artifact, tệp…): mở cái gần nhất. hidden: khung bên phải đang mở, nút mờ đi rồi ẩn. */
  products?: { n: number; open(): void; hidden?: boolean };
  /** Danh sách việc của đoạn chat; on: có việc nhiều bước đang chạy. */
  tasks?: { open: boolean; on: boolean; toggle(): void };
  /** Tệp của đoạn chat: bạn đã gửi và Synchro tạo. */
  files?: { open: boolean; toggle(): void };
  /** Các mục còn lại của đoạn chat (đổi tên, ghim, thẻ, xóa); điện thoại có thêm các nút không đủ chỗ. */
  more?: { open: boolean; toggle(): void; menu: React.ReactNode };
  /** Trình duyệt của Synchro cạnh đoạn chat; used: Synchro đã dùng trình duyệt trong đoạn chat này. */
  browser?: { open: boolean; used: boolean; toggle(): void };
  share?: () => void;
  /** Sang không gian Code riêng (/code). */
  code?: () => void;
  codeLocked?: boolean;
};

/** Những gì một nút cần biết để quyết định có hiện không, đang bật không, bấm thì làm gì. */
export type WorkEnv = { desk: SynchroDesktopWebApi | null; status: DeskStatus | null; page: PageTools };

export type WorkItem = {
  id: string;
  group: "page" | "mac";
  icon?: IconName;
  /** Tên nút đã dịch: nhãn cho trình đọc màn hình và gợi ý khi rê chuột. */
  name: (env: WorkEnv) => string;
  /** Nút có chữ (viên thuốc) thay cho nút icon. Dưới 480px chữ ẩn đi, chỉ còn icon, để tên đoạn chat có chỗ. phone: icon chỉ hiện lúc đó. */
  text?: boolean;
  phone?: boolean;
  /** Gợi ý khi rê chuột cho nút có chữ. */
  hint?: (env: WorkEnv) => string;
  /** Nút còn đó nhưng đang khóa: thêm hình ổ khóa, gợi ý nói cách mở. */
  locked?: (env: WorkEnv) => boolean;
  /** Phím tắt: [hiện trong gợi ý (đúng phím của menu gốc trong app), giá trị cho aria-keyshortcuts]. */
  keys?: [glyph: string, aria: string];
  available: (env: WorkEnv) => boolean;
  /** Nút vẫn còn trong thanh nhưng đang ẩn (.gone: mờ đi rồi mới rời bố cục, workbar.css), thay vì biến mất ngay. */
  gone?: (env: WorkEnv) => boolean;
  active?: (env: WorkEnv) => boolean;
  /** Số nhỏ ở góc nút (việc chờ duyệt) hay số trong viên thuốc (sản phẩm). */
  count?: (env: WorkEnv) => number;
  /** Chấm nhỏ ở góc nút (Synchro đã dùng trình duyệt). */
  dot?: (env: WorkEnv) => boolean;
  cls?: string;
  /** Menu gắn dưới nút: nút báo trạng thái mở bằng aria-expanded thay cho aria-pressed. */
  menu?: (env: WorkEnv) => React.ReactNode;
  run: (env: WorkEnv) => void;
};

export const PAGE_ITEMS: WorkItem[] = [
  {
    id: "incognito", group: "page", icon: "Ghost", cls: "ghost-btn",
    name: () => tr("Ẩn danh"),
    available: (e) => !!e.page.incognito,
    active: (e) => !!e.page.incognito?.on,
    run: (e) => e.page.incognito?.toggle(),
  },
  {
    id: "products", group: "page", icon: "Eye", text: true, cls: "prod-btn",
    name: () => tr("Sản phẩm"),
    hint: () => tr("Xem trước sản phẩm của đoạn chat"),
    available: (e) => (e.page.products?.n ?? 0) > 0,
    gone: (e) => !!e.page.products?.hidden,
    count: (e) => e.page.products?.n ?? 0,
    run: (e) => e.page.products?.open(),
  },
  {
    id: "tasks", group: "page", icon: "ListChecks", cls: "wb-roomy",
    name: () => tr("Danh sách việc"),
    available: (e) => !!e.page.tasks,
    active: (e) => !!e.page.tasks?.open,
    dot: (e) => !!e.page.tasks?.on,
    run: (e) => e.page.tasks?.toggle(),
  },
  // Trình duyệt của Synchro. Khung Xem trước của máy Mac (khi app có) dùng chung nút này, không thêm nút thứ hai.
  {
    id: "browser", group: "page", icon: "Globe", cls: "brw-btn",
    name: (e) => (e.page.browser?.open ? tr("Đóng trình duyệt") : tr("Trình duyệt")),
    available: (e) => !!e.page.browser || (!!e.desk && !!e.status?.shell?.panels.includes("preview")),
    active: (e) => (e.page.browser ? e.page.browser.open : e.status?.shell?.panel === "preview"),
    dot: (e) => !!e.page.browser?.used,
    run: (e) => (e.page.browser ? e.page.browser.toggle() : e.desk?.togglePanel("preview")),
  },
  // Mã "chat-files": "files" là khung tệp của máy Mac (ui/desktop/workmac.ts).
  {
    id: "chat-files", group: "page", icon: "Folder", cls: "wb-roomy",
    name: () => tr("Tệp trong đoạn chat"),
    available: (e) => !!e.page.files,
    active: (e) => !!e.page.files?.open,
    run: (e) => e.page.files?.toggle(),
  },
  {
    id: "more", group: "page", icon: "Dots", cls: "wb-more",
    name: () => tr("Tùy chọn đoạn chat"),
    available: (e) => !!e.page.more,
    active: (e) => !!e.page.more?.open,
    // Hàng hẹp: Danh sách việc nằm trong menu này nên chấm "đang có việc chạy" chuyển sang đây (workbar.css).
    dot: (e) => !!e.page.tasks?.on,
    menu: (e) => e.page.more?.menu,
    run: (e) => e.page.more?.toggle(),
  },
  {
    // Điện thoại: nằm trong menu Tùy chọn (workbar.css), nhường chỗ cho tên đoạn chat ở hàng trên chật.
    id: "share", group: "page", text: true, cls: "share-btn",
    name: () => tr("Chia sẻ"),
    available: (e) => !!e.page.share,
    run: (e) => e.page.share?.(),
  },
  // Nút chuyển sang không gian Code, luôn ở cuối nhóm của trang (góc phải trên): viên thuốc chỉ ghi tên không gian
  // (Levitate không có logo), trên máy tính lẫn điện thoại.
  {
    id: "code", group: "page", text: true, cls: "code-btn",
    name: () => codeSpaceName(),
    hint: (e) => e.page.codeLocked ? tr("Xác minh email để dùng")
      : tf("Mở {name}: phiên code, agent và workspace của bạn", { name: codeSpaceName() }),
    available: (e) => !!e.page.code,
    locked: (e) => !!e.page.codeLocked,
    run: (e) => e.page.code?.(),
  },
];

type MacKit = { items: WorkItem[]; status: DeskStatus | null };

/** Trong app: nút của máy Mac (tải chậm) và trạng thái cửa sổ (khung nào có, khung nào mở, việc chờ duyệt). */
function useMacKit(d: SynchroDesktopWebApi | null): MacKit | null {
  const [kit, setKit] = useState<MacKit | null>(null);
  useEffect(() => {
    if (!d) return;
    let live = true;
    let off: (() => void) | null = null;
    import("./desktop/workmac").then((m) => {
      if (!live) return;
      const items = [...PAGE_ITEMS, ...m.MAC_ITEMS];
      setKit({ items, status: null });
      off = m.watchStatus(d, (status) => { if (live) setKit({ items, status }); });
    }, (e: unknown) => console.warn("[workbar] tải nút của máy Mac:", e));
    return () => { live = false; off?.(); };
  }, [d]);
  return kit;
}

// Bề rộng một nút icon và một viên chữ kể cả khoảng cách; phần chừa cho tên đoạn chat bên trái: nút mở thanh bên (40),
// lề và mũi tên của tên (43), còn chừng 110px chữ để phân biệt được đoạn chat này với đoạn chat khác.
const ICON_W = 40, TEXT_W = 90, TITLE_W = 200;

/**
 * Thanh trên chung hẹp (khung bên đang mở, app có thêm nút của máy Mac): 1 là Chia sẻ vào menu Tùy chọn, 2 là cả Danh
 * sách việc và Tệp. Đo bề rộng thật của hàng vì nó tùy thanh bên, khung bên và số nút, không chỉ tùy cửa sổ. Cỡ cần
 * tính theo số nút chứ không đo nút, nên gom rồi không làm đổi lại kết quả.
 */
function useFold(bar: HTMLElement | null, list: WorkItem[]): 0 | 1 | 2 {
  const [room, setRoom] = useState(Infinity);
  useEffect(() => {
    const row = bar?.closest(".topbar");
    if (!row || !list.some((x) => x.menu)) return setRoom(Infinity);
    const ro = new ResizeObserver(([e]) => setRoom(e.contentRect.width - TITLE_W));
    ro.observe(row);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- list là mảng mới mỗi lần vẽ; chỉ cần biết có menu hay không
  }, [bar, list.some((x) => x.menu)]);
  const need = list.reduce((n, x) => n + (x.text ? TEXT_W : ICON_W), 0);
  return need <= room ? 0 : need - TEXT_W <= room ? 1 : 2;
}

/**
 * page: việc của màn đang mở (thanh trên chung có; Code, Speech, Bộ não không có). after: thanh đứng sau các nút riêng
 * của màn (Code, Speech, Bộ não), nên mở đầu bằng vạch ngăn.
 */
export function WorkBar({ page = {}, after = false }: { page?: PageTools; after?: boolean }) {
  // Gợi ý ghép tên đã dịch với phím tắt nên vẽ lại khi đổi ngôn ngữ.
  useLangVer();
  const d = useDesk();
  const mac = useMacKit(d);
  const env: WorkEnv = { desk: d, status: mac?.status ?? null, page };
  const list = (mac?.items ?? PAGE_ITEMS).filter((x) => x.available(env));
  const [bar, setBar] = useState<HTMLElement | null>(null);
  const fold = useFold(bar, list.filter((x) => !x.gone?.(env)));
  if (!list.length) return null;
  return (
    <div ref={setBar} className={`workbar${fold ? ` fold-${fold}` : ""}`} role="toolbar" aria-label={tr("Công cụ làm việc")} data-notr>
      {list.map((x, i) => {
        const on = !!x.active?.(env);
        const n = x.count?.(env) ?? 0;
        const name = x.name(env);
        const sep = i > 0 ? list[i - 1].group !== x.group : after;
        const base = x.text ? "btn wb-text" : "icon-btn wb-btn";
        const gone = !!x.gone?.(env);
        const menu = x.menu?.(env);
        const btn = (
          <button type="button"
            className={`${base}${x.cls ? ` ${x.cls}` : ""}${on && !menu ? " on" : ""}${gone ? " gone" : ""}`}
            aria-hidden={gone || undefined} tabIndex={gone ? -1 : undefined}
            aria-label={x.text && n > 0 ? `${name} ${n}` : name}
            aria-pressed={x.active && !menu ? on : undefined} aria-haspopup={menu ? "menu" : undefined}
            aria-expanded={menu ? on : undefined}
            aria-keyshortcuts={x.keys?.[1]} data-tip={x.text ? undefined : x.keys ? `${name}  ${x.keys[0]}` : name}
            title={x.hint?.(env)} data-wb={x.id} onClick={() => x.run(env)}>
            {x.icon && <I.Icon name={x.icon} size={x.text ? 15 : 17} />}
            {x.text && <span className="wb-tx">{name}</span>}
            {x.locked?.(env) && <I.Icon name="Lock" size={13} />}
            {x.text && n > 0 && <span className="prod-n">{n}</span>}
            {!x.text && n > 0 && <span className="wb-n">{n > 99 ? "99+" : n}</span>}
            {x.dot?.(env) && <span className="brw-dot" aria-hidden />}
          </button>
        );
        return (
          <Fragment key={x.id}>
            {sep && <span className="wb-sep" aria-hidden />}
            {menu ? <div className="title-wrap wb-menu">{btn}{menu}</div> : btn}
          </Fragment>
        );
      })}
    </div>
  );
}
