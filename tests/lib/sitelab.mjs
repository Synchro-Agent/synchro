// Máy chủ của khung Xem trước cho bài thử: route thật, SQLite thật, workspace giả lập chạy lệnh thật trên đĩa. chrome:
// workspace có cả trình duyệt thật và màn hình trực tiếp như trên VPS (cho trang do máy chủ thử dựng).
import { loadTs } from "./ts.mjs";
import { wsLab } from "./wslab.mjs";

const ROUTES = { "/api/ws": "app/api/ws/route", "/api/ws/site": "app/api/ws/site/route",
  "/api/ws/file": "app/api/ws/file/route", "/api/ws/upload": "app/api/ws/upload/route" };
const FILE = "app/api/ws/site/[...path]/route";

export async function siteLab(tag, { chrome = false } = {}) {
  if (!chrome) process.env.MOCK_BROWSER = "fake";
  const lab = await wsLab(tag);
  process.env.WS_PUBLIC_URL = `${process.env.WS_AGENT_URL.replace("http", "ws")}/ws-agent`;
  const m = await loadTs(["authstore", "server/codesnap", "server/codesite", FILE, ...Object.values(ROUTES)],
    { lazy: true });
  const AS = m.authstore, made = AS.createUser({ email: "site@synchro.test", name: "Lan", verified: true });
  AS.db().prepare("UPDATE users SET id = ?, role = 'admin' WHERE id = ?").run(lab.U, made.id);
  const cookie = AS.createSession(AS.getUser(lab.U), new Request("http://localhost/"), "password").split(";")[0];
  /** Một yêu cầu tới route thật. body: đối tượng (JSON) hay Buffer. */
  const call = (method, p, body, headers = { cookie }) => {
    const u = new URL(p, "http://localhost"), page = u.pathname.startsWith("/api/ws/site/");
    const h = m[page ? FILE : ROUTES[u.pathname]]?.[method === "HEAD" ? "GET" : method];
    if (!h) return new Response("{}", { status: 404 });
    return h(new Request(u, { method, headers: { host: "localhost", origin: "http://localhost", ...headers },
      ...(method === "POST" ? { body: Buffer.isBuffer(body) ? body : JSON.stringify(body) } : {}) }));
  };
  const op = async (name, b = {}, o) => {
    const r = await call("POST", "/api/ws/site", { op: name, sid: 301, ...b }, o);
    return { s: r.status, j: await r.json() };
  };
  return { ...lab, m, AS, cookie, call, op };
}
