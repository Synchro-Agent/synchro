// Chỉ vào phần tử trên trang đang mở trong trình duyệt của workspace, để khung Xem trước của Levitate chỉnh được trang
// do máy chủ thử dựng. Bộ chỉ phần tử chạy trong một thế giới JavaScript riêng: mã của trang không thấy nó, không gọi
// được nó và không giả được tin của nó. Nó chỉ báo người dùng chỉ vào đâu; không ghi tệp nào.
// Dịch vụ thật chạy từ một thư mục chỉ có mã của nó (ops/setup.sh chép picker.mjs vào cạnh đây); chạy thử trên máy thì
// lấy thẳng từ kho mã.
const { pagePicker } = await import("./picker.mjs").catch((e) => {
  if (e.code !== "ERR_MODULE_NOT_FOUND") throw e;
  return import("../shared/visualedit/picker.mjs");
});

const WORLD = "synchro-pick", SAY = "synchroPickSay";
const warn = (what) => (e) => { if (process.env.SYNCHRO_BROWSER_DEBUG)
  console.log(`[browser] pick ${what}: ${e.message}`); };

/** send: gửi một tin của bộ chỉ phần tử cho người xem. */
export function pickBridge(send) {
  let cdp = null, on = false, props = [], scheme = "", ctx = 0;
  const run = async (expression) => {
    if (!cdp || !ctx) return null;
    const r = await cdp.send("Runtime.evaluate", { contextId: ctx, expression, returnByValue: true }, 5000);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result?.value ?? null;
  };
  const media = (c) => c.send("Emulation.setEmulatedMedia",
    { features: [{ name: "prefers-color-scheme", value: scheme }] }).catch(warn("media"));
  // Trang vừa nạp: tạo lại thế giới riêng rồi báo người xem, họ chọn lại đúng phần tử cũ.
  const put = async (c) => {
    ctx = 0;
    const { frameTree } = await c.send("Page.getFrameTree");
    const w = await c.send("Page.createIsolatedWorld", { frameId: frameTree.frame.id, worldName: WORLD });
    // Sau khi thế giới đã có: Chrome chỉ gắn hàm này vào những thế giới đang tồn tại lúc gọi.
    await c.send("Runtime.addBinding", { name: SAY, executionContextName: WORLD });
    if (c !== cdp || !on) return;
    ctx = w.executionContextId;
    await run(`globalThis.__pick??=(${String(pagePicker)})((m)=>${SAY}(JSON.stringify(m)),`
      + `${JSON.stringify({ props })});0`);
    send({ t: "ready", rev: "" });
  };
  const shot = async () => {
    const r = await run(`(()=>{const e=__pick({t:"shot"});if(!e)return null;const r=e.getBoundingClientRect();
      return{x:r.x+scrollX,y:r.y+scrollY,width:Math.min(r.width,2000),height:Math.min(r.height,2000)}})()`);
    if (!r || r.width < 1 || r.height < 1) return "";
    const { data } = await cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 80,
      clip: { ...r, scale: Math.min(1, 1400 / Math.max(r.width, r.height)) } });
    return `data:image/jpeg;base64,${data}`;
  };
  return {
    /** Màn hình vừa gắn vào một tab. */
    follow(c) {
      cdp = c; ctx = 0;
      c.on("Runtime.bindingCalled", (p) => {
        if (c !== cdp || p.name !== SAY || p.executionContextId !== ctx || p.payload.length > 200_000) return;
        send(JSON.parse(p.payload));
      });
      c.on("Page.loadEventFired", () => { if (c === cdp && on) put(c).catch(warn("put")); });
      if (scheme) void media(c);
      if (on) put(c).catch(warn("put"));
    },
    /** Tin của người xem. */
    async take(m) {
      // Trang vừa chuyển đi thì lệnh hỏng là thường; trang mới tới sẽ báo "ready" và khung chỉnh chọn lại.
      await this.apply(m).catch(warn(m.t));
    },
    async apply(m) {
      if (m.t === "scheme") {
        scheme = m.v === "dark" || m.v === "light" ? m.v : "";
        if (cdp) await media(cdp);
      } else if (m.t === "begin") {
        on = true;
        props = (Array.isArray(m.props) ? m.props : []).filter((p) => /^[a-z-]{1,40}$/.test(p)).slice(0, 40);
        if (cdp) await put(cdp);
      } else if (m.t === "end") {
        on = false;
        await run(`__pick({t:"on",on:false});0`);
      } else if (m.t === "shot") {
        send({ t: "shot", jpeg: await shot().catch((e) => { warn("shot")(e); return ""; }) });
      } else if (on) await run(`__pick(${JSON.stringify(m)});0`);
    },
  };
}
