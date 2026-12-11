// Đầu ra của mọi builder Prism từ một mặt tiền dạng cdp.js, dùng chung cho cdp.js thật (tiến trình con) và gốc ghép
// theo tài khoản của Synchro (server/prismbuild.mjs), để hai bên được gọi y hệt nhau.
// Trả về { tên: chuỗi }. Lỗi của một builder cũng là một đầu ra ("ERR …"), vì hai bên phải lỗi giống nhau.
export function dumpBuilders(cdp, ch1Templates, cfg) {
  const out = {};
  const put = (name, f) => {
    try {
      const v = f();
      out[name] = typeof v === "string" ? v : JSON.stringify(v ?? null);
    } catch (e) {
      out[name] = `ERR ${e?.message ?? e}`;
    }
  };
  // Cấu hình đọc từ config.json (đường readConfig) và cấu hình truyền thẳng.
  put("readConfig", () => cdp.readConfig());
  put("resolveSystemLangNode", () => cdp.resolveSystemLangNode());
  put("uiSlice", () => ch1Templates.buildRuntimeUiSlicePayload(cdp.readConfig()));
  put("inject(file)", () => cdp.buildInjectExpression(null));
  put("inject(cfg)", () => cdp.buildInjectExpression(cfg));
  put("refresh(file)", () => cdp.buildConfigRefreshExpression(null));
  put("refresh(cfg)", () => cdp.buildConfigRefreshExpression(cfg));
  put("healthProbe", () => cdp.buildPageHealthProbeExpression());
  put("budget(file)", () => cdp.getChannelBudgetReport(null, { noDiskCache: true }));
  for (const ch of cdp.CHANNEL_REGISTRY) {
    put(`${ch.id}.shouldEnable(file)`, () => ch.shouldEnable(null));
    put(`${ch.id}.shouldEnable(cfg)`, () => ch.shouldEnable(cfg));
    // Cách chính upstream dựng mọi kênh với một cấu hình (registry.cjs getChannelBudgetReport).
    put(`${ch.id}.build(cfg)`, () => (ch.shouldEnable(cfg) ? ch._buildForReport(cfg, { noDiskCache: true }) : "(off)"));
    // Không truyền cfg: builder tự đọc config.json (các chỗ đọc readConfig() bất kể cfg).
    put(`${ch.id}.build(file)`, () => ch.build());
  }
  // Mọi hàm build*/shouldEnable* mà cdp.js xuất, gọi không tham số. buildRelaunchDialogCopy là hộp thoại mở lại chủ nhà
  // trên PC, theo ngôn ngữ của máy (không phải của tài khoản), không áp dụng trên web nên không so.
  for (const k of Object.keys(cdp).sort()) {
    if (typeof cdp[k] === "function" && /^(build|shouldEnable)/.test(k) && k !== "buildRelaunchDialogCopy") {
      put(`cdp.${k}()`, () => cdp[k]());
    }
  }
  return out;
}
