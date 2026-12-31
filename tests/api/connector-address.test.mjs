// Thêm connector mà gõ sai địa chỉ: báo ngay "không tìm thấy địa chỉ", không đổ cho nhà cung cấp sau 8 giây. Nhà cung
// cấp hỏng thật thì vẫn báo là sự cố của họ. Chạy mã thật trên cơ sở dữ liệu tạm, fetch do bài thử đóng vai.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(x).slice(0, 500));
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-addr-"));
Object.assign(process.env, { DATA_DIR: tmp, DATA_KEY: "addr-key", MCP_ALLOW_PRIVATE: "1", NODE_ENV: "development" });
const { connectors: C, authstore: AS, "i18n-server": TR } = await loadTs(["connectors", "authstore", "i18n-server"]);
const user = AS.createUser({ email: "o@addr.test", name: "O", verified: true });
const real = globalThis.fetch;
let calls = 0;
const failWith = (code) => {
  calls = 0;
  // Chỉ đếm lời gọi tới địa chỉ MCP; việc tìm logo ở trang chủ chạy song song không tính.
  globalThis.fetch = async (u) => {
    if (String(u).endsWith("/mcp")) calls++;
    throw Object.assign(new TypeError("fetch failed"), { cause: { code } });
  };
};
const add = async () => {
  const t = Date.now();
  const input = { name: "Sai", url: "https://mcp.khong-co-that.example/mcp" };
  const e = await C.addConnector(new Request("http://localhost/"), user.id, input).then(() => null, (x) => x);
  return { e, ms: Date.now() - t };
};
try {
  failWith("ENOTFOUND");
  const typo = await add();
  const said = "Không tìm thấy địa chỉ mcp.khong-co-that.example. Hãy kiểm tra lại chính tả.";
  ok(typo.e?.message === said, "tên miền không có thật: nói rõ và bảo kiểm tra chính tả", typo.e?.message);
  ok(typo.ms < 1500 && calls <= 2, `báo ngay, không thử lại (${typo.ms} ms, ${calls} lần gọi)`);
  ok(TR.trOn(said, "en") === "Address mcp.khong-co-that.example not found. Check the spelling.", "có bản tiếng Anh",
    TR.trOn(said, "en"));
  failWith("ECONNRESET");
  const down = await add();
  ok(/tạm thời không phản hồi/.test(down.e?.message ?? ""), "máy chủ có thật mà rớt mạng: vẫn báo sự cố tạm thời",
    down.e?.message);
} finally {
  globalThis.fetch = real;
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass}/${pass + fail} đạt`);
process.exit(fail ? 1 : 0);
