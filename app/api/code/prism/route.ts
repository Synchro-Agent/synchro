// SPDX-License-Identifier: GPL-3.0-only
// Đường truyền thay CDP giữa daemon Obsidian Prism (chạy nguyên văn trong máy chủ, server/prismtransport.ts) và một tab
// /code. Lối vào của trang:
//   GET  ?tab=&doc=&lang=&url=&title=  SSE của một tài liệu: "hello" { tab, ctx, bindings }, "ev" { id } (biểu thức
//        chờ chạy, nạp ở /api/code/prism/x/<id>), "bind" { name } (daemon vừa đặt binding).
//   GET  ?state=1  tình trạng đường truyền của chính tài khoản (tab, binding, phương thức CDP lạ, binding bị giữ).
//   POST { k: "bind", tab, doc, name, payload }  trang gọi binding (Runtime.bindingCalled).
//   POST { k: "ret", id, s, t, v, e }            giá trị của một biểu thức (Runtime.evaluate trả về).
//   POST { k: "ctx", tab, doc, session }         phiên Levitate đang mở trong tab (số phiên hoặc null).
//   POST { k: "migrate", tab, doc, entries }     chuyển một lần cấu hình Prism cũ trong trình duyệt vào config.json.
//   POST { k: "masters", tab, doc, req, urls }   URL blob: của ảnh master trang vừa tạo theo sự kiện SSE "masters"
//        { req, files } (ảnh nền: thay URL loopback của máy chủ studio, xem server/prismtransport.ts).
import { AuthError, handle, sameOrigin } from "../../../../server/authstore";
import { drainingResponse } from "../../../../server/drain";
import {
  bindingCall, hostFor, HostsFull, mastersReady, MAX_POST_BYTES, migrateLegacy, setTargetSession, settleEval,
  transportState, type EvalResult,
} from "../../../../server/prismtransport";
import { acctDir, codeUser, ID, pageHost } from "../../../../server/prismroute";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SSE = { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache, no-transform",
  "x-accel-buffering": "no", connection: "keep-alive" };
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

export const GET = handle(async (req) => {
  const user = codeUser(req);
  const q = new URL(req.url).searchParams;
  if (q.get("state")) return Response.json({ state: await transportState(user.id) });
  const doc = q.get("doc") ?? "";
  if (!ID.test(doc)) throw new AuthError("Yêu cầu không hợp lệ.", 400);
  // Địa chỉ trang chỉ để báo cho daemon như target.url; chỉ nhận trang /code cùng tên máy với yêu cầu.
  let url = "", origin = "";
  try {
    const u = new URL(q.get("url") ?? "");
    if (u.host === pageHost(req) && /^\/code(?:\/|$)/.test(u.pathname)) {
      url = u.origin + u.pathname + u.search;
      origin = u.origin;
    }
  } catch (e) { console.warn("[prism] địa chỉ tab không hợp lệ", e); }
  if (!url) throw new AuthError("Yêu cầu không hợp lệ.", 400);
  // Đang tắt để đổi bản: không mở daemon mới ở tiến trình cũ, trang thử lại sau vài giây (ui/codespace/prismhost.ts).
  const off = drainingResponse();
  if (off) return off;
  const enc = new TextEncoder();
  let host: Awaited<ReturnType<typeof hostFor>>;
  try {
    host = await hostFor({ uid: user.id, acctDir: acctDir(user.id), localeHint: q.get("lang") ?? "", origin, doc });
  }
  catch (e) {
    if (!(e instanceof HostsFull)) throw e;
    console.warn("[prism] đủ số daemon, một tab phải chờ");
    const data = JSON.stringify({ reason: e.message, full: true });
    return new Response(`event: refused\ndata: ${data}\n\n`, { headers: SSE });
  }
  let stop = () => {};
  const stream = new ReadableStream({
    start(ctl) {
      let ended = false;
      const send = (s: string) => {
        if (ended) return;
        try { ctl.enqueue(enc.encode(s)); }
        catch (e) {
          // Trang đã đi: đóng như khi trình duyệt hủy yêu cầu.
          console.info("[prism] SSE đã đóng", (e as Error).message);
          end();
        }
      };
      const writer = Object.assign(
        (event: string, data: unknown) => send(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
        { end: () => end() });
      const ping = setInterval(() => send(": ping\n\n"), 20_000);
      let opened: ReturnType<typeof host.open> | null = null;
      const end = () => {
        if (ended) return;
        ended = true;
        clearInterval(ping);
        opened?.target.disconnectDoc(doc, writer);
        try { ctl.close(); } catch (e) { console.info("[prism] SSE đóng hai lần", (e as Error).message); }
      };
      stop = end;
      send("retry: 2000\n\n");
      try {
        opened = host.open({ tab: q.get("tab") ?? "", doc, url, title: str(q.get("title"), 300),
          pageHost: pageHost(req), writer });
      } catch (e) {
        writer("refused", { reason: (e as Error).message });
        end();
        return;
      }
      writer("hello", { tab: opened.tab, ctx: opened.ctx, bindings: [...opened.target.bindings] });
      req.signal.addEventListener("abort", end);
    },
    cancel() { stop(); },
  });
  return new Response(stream, { headers: SSE });
});

export const POST = handle(async (req) => {
  sameOrigin(req);
  const user = codeUser(req);
  const raw = await req.text();
  if (raw.length > MAX_POST_BYTES) {
    console.warn("[prism] bỏ yêu cầu quá lớn từ trang", raw.length);
    throw new AuthError("Yêu cầu quá lớn.", 413);
  }
  let b: Record<string, unknown>;
  try { b = JSON.parse(raw) as Record<string, unknown>; }
  catch (e) {
    console.warn("[prism] yêu cầu hỏng", (e as Error).message);
    throw new AuthError("Yêu cầu không hợp lệ.", 400);
  }
  if (b?.k === "bind") {
    const tab = str(b.tab, 40), doc = str(b.doc, 40), name = str(b.name, 64);
    if (!ID.test(tab) || !ID.test(doc) || typeof b.payload !== "string") {
      throw new AuthError("Yêu cầu không hợp lệ.", 400);
    }
    await bindingCall(user.id, { tab, doc, name, payload: b.payload });
    return new Response(null, { status: 204 });
  }
  if (b?.k === "ctx") {
    const tab = str(b.tab, 40), doc = str(b.doc, 40);
    const session = b.session === null ? null : Number(b.session);
    if (!ID.test(tab) || !ID.test(doc) || (session !== null && !(Number.isSafeInteger(session) && session > 0))) {
      throw new AuthError("Yêu cầu không hợp lệ.", 400);
    }
    return Response.json({ ok: await setTargetSession(user.id, { tab, doc, session }) });
  }
  if (b?.k === "migrate") {
    const e = b.entries;
    if (!e || typeof e !== "object" || Array.isArray(e) || Object.keys(e).length > 200) {
      throw new AuthError("Yêu cầu không hợp lệ.", 400);
    }
    return Response.json(await migrateLegacy(user.id, e as Record<string, unknown>));
  }
  if (b?.k === "masters") {
    const tab = str(b.tab, 40), doc = str(b.doc, 40), r = str(b.req, 40), u = b.urls;
    if (!ID.test(tab) || !ID.test(doc) || !ID.test(r) || !u || typeof u !== "object" || Array.isArray(u)
      || Object.keys(u).length > 8) {
      throw new AuthError("Yêu cầu không hợp lệ.", 400);
    }
    return Response.json({ ok: await mastersReady(user.id, { tab, doc, req: r, urls: u as Record<string, unknown> }) });
  }
  if (b?.k === "ret") {
    const id = str(b.id, 40), s = b.s;
    if (!/^[A-Za-z0-9_-]{16,40}$/.test(id) || (s !== "ok" && s !== "undef" && s !== "err")) {
      throw new AuthError("Yêu cầu không hợp lệ.", 400);
    }
    const r: EvalResult = { s, t: str(b.t, 20), v: b.v, e: str(b.e, 4000) };
    return Response.json({ ok: settleEval(user.id, id, r) });
  }
  throw new AuthError("Yêu cầu không hợp lệ.", 400);
});
