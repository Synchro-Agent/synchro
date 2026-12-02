// applescript_run: AppleScript hoặc JXA nhắm vào đúng một app, script hiện nguyên văn trên thẻ duyệt.
// Ranh giới thật nằm ở helper: script chạy trong hộp cát chỉ gửi được Apple Events tới app đích (và System Events khi
// được duyệt riêng), không chạy được tiến trình, không ghi tệp, không ra mạng (Script.swift). Phân loại ở đây chỉ quyết
// định thẻ duyệt, theo lối chặn mặc định: chỉ script AppleScript "sạch" (nhắm app bằng chuỗi cố định, không mã thô
// «event», run script, ObjC, JavaScript, đọc ghi tệp, lệnh shell) mới có "trong phiên này" / "luôn cho phép".
// JXA không đọc tĩnh được (truy cập thuộc tính tính toán, eval, $), nên luôn hỏi từng lần.
import type { LocalTool, PermSpec, ToolCtx, ToolResult } from "../../contracts";
import { cut, InputError, perm, reqStr, str } from "../common";
import type { HelperApi } from "../cu/helper";
import { deniedError, withApp } from "../cu/permguard";
import type { TierStore } from "../cu/tierstore";

export type ScriptFacts = {
  apps: string[];
  // Tham chiếu app không phải chuỗi cố định (tell application t, application ("Term" & "inal")…).
  dynamicApp: boolean;
  systemEvents: boolean;
  mentionsSelf: boolean;
  // do shell script / doShellScript: lệnh shell phải đi qua shell_run.
  shell: boolean;
  admin: boolean;
  // Lý do script không còn là "sạch" (mã thô, run script, ObjC, JavaScript, đọc ghi tệp, mở liên kết, mở tệp).
  danger: string[];
};

/** Bỏ chú thích, thay chuỗi bằng "S<n>", tên trong |…| bằng I, nối dòng ¬. Chữ trong chuỗi giữ ở strings. */
export function lexAppleScript(src: string): { code: string; strings: string[]; raw: boolean } {
  const strings: string[] = [];
  let code = "";
  let raw = false;
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    const two = src.slice(i, i + 2);
    if (c === '"') {
      let j = i + 1;
      let val = "";
      while (j < src.length && src[j] !== '"') {
        if (src[j] === "\\" && j + 1 < src.length) {
          val += src[j + 1];
          j += 2;
        } else val += src[j++];
      }
      strings.push(val);
      code += `"S${strings.length - 1}"`;
      i = j + 1;
    } else if (two === "--" || c === "#") {
      while (i < src.length && src[i] !== "\n" && src[i] !== "\r") i++;
    } else if (two === "(*") {
      let depth = 0;
      while (i < src.length) {
        if (src.slice(i, i + 2) === "(*") {
          depth++;
          i += 2;
        } else if (src.slice(i, i + 2) === "*)") {
          depth--;
          i += 2;
          if (depth === 0) break;
        } else i++;
      }
      code += " ";
    } else if (c === "|") {
      const j = src.indexOf("|", i + 1);
      code += " I ";
      i = j < 0 ? src.length : j + 1;
    } else if (c === "¬") {
      code += " ";
      i++;
      while (i < src.length && /[\r\n]/.test(src[i])) i++;
    } else {
      // «event …», «class …» và dạng ASCII << >> là mã Apple Event thô: gọi được mọi lệnh, kể cả shell.
      if (c === "«" || two === "<<") raw = true;
      code += c;
      i++;
    }
  }
  return { code: code.replace(/[ \t]+/g, " "), strings, raw };
}

const AS_DANGER: [RegExp, string][] = [
  [/\b(run|load|store)\s+script\b/i, "chạy hay nạp script khác (run script)"],
  [/\bObjC\b|\buse\s+framework\b|\bcurrent\s+application\b/i, "gọi thẳng API hệ thống (AppleScriptObjC)"],
  [/\bjavascript\b/i, "chạy JavaScript trong trang web"],
  [/\bopen\s+for\s+access\b|\bwrite\b[^\n]*\bto\b/i, "đọc ghi tệp trực tiếp"],
  [/\bread\s+(file|alias|posix\s+file)\b/i, "đọc tệp trực tiếp"],
  [/\bopen\s+location\b/i, "mở liên kết"],
  [/\b(osax|scripting\s+additions?)\b/i, "nạp phần mở rộng AppleScript"],
];

/** Đọc những gì một script đụng tới. Không cần đúng cú pháp đầy đủ: thấy dấu hiệu là tính, thà hỏi thừa còn hơn sót. */
export function analyzeScript(source: string, lang: "applescript" | "jxa"): ScriptFacts {
  const apps = new Set<string>();
  let shell = false;
  const danger: string[] = [];
  let dynamicApp = false;
  let systemEvents = false;
  if (lang === "applescript") {
    const { code, strings, raw } = lexAppleScript(source);
    const lit = (m: string) => strings[Number(m)];
    if (raw) danger.push("mã Apple Event thô («event …»)");
    for (const [re, why] of AS_DANGER) if (re.test(code)) danger.push(why);
    // Mọi chỗ nhắc tới application / app phải theo sau là chuỗi cố định, id "…", hay process / file (System Events,
    // Finder). Còn lại (biến, nối chuỗi, path to frontmost application) là tham chiếu động.
    for (const m of code.matchAll(/\b(application|app)\b(\s+id)?\s*("S(\d+)"|\S*)/gi)) {
      if (m[4] !== undefined) apps.add(lit(m[4]));
      else if (!/^(process|processes|file|files)\b/i.test(m[3] ?? "")) dynamicApp = true;
    }
    shell = /\bdo\s+shell\s+script\b/i.test(code);
    systemEvents = [...apps].some((a) => /^(system events|com\.apple\.systemevents)$/i.test(a));
  } else {
    for (const m of source.matchAll(/\bApplication\s*\(\s*(['"`])((?:(?!\1)[^\\]|\\.)*)\1\s*\)/g)) apps.add(m[2]);
    danger.push("JavaScript for Automation chạy được mã tùy ý, không đọc trước được");
    shell = /doShellScript/.test(source);
    systemEvents = /system\s*events|systemevents/i.test(source);
  }
  return {
    apps: [...apps],
    dynamicApp,
    systemEvents,
    mentionsSelf: /synchro|nz\.net\.synchro/i.test(source),
    shell,
    admin: /with\s+administrator\s+privileges|administratorPrivileges\s*:\s*true/i.test(source),
    danger,
  };
}

export type AppMeta = { name: string; bundleId?: string; path?: string };

// App mà từ điển AppleScript của chính nó chạy được lệnh hay mã (ngoài các app mức code).
const RUNNERS = new Set(["com.apple.systemevents", "com.apple.shortcuts.events", "com.apple.shortcuts"]);
const RUNNER_NOTE = "Ứng dụng này chạy được lệnh, tập lệnh hay phím tắt tùy ý, nên mỗi script đều cần bạn duyệt.";
const FINDER_NOTE = "Finder mở tệp bằng ứng dụng mặc định: tệp .command, .app, .terminal sẽ chạy lệnh.";
const SE_NOTE = "System Events gõ phím và bấm được vào mọi ứng dụng, kể cả Terminal.";
const BROWSERS = new Set([
  "com.apple.safari",
  "com.google.chrome",
  "com.microsoft.edgemac",
  "com.brave.browser",
  "company.thebrowser.browser",
  "org.mozilla.firefox",
  "com.operasoftware.opera",
  "com.vivaldi.vivaldi",
]);

function lexed(script: string, lang: "applescript" | "jxa"): string {
  return lang === "applescript" ? lexAppleScript(script).code : script;
}

const SCHEMA = {
  type: "object",
  properties: {
    app: { type: "string", description: "Ứng dụng nhận script (tên như Notes, Numbers, Mail; hoặc bundle id)" },
    script: { type: "string", description: "Mã AppleScript (hoặc JXA nếu lang = jxa)" },
    lang: { type: "string", enum: ["applescript", "jxa"] },
    why: { type: "string", description: "Vì sao cần chạy (hiện trên thẻ duyệt)" },
  },
  required: ["app", "script"],
};

export class AppleScriptTool implements LocalTool {
  readonly def = {
    name: "applescript_run",
    family: "apps" as const,
    readOnly: false,
    label: "Chạy AppleScript với {app}",
    description:
      "Chạy AppleScript để làm việc trong MỘT ứng dụng macOS (Notes, Numbers, Mail, Finder, Calendar…). " +
      "Đáng tin hơn click theo tọa độ. Script chỉ gửi được lệnh tới đúng app trong tham số app, viết tên app " +
      'bằng chuỗi cố định (tell application "Notes"); cần app khác thì gọi lần nữa. Không dùng do shell script ' +
      "(dùng shell_run). JXA (lang = jxa) phải được duyệt mỗi lần, nên ưu tiên AppleScript.",
    input_schema: SCHEMA,
  };

  private meta = new Map<string, AppMeta>();

  constructor(
    private readonly helper: HelperApi,
    private readonly tiers: TierStore,
    // Thư mục script trong hộp cát không được đọc (dữ liệu của Synchro: kho bí mật, cấu hình).
    private readonly denyRead: string[] = [],
  ) {}

  private async resolveApp(app: string): Promise<AppMeta> {
    const hit = this.meta.get(app.toLowerCase());
    if (hit) return hit;
    const byId = /^[\w-]+(\.[\w-]+)+$/.test(app);
    let m: AppMeta;
    try {
      m = await this.helper.call<AppMeta>("apps.info", byId ? { bundleId: app } : { name: app });
    } catch (e) {
      if ((e as { code?: string }).code === "not_found") {
        throw new InputError(`Không tìm thấy ứng dụng "${app}" trên máy.`);
      }
      throw e;
    }
    this.meta.set(app.toLowerCase(), m);
    return m;
  }

  async classify(input: Record<string, unknown>, ctx: ToolCtx): Promise<PermSpec[]> {
    void ctx;
    const script = reqStr(input, "script", 50_000);
    const lang = str(input, "lang", 16) === "jxa" ? "jxa" : "applescript";
    const app = await this.resolveApp(reqStr(input, "app", 200));
    const facts = analyzeScript(script, lang);
    const id = app.bundleId ?? app.name;
    const same = (a: string) => [app.name.toLowerCase(), id.toLowerCase()].includes(a.toLowerCase());
    const others = facts.apps.filter((a) => !same(a) && !/^(system events|com\.apple\.systemevents)$/i.test(a));
    const target = { kind: "app" as const, id, label: app.name };
    const why = str(input, "why", 500);
    const detail = (why ? `Lý do: ${why}\n\n` : "") + script;
    const title = `Chạy AppleScript với ${app.name}?`;
    const key = `automation:${id}`;
    const refuse = (reason: string) => [perm("automation", target, key, title, detail, { blocked: reason })];
    if (!app.bundleId) return refuse(`Không xác định được bundle id của ${app.name}, nên không giới hạn được script.`);
    if (others.length) {
      return refuse(`Script nhắm thêm ${others.join(", ")}. Mỗi lần chỉ nhắm một ứng dụng; tách thành từng lần gọi.`);
    }
    if (facts.shell || facts.admin) {
      // Hộp cát của helper không cho script chạy tiến trình nào; lệnh shell có thẻ duyệt và nhật ký riêng ở shell_run.
      return refuse("Script có do shell script. Chạy lệnh bằng shell_run, còn AppleScript chỉ để điều khiển ứng dụng.");
    }
    if (facts.dynamicApp) {
      return refuse(
        'Tên ứng dụng trong script phải là chuỗi cố định, như tell application "Notes". ' +
          "Không dùng biến, nối chuỗi hay ứng dụng ở trước.",
      );
    }
    const info = this.tiers.info(app);
    if (info.tier === "hard" || info.tier === "blocked") {
      const reason = info.tier === "hard" ? "không bao giờ được tự động hóa" : `bị chặn (${info.reason})`;
      return refuse(`${app.name} ${reason}.`);
    }
    if (info.tier === "terminal") {
      return refuse(`${app.name} là terminal; chạy lệnh bằng shell_run để được phân loại và duyệt đúng cách.`);
    }
    const runner = info.tier === "code" || RUNNERS.has(id.toLowerCase());
    // Finder mở được tệp .command, .app (chạy mã) và di chuyển tệp ngoài thư mục đã cấp.
    const finder = id.toLowerCase() === "com.apple.finder";
    const finderOpen = finder && /\b(open|launch|run)\b/i.test(lexed(script, lang));
    const clean = !facts.danger.length && !facts.systemEvents && !facts.mentionsSelf && !finderOpen;
    const specs: PermSpec[] = [];
    const strict = !clean || runner || finder || info.unblocked || info.tier === "view";
    specs.push(
      perm("automation", target, key, title, detail, {
        session: !facts.mentionsSelf,
        always: !strict,
      }),
    );
    const danger = (key: string, t: string, why2: string) =>
      perm("exec-danger", target, `exec-danger:${key}`, t, `${why2}\n\n${detail}`, { session: false, always: false });
    if (runner) {
      specs.push(danger(`osa-runner:${id}`, `${app.name} chạy được lệnh: chạy script này?`, RUNNER_NOTE));
    }
    if (finderOpen) {
      specs.push(danger("osa-finder-open", "Script mở tệp hay ứng dụng qua Finder?", FINDER_NOTE));
    }
    if (facts.systemEvents) {
      // System Events gõ phím và bấm được vào mọi app, kể cả Terminal: ngang lệnh shell, hỏi từng lần.
      specs.push(danger("osa-system-events", "Script điều khiển System Events?", SE_NOTE));
    }
    if (facts.danger.length) {
      specs.push(danger(`osa:${id}`, "Script làm việc vượt ngoài ứng dụng?", `Script: ${facts.danger.join("; ")}.`));
    }
    // Việc mà lớp automation (hỏi một lần cho mỗi app) không đủ: gửi thư / tin thay người dùng, dọn Thùng rác (mất
    // hẳn), xóa dữ liệu trong app, đưa dữ liệu ra ngoài qua địa chỉ trang trong trình duyệt thật của người dùng.
    const code = lexed(script, lang);
    if (/\bsend\b/i.test(code)) {
      const t = `Gửi thư hay tin nhắn bằng ${app.name}?`;
      specs.push(perm("send", target, `send:${id}`, t, detail, { session: false, always: false }));
    }
    if (/\bempty\b(\s+the)?\s+trash\b/i.test(code)) {
      const t = "Dọn sạch Thùng rác? Tệp trong đó mất hẳn.";
      specs.push({ ...danger("osa-empty-trash", t, "Dọn Thùng rác không hoàn tác được."), irreversible: true });
    } else if (/\b(delete|erase|remove)\b/i.test(code)) {
      specs.push(danger(`osa-delete:${id}`, `Script xóa dữ liệu trong ${app.name}?`, "Script có lệnh xóa."));
    }
    if (BROWSERS.has(id.toLowerCase()) && /\b(set|make|open)\b[^\n]*\b(url|location)\b/i.test(code)) {
      const why = "Mở địa chỉ trang trong trình duyệt của bạn gửi được dữ liệu ra ngoài.";
      specs.push(danger(`osa-url:${id}`, `Script mở trang trong ${app.name}?`, why));
    }
    return specs;
  }

  async run(input: Record<string, unknown>, ctx: ToolCtx): Promise<ToolResult> {
    const script = reqStr(input, "script", 50_000);
    const lang = str(input, "lang", 16) === "jxa" ? "jxa" : "applescript";
    const app = await this.resolveApp(reqStr(input, "app", 200));
    if (app.bundleId) {
      const st = await this.helper.call<{ status: string }>("perms.automation", { bundleId: app.bundleId, ask: false });
      // Đã từ chối trước đó: macOS không hỏi lại nữa, câu trả lời trong chat có dòng "Mở Cài đặt".
      if (st.status === "denied") throw deniedError("no_automation_permission", "automation", app.name);
    }
    if (!app.bundleId) throw new InputError(`Không xác định được bundle id của ${app.name}.`);
    // Hộp cát của helper chỉ cho script gửi Apple Events tới các app này.
    const allowEvents = [app.bundleId];
    if (analyzeScript(script, lang).systemEvents) allowEvents.push("com.apple.systemevents");
    const params = { lang, source: script, allowEvents, denyRead: this.denyRead, timeoutMs: 110_000 };
    let r: { result: string };
    try {
      r = await this.helper.call<{ result: string }>("script", params, { signal: ctx.signal, timeoutMs: 120_000 });
    } catch (e) {
      throw withApp(e, app.name);
    }
    const out = r.result.trim();
    return { content: out ? cut(out, 30_000) : `Script chạy xong trong ${app.name} (không trả về gì).` };
  }
}
