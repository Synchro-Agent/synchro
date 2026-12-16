// Kiểm kê dấu vết Prism trên một trang (chạy trong trang qua Runtime.evaluate): biến toàn cục __ag*, thuộc tính
// data-ag-* trên <html>/<body>, id và thứ tự <style>/<link rel=stylesheet>, số phần tử .ag-cs-* và #ag-prism-*
// (gồm cả trong shadow root mở), __agPrism.getState().cfg. Kết quả là dữ liệu để so trang chủ nhà với replica gốc.

export const INVENTORY_EXPR = `(() => {
  const W = window, D = document;
  const kind = (v) => {
    if (typeof v !== 'function') return v === null ? 'null' : typeof v;
    try { return /\\[native code\\]/.test(Function.prototype.toString.call(v)) ? 'native-fn' : 'function'; }
    // Proxy / hàm bị khoá toString thì không xét được nguồn gốc: ghi là hàm thường.
    catch { return 'function'; }
  };
  const globals = {};
  for (const k of Object.getOwnPropertyNames(W).filter((n) => n.startsWith('__ag')).sort()) {
    // Getter ném lỗi khi đọc: ghi nhận là không đọc được thay vì bỏ qua tên đó.
    try { globals[k] = kind(W[k]); } catch { globals[k] = 'unreadable'; }
  }
  const attrs = (el) => el ? Object.fromEntries([...el.attributes]
    .filter((a) => a.name.startsWith('data-ag') || a.name === 'class')
    .map((a) => [a.name, a.value.length > 200 ? a.value.slice(0, 200) + '…' : a.value])) : null;
  const roots = [D];
  const seen = new Set();
  for (let i = 0; i < roots.length; i++) {
    for (const el of roots[i].querySelectorAll('*')) {
      if (el.shadowRoot && !seen.has(el.shadowRoot)) { seen.add(el.shadowRoot); roots.push(el.shadowRoot); }
    }
  }
  const sheetsOf = (root) => [...root.querySelectorAll('style, link[rel="stylesheet"]')].map((n) => ({
    tag: n.tagName.toLowerCase(), id: n.id || '', href: n.tagName === 'LINK' ? (n.getAttribute('href') || '') : '',
    bytes: n.tagName === 'STYLE' ? (n.textContent || '').length : 0, inHead: n.parentNode === D.head,
  }));
  const styles = sheetsOf(D);
  const shadowStyles = roots.slice(1).map((r, i) => ({
    host: (r.host.id ? '#' + r.host.id : r.host.tagName.toLowerCase()) + (r.host.className && typeof r.host.className
      === 'string' ? '.' + r.host.className.trim().split(/\\s+/).slice(0, 3).join('.') : ''),
    adopted: (r.adoptedStyleSheets || []).length, styles: sheetsOf(r).map((s) => s.id || s.tag),
  }));
  const classCount = {}, ids = [];
  let agCsNodes = 0, prismIdNodes = 0;
  for (const r of roots) {
    for (const el of r.querySelectorAll('*')) {
      let hit = false;
      for (const c of el.classList || []) {
        if (c.startsWith('ag-cs-')) { classCount[c] = (classCount[c] || 0) + 1; hit = true; }
      }
      if (hit) agCsNodes++;
      if (el.id && el.id.startsWith('ag-prism-')) { prismIdNodes++; ids.push(el.id); }
    }
  }
  let cfg = null, cfgErr = '';
  try {
    const api = W.__agPrism || W.__agClaudeStyle;
    const st = api && typeof api.getState === 'function' ? api.getState() : null;
    cfg = st && st.cfg ? JSON.parse(JSON.stringify(st.cfg)) : null;
  } catch (e) { cfgErr = String(e && e.message || e); }
  return {
    url: location.href, title: D.title, readyState: D.readyState,
    globals, html: attrs(D.documentElement), body: attrs(D.body),
    adoptedSheets: (D.adoptedStyleSheets || []).length,
    styles, shadowRoots: shadowStyles.length, shadowStyles,
    agCs: { nodes: agCsNodes, classes: Object.keys(classCount).length,
      top: Object.entries(classCount).sort((a, b) => b[1] - a[1]).slice(0, 60) },
    agPrismIds: { nodes: prismIdNodes, ids: [...new Set(ids)].sort() },
    homePanel: D.querySelector('.ag-cs-home-panel')?.innerText ?? '',
    cfg, cfgErr,
  };
})()`;

/**
 * Tên mọi binding CDP mà bộ tiêm upstream có thể đặt: hằng *_BINDING của cdp.js (inject.js dùng) và của
 * src/daemon/constants.mjs (daemon dùng), đọc từ bản chép upstream, không gõ tay.
 */
export async function upstreamBindingNames(cdp, constantsUrl) {
  const daemon = await import(constantsUrl);
  const names = new Set();
  for (const mod of [cdp, daemon]) {
    for (const [k, v] of Object.entries(mod)) if (/_BINDING$/.test(k) && typeof v === "string" && v) names.add(v);
  }
  return [...names].sort();
}

/**
 * Ghi lại các lần trang gọi binding. Chỉ đăng ký tên đã là hàm native trong trang (tức bộ tiêm đã thêm), để phiên kiểm
 * kê không tạo ra binding mà upstream không đặt; hàm thường của trang (vd. bộ giả của replica) thì không đụng tới.
 * Trả { calls, armed } — armed là danh sách tên đã nghe.
 */
export async function recordBindings(tab, names) {
  const calls = [], armed = [];
  tab.on("Runtime.bindingCalled", (p) => {
    if (!armed.includes(p.name)) return;
    let action = "";
    try { const j = JSON.parse(p.payload); action = j.action || (j.key ? "set:" + j.key : ""); }
    catch { action = "(payload không phải JSON)"; }
    calls.push({ t: Date.now(), name: p.name, action, bytes: String(p.payload || "").length });
  });
  for (const n of names) {
    const k = await tab.ev(`(() => { const f = window[${JSON.stringify(n)}]; return typeof f === 'function' &&
      /\\[native code\\]/.test(Function.prototype.toString.call(f)); })()`).catch((e) => {
      console.warn("[prism-ref] không xét được binding", n, e.message);
      return false;
    });
    if (!k) continue;
    await tab.P("Runtime.addBinding", { name: n });
    armed.push(n);
  }
  return { calls, armed };
}
