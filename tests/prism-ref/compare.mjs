// So hai bản kiểm kê do run.mjs ghi (replica-<bộ tiêm>.json và code-<bộ tiêm>.json): tập biến __ag*, thuộc tính
// data-ag-* trên <html>/<body>, id và thứ tự <style>, số nút .ag-cs-* / #ag-prism-*, cfg của Prism, binding đã đặt và
// chuỗi binding đã gọi. Kết quả là danh sách khác biệt; các bước sau dùng cùng script để chứng minh /code = tham chiếu.
//
// Chạy: node tests/prism-ref/compare.mjs [thư mục kiểm kê] → in và ghi <thư mục>/compare.json
// PRISM_PARITY=1: so cùng trang /code khi daemon thật của upstream tiêm qua CDP (code-daemon.json, chạy run.mjs không
// PRISM_CODE) với khi Levitate tự giao qua đường truyền (code-transport.json, PRISM_CODE=transport), cả lần gắn đầu lẫn
// sau khi tải lại. Hiệu phải rỗng: mọi khác biệt (biến, thuộc tính, thứ tự và cỡ <style>, số nút, shadow root, cfg,
// binding đã đặt, binding đã gọi) được in ra và thoát 1.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const HERE = path.dirname(new URL(import.meta.url).pathname);
const DIR = process.argv[2] ?? path.resolve(HERE, "../../../../refs-run/inventory");

const load = (f) => JSON.parse(readFileSync(path.join(DIR, f), "utf8"));
/** Ảnh chụp kiểm kê dùng để so: sau khi tải lại nếu có (bộ tiêm đã giao từ đầu trang), không thì lần gắn đầu. */
const snap = (inv) => (inv.afterReopen?.attached ? { phase: "afterReopen", ...inv.afterReopen }
  : { phase: "firstAttach", ...inv.firstAttach });
const setDiff = (a, b) => ({ onlyReplica: a.filter((x) => !b.includes(x)), onlyCode: b.filter((x) => !a.includes(x)) });
const styleIds = (s) => s.styles.filter((x) => x.id.startsWith("ag-") || x.id.startsWith("agcs")).map((x) => x.id);

function compare(name) {
  const rep = snap(load(`replica-${name}.json`)), code = snap(load(`code-${name}.json`));
  const keys = (o) => Object.keys(o ?? {});
  // Biến có tên nhưng giá trị undefined không do Prism đặt (vd. thuộc tính chặn ghi đè của bộ chụp trên /code).
  const defined = (g) => keys(g).filter((k) => g[k] !== "undefined");
  const cfgKeys = [...new Set([...keys(rep.cfg), ...keys(code.cfg)])].sort();
  const cfgDiff = cfgKeys.filter((k) => JSON.stringify(rep.cfg?.[k]) !== JSON.stringify(code.cfg?.[k]))
    .map((k) => ({ key: k, replica: rep.cfg?.[k], code: code.cfg?.[k] }));
  const attrs = (o) => keys(o).filter((k) => k.startsWith("data-ag"));
  const attrVal = (side, k) => side.html?.[k];
  const htmlAttrDiff = [...new Set([...attrs(rep.html), ...attrs(code.html)])].sort()
    .filter((k) => attrVal(rep, k) !== attrVal(code, k))
    .map((k) => ({ attr: k, replica: rep.html?.[k], code: code.html?.[k] }));
  const calls = (inv) => (inv.bindingCalls ?? []).map((c) => `${c.name}:${c.action}`);
  return {
    phases: { replica: rep.phase, code: code.phase },
    globals: setDiff(defined(rep.globals), defined(code.globals)),
    htmlDataAg: htmlAttrDiff,
    bodyClass: { replica: rep.body?.class ?? "", code: code.body?.class ?? "" },
    prismStyleOrder: { replica: styleIds(rep), code: styleIds(code),
      same: styleIds(rep).join() === styleIds(code).join() },
    agCsNodes: { replica: rep.agCs?.nodes, code: code.agCs?.nodes },
    agPrismIds: setDiff(rep.agPrismIds?.ids ?? [], code.agPrismIds?.ids ?? []),
    cfg: cfgDiff,
    bindingsArmed: setDiff(load(`replica-${name}.json`).bindingsArmed ?? [],
      load(`code-${name}.json`).bindingsArmed ?? []),
    bindingCallsAtBoot: { replica: calls(rep), code: calls(code) },
  };
}

/** Bộ nhớ tạm mà thanh đo và bộ đọc hạn mức chỉ tạo khi có ai hỏi lần đầu. Ở lần gắn đầu, Levitate gắn sớm hơn CDP
 *  (tab nối ngay lúc trang dựng, còn daemon qua CDP quét tab theo nhịp), nên thứ tự hỏi khác nhau. Sau khi tải lại hai
 *  cách giao cùng thứ tự; chỉ còn __agPrismAgentMgrMiss, trí nhớ 15 giây "vừa rồi chưa tìm thấy bộ quản lý hội thoại",
 *  có hay không tùy lần đọc đầu rơi trước hay sau khi trang vẽ xong, và Prism tự xóa khi tìm thấy. */
const MISS = "__agPrismAgentMgrMiss";
const LAZY = {
  firstAttach: ["__agPrismMetricsInflight", "__agPrismMetricsLast", "__agPrismStoreRef", "__agPrismTrajPreCheck", MISS],
  afterReopen: [MISS],
};
/** Thẻ cảnh báo bộ nhớ và dung lượng của máy đang chạy ứng dụng gốc (storage guard): daemon thật hiện nó khi chính máy
 *  thử thiếu bộ nhớ. Trên web không có máy nào để dọn nên Levitate không hẹn giờ phần này. */
const MACHINE = ["ag-prism-storage-guard", "ag-prism-storage-guard-css"];

/** Hiệu hai ảnh chụp /code: mỗi dòng là một khác biệt; rỗng nghĩa là hai cách giao cho ra cùng một trang. */
function parity() {
  const real = load("code-daemon.json"), own = load("code-transport.json"), rows = [];
  const diff = (where, a, b) => {
    for (const k of new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])) {
      if (JSON.stringify(a?.[k]) === JSON.stringify(b?.[k])) continue;
      rows.push({ where, key: k, cdp: a?.[k], levitate: b?.[k] });
    }
  };
  const bytes = (s) => Object.fromEntries(s.styles.filter((x) => x.id.startsWith("ag")).map((x) => [x.id, x.bytes]));
  for (const ph of ["firstAttach", "afterReopen"]) {
    const a = real[ph], b = own[ph];
    diff(ph + ".attached", { attached: a.attached }, { attached: b.attached });
    const eager = (g) => Object.fromEntries(Object.entries(g).filter(([k]) => !LAZY[ph].includes(k)));
    diff(ph + ".globals", eager(a.globals), eager(b.globals));
    diff(ph + ".html", a.html, b.html);
    diff(ph + ".body", a.body, b.body);
    diff(ph + ".cfg", a.cfg, b.cfg);
    const web = (ids) => ids.filter((x) => !MACHINE.includes(x));
    const onWeb = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => !MACHINE.includes(k)));
    diff(ph + ".styles", { order: web(styleIds(a)), ...onWeb(bytes(a)) }, { order: web(styleIds(b)), ...bytes(b) });
    diff(ph + ".classes", Object.fromEntries(a.agCs.top), Object.fromEntries(b.agCs.top));
    diff(ph + ".ids", { ids: web(a.agPrismIds.ids) }, { ids: web(b.agPrismIds.ids) });
    diff(ph + ".shadow", { styles: a.shadowStyles }, { styles: b.shadowStyles });
    // Tập lời gọi, không phải thứ tự: hai cách giao lệch nhau vài chục mili giây nên các lời gọi song song xen kẽ khác.
    const calls = (s) => ({ set: [...new Set((s.bindingCalls ?? []).map((c) => `${c.name}:${c.action}`))].sort() });
    diff(ph + ".bindingCalls", calls(a), calls(b));
  }
  diff("bindingsArmed", { list: real.bindingsArmed }, { list: own.bindingsArmed });
  return rows;
}

if (process.env.PRISM_PARITY) {
  const rows = parity();
  writeFileSync(path.join(DIR, "parity.json"), JSON.stringify(rows, null, 2) + "\n");
  for (const r of rows) console.log("KHÁC ", r.where, r.key, "| CDP:", JSON.stringify(r.cdp), "| Levitate:",
    JSON.stringify(r.levitate));
  console.log(rows.length ? `${rows.length} khác biệt` : "đạt  kiểm kê /code qua đường truyền = daemon thật qua CDP");
  process.exit(rows.length ? 1 : 0);
}

const out = {};
for (const name of ["inject", "daemon"]) {
  try { out[name] = compare(name); }
  catch (e) { out[name] = { error: String(e.message) }; console.error("[prism-ref] so sánh", name, e); }
}
writeFileSync(path.join(DIR, "compare.json"), JSON.stringify(out, null, 2) + "\n");
console.log(JSON.stringify(out, null, 2));
