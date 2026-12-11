// So hai bản kiểm kê do run.mjs ghi (replica-<bộ tiêm>.json và code-<bộ tiêm>.json): tập biến __ag*, thuộc tính
// data-ag-* trên <html>/<body>, id và thứ tự <style>, số nút .ag-cs-* / #ag-prism-*, cfg của Prism, binding đã đặt và
// chuỗi binding đã gọi. Kết quả là danh sách khác biệt; các bước sau dùng cùng script để chứng minh /code = tham chiếu.
//
// Chạy: node tests/prism-ref/compare.mjs [thư mục kiểm kê] → in và ghi <thư mục>/compare.json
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

const out = {};
for (const name of ["inject", "daemon"]) {
  try { out[name] = compare(name); }
  catch (e) { out[name] = { error: String(e.message) }; console.error("[prism-ref] so sánh", name, e); }
}
writeFileSync(path.join(DIR, "compare.json"), JSON.stringify(out, null, 2) + "\n");
console.log(JSON.stringify(out, null, 2));
