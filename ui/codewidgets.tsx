"use client";
// Phần dưới khối mã trong Synchro Code: huy hiệu kiểm gói, lần chạy kế của cron, ô thử regex, nút vẽ sơ đồ Mermaid.
// Tách khỏi ui/md.tsx vì chỉ Synchro Code dùng; trang chat không phải tải trước.
import { useEffect, useState } from "react";
import { checkPkg, cronInfo, findCron, parsePackages, type Pkg } from "./devtools";
import * as I from "./icons";
import { locale, tr } from "./i18n";

function PkgBadge({ p }: { p: Pkg }) {
  const [st, setSt] = useState<string>("...");
  useEffect(() => { let on = true; const t = setTimeout(() => checkPkg(p).then((r) => on && setSt(r)), 900); return () => { on = false; clearTimeout(t); }; }, [p.eco, p.name]); // eslint-disable-line react-hooks/exhaustive-deps
  const m: Record<string, [string, string]> = { "...": ["⏳", tr("đang kiểm tra")], ok: ["🟢", tr("đã xác minh")], deprecated: ["🟡", tr("đã lỗi thời")], missing: ["🔴", tr("không tồn tại — có thể AI bịa ra")], unknown: ["⚪", tr("không kiểm tra được")] };
  return <span className={`cb-pkg s-${st}`} title={p.eco}>{m[st][0]} {p.name}<em>{m[st][1]}</em></span>;
}

function MermaidView({ code }: { code: string }) {
  const [svg, setSvg] = useState("");
  const [err, setErr] = useState("");
  const [open, setOpen] = useState(false);
  const [z, setZ] = useState(1);
  const draw = async () => {
    setOpen(true); setErr("");
    try {
      const mm = (await import("mermaid")).default;
      mm.initialize({ startOnLoad: false, securityLevel: "strict", theme: document.documentElement.dataset.theme === "dark" ? "dark" : "default" });
      const r = await mm.render("mm" + Date.now(), code);
      setSvg(r.svg);
    } catch (e) { setErr(String((e as Error).message ?? e).slice(0, 200)); }
  };
  const save = (kind: "svg" | "png") => {
    const dl = (url: string, ext: string) => { const a = document.createElement("a"); a.href = url; a.download = "so-do." + ext; a.click(); };
    if (kind === "svg") { const u = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" })); dl(u, "svg"); setTimeout(() => URL.revokeObjectURL(u), 500); return; }
    const el = document.createElement("div"); el.innerHTML = svg;
    const s = el.querySelector("svg"); if (!s) return;
    const vb = s.viewBox.baseVal; const w = (vb?.width || 800) * 2, h = (vb?.height || 600) * 2;
    s.setAttribute("width", String(w)); s.setAttribute("height", String(h));
    const img = new Image();
    img.onload = () => { const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d")!; x.fillStyle = "#fff"; x.fillRect(0, 0, w, h); x.drawImage(img, 0, 0); dl(c.toDataURL("image/png"), "png"); };
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(s));
  };
  return (
    <div className="cb-w col">
      {!open ? <button className="cb-btn" onClick={draw}>{tr("📊 Vẽ sơ đồ")}</button> : (
        <>
          <div className="cb-w"><b>{tr("Sơ đồ")}</b><button className="cb-btn" onClick={() => setZ((x) => Math.max(0.4, x - 0.2))} aria-label={tr("Thu nhỏ hình")}><I.Minus size={14} /></button><span>{Math.round(z * 100)}%</span><button className="cb-btn" onClick={() => setZ((x) => Math.min(3, x + 0.2))} aria-label={tr("Phóng to hình")}><I.Plus size={14} /></button><button className="cb-btn" onClick={() => setZ(1)}>{tr("Đặt lại")}</button><button className="cb-btn" onClick={() => save("svg")}>SVG</button><button className="cb-btn" onClick={() => save("png")}>PNG</button></div>
          {err ? <em>{tr("Không vẽ được:")} {err}</em> : <div className="cb-mm"><div style={{ transform: `scale(${z})`, transformOrigin: "top left" }} dangerouslySetInnerHTML={{ __html: svg }} /></div>}
        </>
      )}
    </div>
  );
}

export function Widgets({ lang, code }: { lang: string; code: string }) {
  const pk = /^(bash|sh|shell|zsh|console|)$/i.test(lang) ? parsePackages(code) : [];
  const cron = findCron(code);
  const ci = cron ? cronInfo(cron) : null;
  const [rx, setRx] = useState("");
  const [sample, setSample] = useState("");
  const isRx = /^(regex|regexp)$/i.test(lang);
  let hits: string[] = [], bad = false;
  if (isRx && rx.trim()) { try { const src = rx.trim().match(/^\/(.*)\/([a-z]*)$/); const r = new RegExp(src ? src[1] : rx.trim(), (src ? src[2] : "g").includes("g") ? src?.[2] ?? "g" : (src?.[2] ?? "") + "g"); hits = Array.from(sample.matchAll(r)).map((m) => m[0]); } catch { bad = true; } }
  const isMm = /^mermaid$/i.test(lang);
  if (!pk.length && !ci && !isRx && !isMm) return null;
  return (
    <div className="cb-widgets">
      {isMm && <MermaidView code={code} />}
      {pk.length > 0 && <div className="cb-w"><b>{tr("Kiểm tra gói")}</b>{pk.map((p) => <PkgBadge key={p.eco + p.name} p={p} />)}</div>}
      {ci && <div className="cb-w"><b>Cron</b><span>{ci.text}</span><em>{tr("Lần chạy kế:")} {ci.next.map((d) => d.toLocaleString(locale(), { dateStyle: "short", timeStyle: "short" })).join(" · ")}</em></div>}
      {isRx && <div className="cb-w col"><b>{tr("Thử regex")}</b><input aria-label={tr("Thử regex")} value={rx} placeholder={code.trim().split("\n")[0]} onChange={(e) => setRx(e.target.value)} /><input value={sample} aria-label={tr("Chuỗi mẫu để kiểm tra…")} placeholder={tr("Chuỗi mẫu để kiểm tra…")} onChange={(e) => setSample(e.target.value)} />{bad ? <em>{tr("Regex không hợp lệ")}</em> : sample && <em>{hits.length} {tr("kết quả")}{hits.length ? ": " + hits.slice(0, 8).join(" · ") : ""}</em>}</div>}
    </div>
  );
}
