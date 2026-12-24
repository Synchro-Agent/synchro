// Đo bề mặt của Prism trên replica gốc (workbench của obsidian-prism, cổng 3390) bằng đúng các luật dùng cho Levitate,
// để tests/ui/levitate-fit.mjs biết lỗi nào có sẵn trong mã upstream. Chỉ giữ lỗi của phần do Prism dựng.
//
// Prism được tiêm sống bằng daemon của chính nó, như lượt B của tests/prism-ref/run.mjs: chạy trên bản chép của
// vendor/obsidian-prism trong thư mục tạm, HOME giả (không chạm ứng dụng thật trên máy) và chặn mạng ra ngoài. Replica
// tự tiêm (?prism=1) không đủ: thiếu Dock và trung tâm cài đặt.
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { sleep } from "../../lib/cdp.mjs";
import { fitExpr, markExpr, UNMARK } from "../../lib/fitrules.mjs";
import { launch, openChrome, waitHttp, writeHostPortFile } from "../../prism-ref/lib.mjs";
import { PRISM_READY, settlePrism } from "../../prism-ref/states.mjs";

const RB = process.env.REPLICA_URL ?? "http://127.0.0.1:3390/";
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../..");
const VENDOR = path.join(ROOT, "vendor/obsidian-prism");
const LANG = "vi_VN.UTF-8";
// Bốn lớp cỡ hộp thoại mà CSS thật của chủ nhà không có (xem REPLICA_DIALOG_SIZE ở tests/prism-ref/states.mjs).
const DIALOG = ".w-\\[860px\\]{width:860px}.h-\\[660px\\]{height:660px}"
  + ".max-h-\\[calc\\(100vh-64px\\)\\]{max-height:calc(100vh - 64px)}.w-\\[200px\\]{width:200px}";

const dock = async (t) => {
  if (!(await t.until("!!window.__agPrismDock", 45000))) throw new Error("daemon không giao Dock cho replica");
  await t.ev("document.activeElement?.blur?.()");
  await t.key("P", "KeyP", 80, 1 | 8);
  if (!(await t.until("window.__agPrismDock.getState().open", 10000))) throw new Error("Dock của replica không mở");
  await sleep(2000);
};
const settings = async (t) => {
  await t.ev(`(() => { const s = document.createElement("style"); s.textContent = ${JSON.stringify(DIALOG)};
    document.head.append(s);
    // click() thay cho chuột: ở cỡ hẹp thanh bên của replica có thể nằm ngoài màn hình.
    [...document.querySelectorAll("#ag-sidebar-pane button")].find((b) => b.textContent.trim() === "Settings").click();
    return 1; })()`);
  if (!(await t.until(`!!document.querySelector('#ag-settings-scrim [class*="ag-cs-"]')`, 45000))) {
    throw new Error("Prism không gắn vào hộp thoại Settings của replica");
  }
  await sleep(1500);
};
const VIEWS = [
  { id: "home", qs: "?view=home" },
  { id: "conv", qs: "?" },
  { id: "settings", qs: "?view=home", open: settings, opts: { scope: "#ag-settings-scrim" } },
  { id: "dock", qs: "?view=home", open: dock, opts: { scope: '[data-testid="ag-prism-dock-host"]' } },
];

/** @returns {Promise<string[]>} dấu của mọi lỗi mà bề mặt Prism trên replica đã có sẵn. */
export async function measureReplica({ shots, still, sign, sizes, themes }) {
  if (!(await waitHttp(RB, 5000))) throw new Error("replica chưa chạy ở " + RB);
  const tmp = mkdtempSync(path.join(os.tmpdir(), "levitate-fit-replica-"));
  const copy = path.join(tmp, "prism"), home = path.join(tmp, "home");
  cpSync(VENDOR, copy, { recursive: true,
    filter: (src) => !/^[/\\](\.bundle-cache(\.json)?|config\.json)$/.test(src.slice(VENDOR.length)) });
  const { createFreshInstallConfig } = createRequire(path.join(copy, "package.json"))("./src/config/schema.cjs");
  writeFileSync(path.join(copy, "config.json"), JSON.stringify(createFreshInstallConfig(), null, 2), { mode: 0o600 });
  const found = new Set();
  let chrome, daemon;
  try {
    chrome = await openChrome({ home, profile: path.join(tmp, "chrome"), extraArgs: ["--lang=vi-VN"] });
    writeHostPortFile(home, chrome.portFileText);
    const env = { ...process.env, HOME: home, LANG, LC_ALL: LANG };
    delete env.AG_CDP_PORT;
    daemon = launch(process.execPath, ["--import", path.join(ROOT, "tests/prism-ref/net-guard.mjs"),
      "sidecars/daemon/main.mjs", "--root", copy], { cwd: copy, env, log: path.join(shots, "replica-daemon.log") });
    const t = await chrome.newTab();
    await t.P("Page.enable"); await t.P("Runtime.enable");
    await t.P("Emulation.setLocaleOverride", { locale: "vi-VN" });
    for (const [w, h] of sizes) for (const theme of themes) {
      await t.size(w, h, w < 500);
      for (const v of VIEWS) {
        await t.navigate("about:blank");
        await t.navigate(RB + v.qs + (theme === "light" ? "&theme=light" : ""));
        if (!(await t.until(PRISM_READY, 90000))) throw new Error("Prism không gắn vào replica: " + v.id);
        await settlePrism(t);
        await sleep(2000);
        await v.open?.(t);
        await still(t);
        const r = await t.ev(fitExpr({ ...v.opts, sizeOnly: true }));
        if (r.missing) throw new Error("replica không có " + r.missing);
        const own = r.defects.filter((d) => d.who === "prism");
        for (const d of own) found.add(`${w}|${sign(d)}`);
        await t.ev(markExpr(own));
        await t.shot(path.join(shots, `replica-${v.id}-${w}-${theme}.png`));
        await t.ev(UNMARK);
        console.log(`  replica ${v.id} ${w}-${theme}: ${own.length} lỗi có sẵn`);
      }
    }
  } finally {
    await daemon?.stop();
    await chrome?.close();
    rmSync(tmp, { recursive: true, force: true });
  }
  return [...found].sort();
}
