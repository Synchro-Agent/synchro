"use client";
// Connectors → Nâng cao → Trên máy này (chỉ trong Synchro Desktop, thu gọn sẵn): máy chủ MCP chạy ngay trên máy Mac.
// Hoàn toàn tùy chọn, không gì phụ thuộc vào nó: mọi khả năng trên máy (tệp, Terminal, ứng dụng, Ghi chú, Lịch, Mail…)
// đã có sẵn. Thêm máy chủ chỉ bằng tệp người dùng tự chọn (cấu hình JSON chuẩn mcpServers, hay gói .mcpb), và app luôn
// hỏi lại bằng hộp thoại gốc ghi rõ lệnh sẽ chạy.
import "../styles/desktop-settings.css";
import { useCallback, useEffect, useRef, useState } from "react";
import * as I from "../icons";
import { tf, tr, trc } from "../i18n";
import type { DeskMcpOffer, DeskMcpServer, SynchroDesktopWebApi } from "../../shared/desktop/webapi";
import { LOCAL_MCP_EVENT, takeLocalMcp, useDesk } from "./bridge";

type Say = (m: string) => void;
const LOCAL_D = [
  "Optional: MCP servers that run on this Mac, such as a local database or a command-line tool.",
  "You don't need any of this: files, Terminal, apps, Notes, Calendar and Mail already work.",
];

// Công tắc cùng kiểu với Cài đặt (lớp .toggle của web), có tên cho trình đọc màn hình.
function Toggle({ on, set, label }: { on: boolean; set: (v: boolean) => void; label: string }) {
  return <button type="button" className={`toggle ${on ? "on" : ""}`} role="switch" aria-checked={on}
    aria-label={label} onClick={() => set(!on)} />;
}

const STATUS: Record<DeskMcpServer["status"], [string, "ok" | "warn" | "bad" | ""]> = {
  ready: ["Đang chạy", "ok"],
  starting: ["Đang khởi động", "warn"],
  error: ["Lỗi", "bad"],
  stopped: ["Đã dừng", ""],
};
const SOURCE: Record<DeskMcpServer["source"], string> = {
  mcpb: "Tiện ích .mcpb",
  import: "Nhập từ tệp cấu hình",
  manual: "Máy chủ MCP",
};
const fail = (say: Say, what: string) => (e: unknown) => {
  console.warn(`[desk] mcp ${what}:`, e);
  say((e as Error)?.message || "Chưa làm được, hãy thử lại");
};

function Offer({ d, o, say, done }: { d: SynchroDesktopWebApi; o: DeskMcpOffer; say: Say; done: () => void }) {
  const [values, setValues] = useState<Record<string, unknown>>(() =>
    Object.fromEntries(o.fields.filter((f) => f.default !== undefined).map((f) => [f.key, f.default])));
  const [busy, setBusy] = useState(false);
  const put = (k: string, v: unknown) => setValues((x) => ({ ...x, [k]: v }));
  const install = async () => {
    setBusy(true);
    try {
      const r = await d.mcp.install(o.token, values, true);
      if (r) {
        say(tf("Đã cài {name}", { name: o.name }));
        done();
      }
    } catch (e) {
      fail(say, "install")(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="lm-offer" data-offer={o.name}>
      <div>
        <b data-notr>{o.name}</b> <span className="lm-sub" data-notr>{o.version}</span>
        <div className="lm-sub">{tf("Tác giả (gói tự khai): {author} · Nguồn: {source}", { author: o.author,
          source: o.source })}</div>
      </div>
      {o.description && <p className="d" data-notr style={{ margin: 0 }}>{o.description}</p>}
      {o.replaces && <p className="lm-sub">{tf("Thay bản {version} đang cài.", { version: o.replaces.version })}</p>}
      {o.fields.map((f) => (
        <label key={f.key} className="lm-field">
          <span data-notr>{f.title}{f.required ? " *" : ""}</span>
          {f.type === "directory" || f.type === "file" ? (
            <span className="lm-pick">
              <button type="button" className="btn" onClick={() => d.mcp.pickPath(o.token, f.key).then((p) => {
                if (p) put(f.key, f.multiple ? [...((values[f.key] as string[]) ?? []), p] : p);
              }, fail(say, "pickPath"))}><I.Folder size={16} />{trc("Chọn…", "tệp")}</button>
              <span className="lm-sub" data-notr>{[values[f.key]].flat().filter(Boolean).join(", ")}</span>
            </span>
          ) : f.type === "boolean" ? (
            <Toggle on={values[f.key] === true} set={(v) => put(f.key, v)} label={f.title} />
          ) : (
            <input className="field" type={f.sensitive ? "password" : f.type === "number" ? "number" : "text"}
              autoComplete="off" defaultValue={f.sensitive ? "" : String(f.default ?? "")}
              onChange={(e) => put(f.key, f.type === "number" ? Number(e.target.value) : e.target.value)} />
          )}
          {f.sensitive && <span className="lm-sub">{tr("Lưu trong Keychain của máy")}</span>}
        </label>
      ))}
      <div className="lm-acts">
        <button className="btn dark" disabled={busy} onClick={() => void install()}>{tr("Cài")}</button>
        <button className="btn" disabled={busy} onClick={() => { void d.mcp.cancel(o.token).catch(fail(say, "cancel"));
          done(); }}>{tr("Hủy")}</button>
      </div>
    </div>
  );
}

function Server({ d, s, say, reload }: { d: SynchroDesktopWebApi; s: DeskMcpServer; say: Say; reload: () => void }) {
  const [log, setLog] = useState<string | null>(null);
  const [secret, setSecret] = useState<Record<string, string>>({});
  const [label, tone] = STATUS[s.status];
  const set = (p: { disabled?: boolean; allChats?: boolean }) => d.mcp.set(s.id, p).then(reload, fail(say, "set"));
  return (
    <div className="lm-srv" data-server={s.id}>
      <div className="lm-head">
        <I.Plugins size={16} />
        <div className="dk-item-t">
          <b data-notr>{s.name}{s.version ? ` · ${s.version}` : ""}</b>
          <span className="lm-sub" data-notr title={s.command}>{tr(SOURCE[s.source])} · {s.command}</span>
        </div>
        <span className={`dk-tag ${tone}`}>{tr(label)}</span>
      </div>
      {s.error && <div className="lm-err" data-notr>{s.error}</div>}
      {s.tools.length > 0 && <div className="lm-sub" data-notr title={s.tools.join(", ")}>
        {tf("{n} công cụ", { n: s.tools.length })}: {s.tools.join(", ")}</div>}
      <div className="lm-sw">
        <label><Toggle on={!s.disabled} set={(v) => void set({ disabled: !v })} label={tr("Đang bật")} />
          {tr("Đang bật")}</label>
        <label><Toggle on={s.allChats} set={(v) => void set({ allChats: v })} label={tr("Bật cho mọi đoạn chat")} />
          {tr("Bật cho mọi đoạn chat")}</label>
      </div>
      {s.secrets.map((n) => (
        <div key={n} className="lm-pick">
          <code data-notr>{n}</code>
          <input className="field" type="password" autoComplete="off" placeholder="••••••••"
            aria-label={tf("Giá trị mới cho {name}", { name: n })} value={secret[n] ?? ""}
            onChange={(e) => setSecret((x) => ({ ...x, [n]: e.target.value }))} />
          <button className="btn" disabled={!secret[n]} onClick={() => d.mcp.setSecret(s.id, n, secret[n] ?? "")
            .then((ok) => {
              if (!ok) return;
              setSecret((x) => ({ ...x, [n]: "" }));
              say("Đã lưu vào Keychain");
            }, fail(say, "secret"))}>
            {tr("Thay")}</button>
        </div>
      ))}
      <div className="lm-acts">
        <button className="btn" onClick={() => (log === null ? d.mcp.log(s.id).then(setLog, fail(say, "log"))
          : setLog(null))}>{tr("Nhật ký")}</button>
        <button className="btn" onClick={() => d.mcp.restart(s.id).then(reload, fail(say, "restart"))}>
          <I.Retry size={16} />{tr("Khởi động lại")}</button>
        <button className="btn" onClick={() => d.mcp.remove(s.id).then((ok) => { if (ok) reload(); },
          fail(say, "remove"))}><I.Trash size={16} />{tr("Gỡ")}</button>
      </div>
      {log !== null && <pre className="lm-log" data-notr>{log || tr("Chưa có nhật ký.")}</pre>}
    </div>
  );
}

/** Mục thu gọn "Nâng cao" cuối trang Connectors, chỉ hiện khi trang chạy trong Synchro Desktop. */
export function LocalMcp({ say }: { say: Say }) {
  const d = useDesk();
  // Mở từ menu Plugin trên máy (askLocalMcp): trải sẵn và cuộn tới mục này. Cờ dùng một lần được lấy trong effect,
  // không trong hàm khởi tạo của useState: lần dựng bị bỏ đi (Suspense khi tải trang Cài đặt, StrictMode) sẽ lấy
  // mất cờ mà trạng thái "mở" không còn, nên mục Nâng cao không trải ra.
  const [open, setOpen] = useState(false);
  const [jump, setJump] = useState(false);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const on = () => {
      if (!takeLocalMcp()) return;
      setOpen(true);
      setJump(true);
    };
    on();
    window.addEventListener(LOCAL_MCP_EVENT, on);
    return () => window.removeEventListener(LOCAL_MCP_EVENT, on);
  }, []);
  useEffect(() => {
    if (!jump || !ref.current) return;
    ref.current.scrollIntoView({ block: "start" });
    setJump(false);
  }, [jump, d]);
  const [list, setList] = useState<DeskMcpServer[] | null>(null);
  const [offer, setOffer] = useState<DeskMcpOffer | null>(null);
  const reload = useCallback(() => {
    d?.mcp.list().then(setList, fail(say, "list"));
  }, [d, say]);
  useEffect(() => {
    if (!d) return;
    // Gói vừa tải qua liên kết synchro://mcpb (người dùng đã đồng ý tải ở hộp gốc): mở sẵn để điền và cài.
    d.mcp.takeOffer().then((o) => {
      if (o) {
        setOffer(o);
        setOpen(true);
      }
    }, fail(say, "takeOffer"));
    return d.mcp.onChange(() => {
      reload();
      d.mcp.takeOffer().then((o) => {
        if (o) {
          setOffer(o);
          setOpen(true);
        }
      }, fail(say, "takeOffer"));
    });
  }, [d, reload, say]);
  useEffect(() => {
    if (open) reload();
  }, [open, reload]);
  if (!d) return null;
  const doImport = () => d.mcp.importConfig().then((r) => {
    if (!r) return;
    if (r.added.length) say(tf("Đã thêm {n} máy chủ MCP", { n: r.added.length }));
    else say("Tệp không có máy chủ nào thêm được");
    reload();
  }, fail(say, "import"));
  return (
    <section ref={ref} className="lm-adv" aria-label="Advanced">
      <button className="dk-more" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className={`dk-chev ${open ? "on" : ""}`}><I.ChevronR size={13} /></span>Advanced
      </button>
      {open && (
        <div className="lm-body">
          <h3 className="sec cpo-sec">On this Mac</h3>
          <p className="d cpo-sec-d">{LOCAL_D.map((x) => tr(x)).join(" ")}</p>
          <div className="lm-bar">
            <button className="btn" onClick={() => void doImport()}>
              <I.FileUp size={16} />{tr("Nhập cấu hình MCP")}</button>
            <button className="btn" onClick={() => d.mcp.pickBundle().then((o) => o && setOffer(o),
              fail(say, "pickBundle"))}><I.Plus size={16} />{tr("Cài tiện ích .mcpb")}</button>
          </div>
          {offer && <Offer d={d} o={offer} say={say} done={() => { setOffer(null); reload(); }} />}
          {list === null ? <div className="dk-empty"><span className="art-spin sm" /></div>
            : !list.length ? <p className="dk-empty">{tr("Chưa có máy chủ MCP nào trên máy này.")}</p>
              : <div className="dk-list">{list.map((s) => (
                <Server key={s.id} d={d} s={s} say={say} reload={reload} />))}</div>}
        </div>
      )}
    </section>
  );
}
