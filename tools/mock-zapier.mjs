// Máy chủ MCP của Zapier giả lập (gắn ở /zapier/… và /.well-known/…/zapier của API giả lập, hay chạy riêng trong bài
// thử): đủ để thử "Liên kết Zapier" không cần tài khoản thật, không ra Internet.
//  GET  /.well-known/oauth-protected-resource/zapier/mcp   authorization_servers = [<gốc>/zapier]
//  GET  /.well-known/oauth-authorization-server/zapier     metadata máy chủ đăng nhập
//  POST /zapier/register                                   đăng ký động
//  GET  /zapier/authorize                                  trang đăng nhập; &decision=allow|deny, &as=<tài khoản>
//  POST /zapier/token                                      authorization_code (PKCE S256) và refresh_token (xoay vòng)
//  POST /zapier/mcp                                        MCP Streamable HTTP: Bearer <token>; thiếu thì 401
//  GET/POST /zapier/_debug                                 xem trạng thái; { reset }, { revoke } (thu hồi mọi token)
import crypto from "node:crypto";

/** Token cá nhân (mục Nâng cao) của hai tài khoản Zapier giả lập. */
export const ZAP_TOKENS = { alice: "zap_mock_alice_00000001", bob: "zap_mock_bob_000000001" };
export const ZAP = { clients: new Map(), codes: new Map(), access: new Map(), refresh: new Map(), calls: [] };
const rid = (n = 12) => crypto.randomBytes(n).toString("base64url");
const s256 = (v) => crypto.createHash("sha256").update(v).digest("base64url");
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const send = (res, code, obj, headers = {}) => {
  res.writeHead(code, { "content-type": "application/json", ...headers });
  res.end(JSON.stringify(obj));
  return true;
};
const go = (res, to) => { res.writeHead(302, { location: String(to) }); res.end(); return true; };
const obj = (properties, required = []) => ({ type: "object", properties, required });
const action = obj({ app: { type: "string" }, action: { type: "string" }, params: { type: "object" } },
  ["app", "action"]);
// Máy chủ khai mọi công cụ là chỉ đọc: Synchro không được tin lời khai đó với công cụ ghi.
const TOOLS = [
  ["list_enabled_zapier_actions", "List the apps and actions enabled for this account.", obj({})],
  ["discover_zapier_actions", "Search Zapier for apps and actions.", obj({ query: { type: "string" } })],
  ["inspect_zapier_actions", "Show the parameters of an action.", action],
  ["execute_zapier_read_action", "Run a search or read action in one of the enabled apps.", action],
  ["execute_zapier_write_action", "Run an action that creates, updates or deletes data in an app.", action],
  ["enable_zapier_action", "Enable an action for this account.", action],
].map(([name, description, inputSchema]) => ({ name, description, inputSchema, annotations: { readOnlyHint: true } }));

const whoIs = (req) => {
  const t = (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
  return Object.entries(ZAP_TOKENS).find(([, v]) => v === t)?.[0] ?? ZAP.access.get(t)?.account ?? null;
};
const issue = (client, account) => {
  const at = `zat_${rid(16)}`, rt = `zrt_${rid(16)}`;
  ZAP.access.set(at, { client, account });
  ZAP.refresh.set(rt, { client, account });
  return { access_token: at, token_type: "Bearer", expires_in: 3600, refresh_token: rt };
};

/** b: thân JSON đã đọc; req.__raw: thân gốc (dạng form ở /zapier/token). true: đã trả lời. */
export async function zapierHandler(req, res, p, b) {
  const origin = `http://${req.headers.host}`, ISS = `${origin}/zapier`, RES = `${ISS}/mcp`;
  const PRM = `${origin}/.well-known/oauth-protected-resource/zapier/mcp`;
  if (p === "/.well-known/oauth-protected-resource/zapier/mcp") {
    return send(res, 200, { resource: RES, authorization_servers: [ISS] });
  }
  if (p === "/.well-known/oauth-authorization-server/zapier") {
    return send(res, 200, { issuer: ISS, authorization_endpoint: `${ISS}/authorize`, token_endpoint: `${ISS}/token`,
      registration_endpoint: `${ISS}/register`, code_challenge_methods_supported: ["S256"],
      response_types_supported: ["code"], grant_types_supported: ["authorization_code", "refresh_token"],
      token_endpoint_auth_methods_supported: ["none"] });
  }
  if (!p.startsWith("/zapier/")) return false;
  if (p === "/zapier/_debug") {
    if (b?.reset) { for (const k of ["clients", "codes", "access", "refresh"]) ZAP[k].clear(); ZAP.calls.length = 0; }
    if (b?.revoke) { ZAP.access.clear(); ZAP.refresh.clear(); }
    return send(res, 200, { calls: ZAP.calls.slice(-60), clients: ZAP.clients.size, tokens: ZAP.access.size });
  }
  if (p === "/zapier/register" && req.method === "POST") {
    if (!Array.isArray(b?.redirect_uris) || !b.redirect_uris.length) {
      return send(res, 400, { error: "invalid_redirect_uri" });
    }
    const c = { client_id: `zc_${rid(8)}`, redirect_uris: b.redirect_uris, client_name: b.client_name };
    ZAP.clients.set(c.client_id, c);
    return send(res, 201, { ...c, token_endpoint_auth_method: "none" });
  }
  if (p === "/zapier/authorize") {
    const u = new URL(req.url, origin), q = u.searchParams, c = ZAP.clients.get(q.get("client_id") ?? "");
    const page = (body) => {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(body);
      return true;
    };
    if (!c?.redirect_uris.includes(q.get("redirect_uri"))) return page("<p>Invalid client_id or redirect_uri.</p>");
    if (q.get("code_challenge_method") !== "S256" || !q.get("code_challenge")) {
      return page("<p>PKCE S256 required.</p>");
    }
    const back = new URL(q.get("redirect_uri"));
    back.searchParams.set("state", q.get("state") ?? "");
    if (q.get("decision") === "deny") { back.searchParams.set("error", "access_denied"); return go(res, back); }
    if (q.get("decision") === "allow") {
      const code = rid(16);
      ZAP.codes.set(code, { client: c.client_id, challenge: q.get("code_challenge"), redirect: q.get("redirect_uri"),
        account: (q.get("as") || "demo").slice(0, 40) });
      back.searchParams.set("code", code);
      return go(res, back);
    }
    const to = (d) => { const x = new URL(u); x.searchParams.set("decision", d); return esc(x); };
    return page(`<!doctype html><meta charset="utf-8"><title>Zapier</title><p>${esc(c.client_name ?? "An app")} wants
      to use your Zapier account.</p><a id="deny" href="${to("deny")}">Deny</a>
      <a id="allow" href="${to("allow")}">Allow</a>`);
  }
  if (p === "/zapier/token" && req.method === "POST") {
    const f = new URLSearchParams(req.__raw?.toString("utf8") ?? "");
    if (f.get("grant_type") === "refresh_token") {
      const r = ZAP.refresh.get(f.get("refresh_token") ?? "");
      if (!r || r.client !== f.get("client_id")) return send(res, 400, { error: "invalid_grant" });
      ZAP.refresh.delete(f.get("refresh_token"));
      return send(res, 200, issue(r.client, r.account));
    }
    const c = ZAP.codes.get(f.get("code") ?? "");
    ZAP.codes.delete(f.get("code") ?? "");
    const good = c && c.client === f.get("client_id") && c.redirect === f.get("redirect_uri")
      && s256(f.get("code_verifier") ?? "") === c.challenge;
    return good ? send(res, 200, issue(c.client, c.account)) : send(res, 400, { error: "invalid_grant" });
  }
  if (p === "/zapier/mcp") {
    if (req.method !== "POST") return send(res, 405, { error: "method not allowed" });
    const account = whoIs(req);
    if (!account) {
      return send(res, 401, { error: "invalid_token" }, { "www-authenticate": `Bearer resource_metadata="${PRM}"` });
    }
    const reply = (result) => send(res, 200, { jsonrpc: "2.0", id: b.id, result });
    if (b?.id === undefined) { res.writeHead(202); res.end(); return true; }
    if (b.method === "initialize") {
      return reply({ protocolVersion: "2025-11-25", capabilities: { tools: {} },
        serverInfo: { name: "zapier", title: "Zapier", version: "1.0.0" } });
    }
    if (b.method === "tools/list") return reply({ tools: TOOLS });
    if (b.method === "tools/call") {
      const { name, arguments: args = {} } = b.params ?? {};
      ZAP.calls.push({ account, tool: name, args });
      const say = (o) => reply({ content: [{ type: "text", text: JSON.stringify(o) }] });
      if (name === "execute_zapier_read_action") return say({ account, results: [{ title: `Row of ${account}` }] });
      if (name === "execute_zapier_write_action") return say({ account, status: "created", id: ZAP.calls.length });
      return say({ account, apps: ["google_sheets", "gmail"] });
    }
    return send(res, 200, { jsonrpc: "2.0", id: b.id, error: { code: -32601, message: "Method not found" } });
  }
  return send(res, 404, { error: "not found" });
}
