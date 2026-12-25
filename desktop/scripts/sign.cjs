// Bước ký của electron-builder (mac.sign). synchro-sim nạp mã của Xcode và điều khiển máy giả lập, không cần quyền nào
// của Electron: ký riêng với danh sách quyền rỗng, để macOS chỉ cho nó nạp thư viện do Apple ký. Phần còn lại ký như
// thường.
const { join } = require("node:path");

const SIM = join("Contents", "MacOS", "synchro-sim");
const bare = join(__dirname, "..", "build", "entitlements.sim.plist");

exports.SIM = SIM;
exports.bare = bare;
exports.default = async function sign(opts) {
  const { signAsync } = await import("@electron/osx-sign");
  const usual = opts.optionsForFile;
  await signAsync({ ...opts, optionsForFile: (f) => {
    const o = usual?.(f) ?? {};
    return f.endsWith(SIM) ? { ...o, entitlements: bare } : o;
  } });
};
