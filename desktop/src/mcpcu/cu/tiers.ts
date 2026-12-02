// Mức của ứng dụng cho computer use, tự động hóa và mở app. Danh sách nằm trong mã:
// - hard: không bao giờ thao tác, không mở khóa được (chính Synchro, hộp mật khẩu và xác thực của macOS);
// - blocked: mặc định chặn (quản lý mật khẩu, Cài đặt hệ thống, ngân hàng, chứng khoán, ví tiền mã hóa), để mật khẩu,
//   tiền và cài đặt hệ thống không bao giờ bị thao tác thay người dùng;
// - terminal: chỉ chụp màn hình. Một cú click thường cũng đủ để chạy lệnh trong terminal (Shell › Lệnh mới…, Sửa ›
//   Dán sau khi Synchro vừa ghi bộ nhớ tạm), nên mọi việc shell phải đi qua shell_run để được phân loại và duyệt;
// - view: chỉ chụp màn hình (trình duyệt: dùng browser_* qua tiện ích Chrome; sàn giao dịch);
// - code: ứng dụng tự chạy được mã hay mở được app khác (Script Editor, Automator, Phím tắt, VS Code, Cursor,
//   JetBrains, Xcode, Raycast, Alfred, Spotlight…). Click và cuộn được duyệt theo phiên, không có "luôn"; gõ phím,
//   chuột phải, kéo, bấm nút hay chọn menu bằng Trợ năng là lớp nguy hiểm, hỏi từng lần, vì đó chính là cách bấm Run;
// - full: mọi app khác.

export type Tier = "hard" | "blocked" | "terminal" | "view" | "code" | "full";
export type AppRef = { bundleId?: string | null; name?: string | null };
export type TierInfo = { tier: Tier; reason: string; unblocked: boolean };
export type TierOverrides = {
  // Bundle id người dùng đã mở khóa (chỉ áp dụng cho mức blocked, không bao giờ cho hard).
  unblocked: string[];
  // App người dùng tự thêm vào danh sách chặn (theo bundle id hoặc tên).
  blocked: { bundleId?: string; name?: string }[];
};

export const SELF_BUNDLES = ["nz.net.synchro.desktop", "com.github.electron"];

const HARD: { ids: string[]; prefixes: string[]; names: RegExp } = {
  ids: [
    ...SELF_BUNDLES,
    "com.apple.securityagent",
    "com.apple.usernotificationcenter",
    "com.apple.coreservices.uiagent",
    "com.apple.loginwindow",
    "com.apple.screensaver.engine",
  ],
  prefixes: ["com.apple.localauthentication", "nz.net.synchro."],
  names: /^(synchro|loginwindow|securityagent)$/i,
};

const BLOCKED_IDS: Record<string, string> = {
  "com.apple.keychainaccess": "quản lý mật khẩu",
  "com.apple.passwords": "quản lý mật khẩu",
  "com.agilebits.onepassword7": "quản lý mật khẩu",
  "com.1password.1password": "quản lý mật khẩu",
  "com.bitwarden.desktop": "quản lý mật khẩu",
  "com.lastpass.lastpass": "quản lý mật khẩu",
  "com.dashlane.dashlanephonefinal": "quản lý mật khẩu",
  "com.dashlane.dashlane": "quản lý mật khẩu",
  "com.keepassxc.keepassxc": "quản lý mật khẩu",
  "in.sinew.enpass-desktop": "quản lý mật khẩu",
  "com.apple.systempreferences": "Cài đặt hệ thống",
  "com.apple.settings": "Cài đặt hệ thống",
  "com.apple.directoryutility": "Cài đặt hệ thống",
  "com.apple.diskutility": "Cài đặt hệ thống",
  "com.ledger.live": "ví tiền mã hóa",
  "com.electron.ledger-live": "ví tiền mã hóa",
  "io.trezor.suite": "ví tiền mã hóa",
  "com.exodus.exodus": "ví tiền mã hóa",
  "org.electrum.electrum": "ví tiền mã hóa",
  "com.webull.desktop.v1": "chứng khoán",
  "com.interactivebrokers.tws": "chứng khoán",
  "com.tdameritrade.thinkorswim": "chứng khoán",
};
// Tên app gợi ý ngân hàng, chứng khoán, ví tiền mã hóa, mật khẩu: chặn theo tên khi bundle id không có trong danh sách.
// Khớp từ đầu một từ (trước nó không phải chữ cái) để "acb" không khớp "MacBook".
const BLOCKED_WORDS = [
  "bank", "banking", "ngân hàng", "vietcombank", "techcombank", "vietinbank", "bidv", "agribank", "vpbank", "mbbank",
  "tpbank", "acb", "sacombank", "momo", "zalopay", "vnpay", "paypal", "wallet", "ví", "ledger", "trezor", "metamask",
  "electrum", "exodus", "keychain", "password", "mật khẩu", "1password", "bitwarden", "lastpass", "dashlane", "keepass",
  "chứng khoán", "securities", "broker", "thinkorswim", "system settings", "system preferences", "cài đặt hệ thống",
];
const BLOCKED_NAME = new RegExp(`(^|[^\\p{L}\\p{N}])(${BLOCKED_WORDS.join("|")})`, "iu");

const TERMINAL_IDS = new Set([
  "com.apple.terminal",
  "com.googlecode.iterm2",
  "dev.warp.warp-stable",
  "dev.warp.warp",
  "com.mitchellh.ghostty",
  "net.kovidgoyal.kitty",
  "org.alacritty",
  "io.alacritty",
  "co.zeit.hyper",
  "com.github.wez.wezterm",
  "com.raphaelamorim.rio",
]);
const TERMINAL_NAME = /^(terminal|iterm2?|warp|ghostty|kitty|alacritty|hyper|wezterm|rio)$/i;

const CODE_IDS = new Set([
  "com.apple.scripteditor2",
  "com.apple.automator",
  "com.apple.automator.runner",
  "com.apple.shortcuts",
  "com.apple.shortcuts.events",
  "com.apple.dt.xcode",
  "com.apple.activitymonitor",
  "com.microsoft.vscode",
  "com.microsoft.vscodeinsiders",
  "com.visualstudio.code.oss",
  "com.vscodium",
  "com.todesktop.230313mzl4w4u92",
  "com.exafunction.windsurf",
  "dev.zed.zed",
  "com.sublimetext.4",
  "com.sublimetext.3",
  "com.panic.nova",
  "com.macromates.textmate",
  "com.google.android.studio",
  "com.raycast.macos",
  "com.runningwithcrayons.alfred",
  "com.runningwithcrayons.alfred-preferences",
  "com.stairways.keyboardmaestro.editor",
  "com.stairways.keyboardmaestro.engine",
  "org.hammerspoon.hammerspoon",
  "com.hegenberg.bettertouchtool",
  "com.latenightsw.scriptdebugger8",
  "com.docker.docker",
  // Bảng Spotlight giữ bàn phím mà không lên trước: gõ vào đó là mở app, chạy phím tắt.
  "com.apple.spotlight",
]);
// JetBrains có hàng chục IDE (IntelliJ, PyCharm, WebStorm…), đều có terminal và nút Run.
const CODE_PREFIXES = ["com.jetbrains."];
const CODE_NAME = new RegExp(
  "^(script editor|trình soạn thảo tập lệnh|automator|shortcuts|phím tắt|xcode|activity monitor|" +
    "giám sát hoạt động|visual studio code|code|vscodium|cursor|windsurf|zed|sublime text|nova|textmate|" +
    "android studio|raycast|alfred( \\d+)?|keyboard maestro( engine)?|hammerspoon|bettertouchtool|" +
    "script debugger|docker( desktop)?|intellij idea.*|pycharm.*|webstorm|goland|rider|clion|phpstorm|rubymine|" +
    "datagrip|fleet|spotlight)$",
  "i",
);

const VIEW_IDS = new Set([
  "com.google.chrome",
  "com.google.chrome.beta",
  "com.google.chrome.dev",
  "com.google.chrome.canary",
  "com.apple.safari",
  "com.apple.safaritechnologypreview",
  "org.mozilla.firefox",
  "org.mozilla.firefoxdeveloperedition",
  "com.microsoft.edgemac",
  "com.brave.browser",
  "company.thebrowser.browser",
  "com.operasoftware.opera",
  "com.vivaldi.vivaldi",
  "app.zen-browser.zen",
  "org.chromium.chromium",
  "com.binance.binancedesktop",
  "com.coinbase.desktop",
]);
const VIEW_NAME =
  /^(google chrome|safari|firefox|microsoft edge|brave browser|arc|opera|vivaldi|zen|chromium|binance|coinbase)$/i;

const lc = (s?: string | null) => (s ?? "").trim().toLowerCase();

function isHard(app: AppRef): boolean {
  const id = lc(app.bundleId);
  if (id && (HARD.ids.includes(id) || HARD.prefixes.some((p) => id.startsWith(p)))) return true;
  return HARD.names.test(lc(app.name));
}

function builtinBlocked(app: AppRef): string | null {
  const id = lc(app.bundleId);
  if (id && BLOCKED_IDS[id]) return BLOCKED_IDS[id];
  const name = lc(app.name);
  if (name && BLOCKED_NAME.test(name)) return "ứng dụng nhạy cảm";
  return null;
}

function userBlocked(app: AppRef, o: TierOverrides): boolean {
  const id = lc(app.bundleId);
  const name = lc(app.name);
  return o.blocked.some((b) => (b.bundleId && lc(b.bundleId) === id) || (b.name && lc(b.name) === name));
}

/** Mức của một app. Mở khóa chỉ gỡ được mức blocked mặc định; app hard hay app người dùng tự chặn thì không. */
export function tierOf(app: AppRef, o: TierOverrides = { unblocked: [], blocked: [] }): TierInfo {
  if (isHard(app)) return { tier: "hard", reason: "ứng dụng hệ thống hoặc của chính Synchro", unblocked: false };
  if (userBlocked(app, o)) return { tier: "blocked", reason: "bạn đã chặn ứng dụng này", unblocked: false };
  const id = lc(app.bundleId);
  const why = builtinBlocked(app);
  if (why) {
    if (id && o.unblocked.map(lc).includes(id)) return { tier: "full", reason: why, unblocked: true };
    return { tier: "blocked", reason: why, unblocked: false };
  }
  if ((id && TERMINAL_IDS.has(id)) || TERMINAL_NAME.test(lc(app.name))) {
    return { tier: "terminal", reason: "terminal", unblocked: false };
  }
  if ((id && (CODE_IDS.has(id) || CODE_PREFIXES.some((p) => id.startsWith(p)))) || CODE_NAME.test(lc(app.name))) {
    return { tier: "code", reason: "ứng dụng chạy được lệnh hoặc mã", unblocked: false };
  }
  if ((id && VIEW_IDS.has(id)) || VIEW_NAME.test(lc(app.name))) {
    return { tier: "view", reason: "trình duyệt hoặc sàn giao dịch", unblocked: false };
  }
  return { tier: "full", reason: "", unblocked: false };
}

// see: chụp, đọc cây giao diện, đưa lên trước. pointer: click trái, cuộn. rich: chuột phải, kéo thả, bấm nút hay chọn
// menu bằng Trợ năng, thoát app. keys: gõ phím, đặt giá trị ô nhập.
export type Need = "see" | "pointer" | "rich" | "keys";
const ALLOW: Record<Tier, Need[]> = {
  hard: [],
  blocked: [],
  terminal: ["see"],
  view: ["see"],
  code: ["see", "pointer", "rich", "keys"],
  full: ["see", "pointer", "rich", "keys"],
};

/** Lý do từ chối (tiếng Việt, đưa thẳng cho model) hoặc null nếu mức của app cho phép việc này. */
export function refusal(info: TierInfo, need: Need, name: string): string | null {
  if (ALLOW[info.tier].includes(need)) return null;
  switch (info.tier) {
    case "hard":
      return `Synchro không bao giờ thao tác trong ${name} (${info.reason}).`;
    case "blocked":
      return `${name} bị chặn (${info.reason}) để bảo vệ mật khẩu, tiền và cài đặt hệ thống; nhờ người dùng tự làm.`;
    case "view":
      return (
        `${name} chỉ cho xem, không cho click hay gõ. Với trang web, hãy dùng công cụ browser_* ` +
        "qua tiện ích Chrome của Synchro."
      );
    case "terminal":
      return `${name} là terminal: Synchro chỉ được xem, không click hay gõ. Hãy chạy lệnh bằng shell_run.`;
    default:
      return null;
  }
}

/** Bundle id của mọi app hard hoặc blocked trong danh sách: helper bỏ cửa sổ của chúng khỏi ảnh chụp màn hình. */
export function hiddenBundles(o: TierOverrides): string[] {
  const unblocked = new Set(o.unblocked.map(lc));
  const ids = [...HARD.ids, ...Object.keys(BLOCKED_IDS).filter((id) => !unblocked.has(id))];
  for (const b of o.blocked) if (b.bundleId) ids.push(lc(b.bundleId));
  return [...new Set(ids)];
}

// Bộ lọc helper áp cho từng app lúc chụp, kể cả app vừa mở sau lần liệt kê gần nhất: theo bundle id, theo tên khớp
// mẫu nhạy cảm (ngân hàng, ví… có bundle id chưa có trong danh sách), theo tên người dùng tự chặn. App đã mở khóa
// (keepBundles) thì vẫn hiện để Synchro thao tác được.
export type CaptureFilter = {
  excludeBundles: string[];
  excludeNamePattern: string;
  excludeNames: string[];
  keepBundles: string[];
  hardNamePattern: string;
};

export function captureFilter(o: TierOverrides): CaptureFilter {
  return {
    excludeBundles: hiddenBundles(o),
    excludeNamePattern: BLOCKED_NAME.source,
    excludeNames: o.blocked.filter((b) => b.name).map((b) => lc(b.name)),
    keepBundles: o.unblocked.map(lc),
    hardNamePattern: HARD.names.source,
  };
}

/** App có bị giấu khỏi ảnh chụp và danh sách cửa sổ không (mức hard hoặc blocked, theo cả tên lẫn bundle id). */
export function isHidden(app: AppRef, o: TierOverrides): boolean {
  const t = tierOf(app, o).tier;
  return t === "hard" || t === "blocked";
}

/** Các danh sách mức ứng dụng có sẵn (kiểm thử đọc để chắc danh sách chặn không rỗng). */
export function builtinLists(): {
  hard: string[];
  blocked: [string, string][];
  terminal: string[];
  view: string[];
  code: string[];
} {
  return {
    hard: [...HARD.ids],
    blocked: Object.entries(BLOCKED_IDS),
    terminal: [...TERMINAL_IDS],
    view: [...VIEW_IDS],
    code: [...CODE_IDS],
  };
}

export function sanitizeOverrides(raw: unknown): TierOverrides {
  const o = (raw && typeof raw === "object" ? raw : {}) as Partial<TierOverrides>;
  const ids = Array.isArray(o.unblocked) ? o.unblocked.filter((x): x is string => typeof x === "string") : [];
  const blocked = Array.isArray(o.blocked)
    ? o.blocked
        .filter((b) => b && typeof b === "object")
        .map((b) => ({
          bundleId: typeof b.bundleId === "string" ? b.bundleId.slice(0, 200) : undefined,
          name: typeof b.name === "string" ? b.name.slice(0, 200) : undefined,
        }))
        .filter((b) => b.bundleId || b.name)
    : [];
  // Mở khóa không bao giờ áp dụng cho app hard, kể cả khi tệp cài đặt bị sửa tay.
  return { unblocked: ids.filter((id) => !isHard({ bundleId: id })).slice(0, 200), blocked: blocked.slice(0, 500) };
}
