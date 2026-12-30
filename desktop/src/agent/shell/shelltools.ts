// Công cụ shell_* cho model: chạy lệnh trong tab Terminal của đoạn chat (shell thật của người dùng), đọc đầu ra, gửi
// phím, liệt kê và dừng. Mỗi lệnh được phân loại trước khi chạy (classify.ts); mật khẩu không bao giờ đi qua model.
// Tab người dùng tự mở (chat null) là của riêng họ: đọc, gõ vào hay chạy lệnh trong đó đều phải được duyệt. Gõ vào
// tab đó, vào chương trình không phải shell (ssh, psql, REPL) hay gửi phím gọi lại lệnh cũ: không đọc trước được hậu
// quả, nên sau nội dung lạ hay từ thiết bị khác thì hỏi mỗi lần (guard). Trước mỗi lệnh model gửi vào Terminal, dấu
// sudo đã nhớ bị xóa: sudo luôn cần chính người dùng gõ mật khẩu, kể cả khi họ vừa gõ trong tab đó.
import os from "node:os";
import path from "node:path";
import type { DeskToolDef } from "../../../../shared/desktop/protocol";
import { isCodeKey } from "../../chatkeys";
import type { LocalTool, PermSpec, ToolCtx } from "../../contracts";
import { expandHome, type Root } from "../fs/pathguard";
import { classifyCommand, commandTaints, controlChar } from "./classify";
import type { TabInfo } from "./pty";
import type { PtyClient } from "./ptyclient";
import { sshHosts } from "./ssh";

// client: PtyHost mở lười lần đầu cần (và mở lại nếu tiến trình đó chết), nên lấy qua hàm.
// deny: vùng cấm dù nằm trong thư mục đã cấp (dữ liệu của app, ~/Library).
// sudoReset: xóa dấu thời gian của sudo (sudo -K) trước mỗi lệnh của model.
export type ShellDeps = {
  client(): PtyClient;
  env(): Promise<Record<string, string>>;
  scripts: string;
  deny: string[];
  sudoReset(): Promise<void>;
  home?: string;
};

const KEYS: Record<string, string> = {
  enter: "\r",
  tab: "\t",
  esc: "\x1b",
  "ctrl-c": "\x03",
  "ctrl-d": "\x04",
  "ctrl-z": "\x1a",
  "ctrl-l": "\x0c",
  up: "\x1b[A",
  down: "\x1b[B",
  right: "\x1b[C",
  left: "\x1b[D",
  backspace: "\x7f",
};
const roots = (ctx: ToolCtx): Root[] => [
  ...ctx.grants().map((g) => ({ root: g.root, mode: g.mode })),
  { root: ctx.draftDir, mode: "rw" },
];
const str = (v: unknown) => (typeof v === "string" ? v : "");
const STOP_KEYS = new Set(["ctrl-c", "ctrl-d", "esc"]);
// Chương trình tiền cảnh là chính shell của tab: chữ gửi vào sẽ thành lệnh.
const atShell = (t: TabInfo) => t.atPrompt || t.program.replace(/^-/, "") === t.shell;
const def = (d: Omit<DeskToolDef, "family">): DeskToolDef => ({ ...d, family: "shell" });
const auto = (title: string, key: string): PermSpec[] => [
  {
    cls: "exec-read",
    target: { kind: "none", id: key, label: "" },
    key,
    title,
    detail: "",
    session: true,
    always: true,
  },
];

export function shellTools(d: ShellDeps): LocalTool[] {
  const chatTab = new Map<string, string>();
  const tabsNow = () => d.client().call<TabInfo[]>({ op: "tabs" });
  const own = async (ctx: ToolCtx, id: string) => {
    const t = (await tabsNow()).find((x) => x.id === id);
    if (!t) throw new Error(`Không có tab ${id}. Xem danh sách bằng shell_tabs.`);
    if (t.chat !== null && t.chat !== ctx.env.conv) throw new Error("Tab này thuộc đoạn chat khác.");
    return t;
  };
  const ctxOf = (ctx: ToolCtx, cwd: string) => ({ cwd, roots: roots(ctx), chat: ctx.env.conv ?? "", deny: d.deny });
  const userTab = (ctx: ToolCtx, t: TabInfo) => t.chat !== ctx.env.conv;
  // Dùng tab của người dùng (đọc, gõ, chạy lệnh): hỏi, cho phép trong phiên này theo đúng tab đó. Gõ hay chạy lệnh
  // trong đó là guard: sau nội dung lạ hay từ thiết bị khác thì hỏi mỗi lần.
  const askTab = (ctx: ToolCtx, t: TabInfo, what: string, guard = true): PermSpec => {
    const key = `user-tab:${t.id}@${ctx.env.conv ?? ""}`;
    return {
      cls: "exec",
      target: { kind: "command", id: key, label: t.title },
      key,
      title: `Cho Synchro ${what} tab Terminal ‘${t.title}’ của bạn?`,
      detail: `${t.title} · ${t.cwd}`,
      session: true,
      always: false,
      ...(guard ? { guard: true } : {}),
    };
  };
  const sudoReset = () =>
    d.sudoReset().catch((e: Error) => {
      // Không xóa được dấu sudo: vẫn chạy lệnh, sudo của chính lệnh này (nếu có) đã được phân loại và hỏi riêng.
      console.error("[shell] sudo -K:", e.message);
    });
  const cwdOf = (ctx: ToolCtx, input: Record<string, unknown>, cur?: string) => {
    const c = str(input.cwd);
    if (c) return path.resolve(cur ?? os.homedir(), expandHome(c));
    // Phiên Levitate chưa mở thư mục nào chạy trong thư mục nháp của nó: tệp model tạo không rơi vào thư mục nhà.
    return cur ?? ctx.grants()[0]?.root ?? (isCodeKey(ctx.env.conv) ? ctx.draftDir : os.homedir());
  };
  // Tab của đoạn chat: dùng lại nếu còn sống; không thì mở tab mới "Synchro · <đoạn chat>".
  const tabFor = async (ctx: ToolCtx, cwd: string, fresh = false): Promise<TabInfo> => {
    const chat = ctx.env.conv;
    const key = chat ?? "";
    const cur = (await tabsNow()).find((t) => t.id === chatTab.get(key));
    if (cur && !fresh) return cur;
    const t = await d.client().open({
      cwd,
      title: isCodeKey(chat) ? "Levitate" : `Synchro · ${chat ? chat.slice(0, 12) : "lượt"}`,
      chat,
      env: await d.env(),
      scripts: d.scripts,
    });
    chatTab.set(key, t.id);
    return t;
  };

  const run: LocalTool = {
    def: def({
      name: "shell_run",
      label: "Chạy lệnh {command}",
      readOnly: false,
      description:
        "Chạy một lệnh trong Terminal thật của người dùng trên máy Mac (shell đăng nhập của họ, cùng PATH, " +
        "công cụ và tệp). " +
        "Lệnh hiện trong khung Terminal của Synchro Desktop và vào lịch sử shell như người dùng gõ. Dùng cho " +
        "build, test, git, " +
        'chạy script; đọc/sửa tệp thì dùng fs_*. Lệnh chạy lâu hơn wait_ms thì trả "đang chạy" kèm tab, đọc ' +
        "tiếp bằng shell_read. " +
        "Không bao giờ gõ mật khẩu: lệnh cần sudo thì người dùng tự nhập trong khung Terminal.",
      input_schema: {
        type: "object",
        properties: {
          command: { type: "string", description: "Lệnh shell" },
          cwd: {
            type: "string",
            description: "Thư mục chạy lệnh (mặc định: thư mục hiện tại của tab, hoặc thư mục đã cấp đầu tiên)",
          },
          why: { type: "string", description: "Một câu cho người dùng: vì sao cần chạy lệnh này" },
          wait_ms: { type: "number", description: "Chờ tối đa bao lâu (mặc định 30000, tối đa 600000)" },
          tab: { type: "string", description: "Tab cụ thể (từ shell_tabs)" },
        },
        required: ["command", "why"],
      },
    }),
    async classify(input, ctx) {
      const command = str(input.command).trim();
      if (!command) throw new Error("Thiếu lệnh.");
      if (command.length > 20_000) throw new Error("Lệnh quá dài; viết thành script bằng fs_write rồi chạy script.");
      const t = str(input.tab) ? await own(ctx, str(input.tab)) : undefined;
      const cur = t?.cwd ?? (await tabsNow()).find((x) => x.id === chatTab.get(ctx.env.conv ?? ""))?.cwd;
      const specs = classifyCommand(command, ctxOf(ctx, cwdOf(ctx, input, cur)));
      return t && userTab(ctx, t) ? [...specs, askTab(ctx, t, "chạy lệnh trong")] : specs;
    },
    async run(input, ctx) {
      const command = str(input.command).trim();
      const wait = Math.max(1000, Math.min(Number(input.wait_ms) || 30_000, 600_000));
      let t = str(input.tab) ? await own(ctx, str(input.tab)) : await tabFor(ctx, cwdOf(ctx, input));
      const cwd = cwdOf(ctx, input, t.cwd);
      // Người dùng đang gõ dở hay đang chạy chương trình trong tab: chờ tối đa 5 giây, rồi mở tab mới cùng thư mục.
      if (!(await d.client().call<boolean>({ op: "ready", tab: t.id, ms: 5000 }))) {
        ctx.progress("Tab đang bận, mở tab mới");
        t = await tabFor(ctx, cwd, true);
        await d.client().call<boolean>({ op: "ready", tab: t.id, ms: 8000 });
      }
      const line = cwd !== t.cwd ? `cd ${quote(cwd)} && ${command}` : command;
      await sudoReset();
      // Lệnh tải từ mạng hay đọc tệp tải về: đầu ra là nội dung bên ngoài, máy Mac hỏi lại việc đã cho phép (taint).
      const taint = commandTaints(command, ctxOf(ctx, cwd));
      ctx.progress(`$ ${command.slice(0, 200)}`);
      const stop = () =>
        void d
          .client()
          .call({ op: "cancel", tab: t.id })
          .catch((e) => console.error("[shell] hủy lệnh:", e));
      ctx.signal.addEventListener("abort", stop, { once: true });
      try {
        const r = await d.client().exec(t.id, line, wait);
        const out = r.output || "(không có đầu ra)";
        if (!r.done)
          return {
            content: `${out}\n\n[Lệnh vẫn đang chạy ở tab ${r.tab}. Đọc tiếp bằng shell_read, dừng bằng shell_kill.]`,
            taint,
          };
        const tail = `[mã thoát ${r.code} · thư mục ${r.cwd} · tab ${r.tab}]`;
        return { content: `${out}\n\n${tail}`, isError: r.code !== 0, taint };
      } finally {
        ctx.signal.removeEventListener("abort", stop);
      }
    },
  };

  const read: LocalTool = {
    def: def({
      name: "shell_read",
      label: "Đọc Terminal",
      readOnly: true,
      description: "Đọc đầu ra mới của một tab Terminal (lệnh chạy lâu, máy chủ dev) kể từ lần đọc trước.",
      input_schema: { type: "object", properties: { tab: { type: "string" } }, required: ["tab"] },
    }),
    async classify(input, ctx) {
      const t = await own(ctx, str(input.tab));
      // Tab người dùng tự mở có thể chứa những gì họ đã in ra (kể cả bí mật): đọc phải hỏi.
      if (userTab(ctx, t)) return [askTab(ctx, t, "đọc", false)];
      return auto("Đọc Terminal", `shell_read:${t.id}`);
    },
    async run(input, ctx) {
      const t = await own(ctx, str(input.tab));
      const out = await d.client().call<string>({ op: "read", tab: t.id, who: "model" });
      const state = t.busy ? `đang chạy ${t.program}` : "rảnh";
      const content = `${out || "(chưa có đầu ra mới)"}\n\n[tab ${t.id} · ${state} · ${t.cwd}]`;
      // Đầu ra tab của người dùng không do Synchro chạy: không biết nguồn, coi như nội dung bên ngoài.
      return { content, taint: userTab(ctx, t) };
    },
  };

  const send: LocalTool = {
    def: def({
      name: "shell_send",
      label: "Gửi phím vào Terminal",
      readOnly: false,
      description:
        "Gửi chữ và phím vào một tab Terminal đang chạy chương trình tương tác (trả lời y/n, thoát REPL). " +
        "keys: enter, tab, esc, ctrl-c, ctrl-d, ctrl-z, up, down, left, right, backspace. Không dùng để gõ mật khẩu.",
      input_schema: {
        type: "object",
        properties: {
          tab: { type: "string" },
          text: { type: "string" },
          keys: { type: "array", items: { type: "string" } },
        },
        required: ["tab"],
      },
    }),
    async classify(input, ctx) {
      const t = await own(ctx, str(input.tab));
      const text = str(input.text);
      const keys = Array.isArray(input.keys) ? input.keys.map(String) : [];
      const bad = keys.find((k) => !KEYS[k]);
      if (bad) throw new Error(`Phím không hỗ trợ: ${bad}.`);
      const cc = controlChar(text);
      if (cc) throw new Error(`Chữ gửi vào Terminal có ký tự điều khiển ${cc}; phím đặc biệt gửi qua keys.`);
      const extra = userTab(ctx, t) ? [askTab(ctx, t, "gõ vào")] : [];
      if (text && (await d.client().call<boolean>({ op: "password", tab: t.id }))) {
        const key = `send:${t.id}`;
        const blocked = "Tab đang hỏi mật khẩu: người dùng tự gõ trong khung Terminal, Synchro không gõ mật khẩu.";
        return [
          {
            cls: "exec",
            target: { kind: "command", id: key, label: t.title },
            key,
            title: "Gửi phím",
            detail: "",
            session: false,
            always: false,
            blocked,
          },
        ];
      }
      if (atShell(t)) {
        // Ở dấu nhắc shell, chữ gửi vào là một lệnh: phân loại như shell_run. Chỉ nhận lệnh đầy đủ (kèm enter hay
        // xuống dòng) gõ vào dòng lệnh trống, để chữ được phân loại đúng là chữ shell sẽ chạy.
        if (text) {
          if (!keys.includes("enter") && !text.includes("\n"))
            throw new Error("Ở dấu nhắc shell chỉ gửi được lệnh đầy đủ kèm phím enter; chạy lệnh bằng shell_run.");
          if (keys.some((k) => k !== "enter")) throw new Error("Gửi lệnh vào shell chỉ kèm phím enter.");
          if (!t.atPrompt) throw new Error("Tab đang chạy lệnh hay có chữ gõ dở; chạy lệnh bằng shell_run.");
          return [...classifyCommand(text.replace(/\n+$/, ""), ctxOf(ctx, t.cwd)), ...extra];
        }
        if (keys.every((k) => k === "ctrl-c" || k === "esc"))
          return [...auto("Dừng lệnh", `send-stop:${t.id}`), ...extra];
        // Phím khác ở dấu nhắc (lên, tab, enter…) gọi lại lệnh cũ hay đổi dòng lệnh: không biết lệnh nào sẽ chạy.
        const key = `send-keys:${t.id}`;
        const spec: PermSpec = {
          cls: "exec",
          target: { kind: "command", id: key, label: t.title },
          key,
          title: "Gửi phím vào dòng lệnh trong Terminal?",
          detail: keys.map((k) => `[${k}]`).join(" "),
          session: false,
          always: false,
          guard: true,
        };
        return [spec, ...extra];
      }
      if (!text && keys.every((k) => STOP_KEYS.has(k)))
        return [...auto("Dừng chương trình", `send-stop:${t.id}`), ...extra];
      const key = `send:${t.program}@${extra.length ? t.id : (ctx.env.conv ?? "")}`;
      return [
        {
          cls: "exec",
          target: { kind: "command", id: key, label: `${t.program} (${t.title})` },
          key,
          title: `Gõ vào ${t.program} trong Terminal?`,
          detail: [text, ...keys.map((k) => `[${k}]`)].join(" "),
          session: true,
          always: false,
          // Chữ gõ vào ssh, psql, REPL không phân loại được: có thể là lệnh trên máy chủ thật của người dùng.
          guard: true,
        },
        ...extra,
      ];
    },
    async run(input, ctx) {
      const t = await own(ctx, str(input.tab));
      const keys = Array.isArray(input.keys) ? input.keys.map(String) : [];
      const text = str(input.text);
      if (text && atShell(t)) {
        // Lệnh ở dấu nhắc: chạy đúng như shell_run trong tab đó (dán nguyên văn, chờ xong), không gõ từng phím.
        if (!(await d.client().call<boolean>({ op: "ready", tab: t.id, ms: 3000 })))
          throw new Error("Tab đang chạy lệnh hay có chữ gõ dở; chạy lệnh bằng shell_run.");
        await sudoReset();
        const r = await d.client().exec(t.id, text.replace(/\n+$/, ""), 15_000);
        const tail = r.done ? `[mã thoát ${r.code} · tab ${r.tab}]` : `[vẫn đang chạy ở tab ${r.tab}]`;
        return { content: `${r.output || "(không có đầu ra)"}\n\n${tail}`, taint: userTab(ctx, t) };
      }
      if (keys.includes("enter") || text.includes("\n")) await sudoReset();
      await d.client().call({ op: "send", tab: t.id, data: text + keys.map((k) => KEYS[k]).join("") });
      await new Promise((r) => setTimeout(r, 400));
      const out = await d.client().call<string>({ op: "read", tab: t.id, who: "model" });
      return { content: out || "(đã gửi, chưa có đầu ra mới)", taint: userTab(ctx, t) };
    },
  };

  const tabs: LocalTool = {
    def: def({
      name: "shell_tabs",
      label: "Xem các tab Terminal",
      readOnly: true,
      description: "Liệt kê tab Terminal: tab nào rảnh, tab nào đang chạy chương trình gì, thư mục hiện tại.",
      input_schema: { type: "object", properties: {} },
    }),
    classify: async () => auto("Xem các tab Terminal", "shell_tabs"),
    async run(_input, ctx) {
      const list = (await tabsNow()).filter((t) => t.chat === null || t.chat === ctx.env.conv);
      if (!list.length) return { content: "Chưa có tab Terminal nào. shell_run sẽ tự mở tab cho đoạn chat này." };
      const mark = (t: TabInfo) => (t.chat === null ? " · tab của người dùng (đọc, gõ vào phải được duyệt)" : "");
      return {
        content: list
          .map((t) => `${t.id} · ${t.title} · ${t.busy ? `đang chạy ${t.program}` : "rảnh"} · ${t.cwd}${mark(t)}`)
          .join("\n"),
      };
    },
  };

  const kill: LocalTool = {
    def: def({
      name: "shell_kill",
      label: "Dừng chương trình trong Terminal",
      readOnly: false,
      description: "Dừng chương trình đang chạy ở một tab (Ctrl-C, rồi SIGTERM nếu cần).",
      input_schema: { type: "object", properties: { tab: { type: "string" } }, required: ["tab"] },
    }),
    async classify(input, ctx) {
      const t = await own(ctx, str(input.tab));
      // Dừng chương trình do chính model chạy trong tab của đoạn chat: không hỏi. Tab người dùng tự mở: hỏi.
      if (t.chat === ctx.env.conv) return auto("Dừng chương trình", `shell_kill:${t.id}`);
      const key = `kill:${t.id}@${ctx.env.conv ?? ""}`;
      return [
        {
          cls: "exec",
          target: { kind: "command", id: key, label: `${t.program} (${t.title})` },
          key,
          title: `Dừng ${t.program}?`,
          detail: "",
          session: true,
          always: false,
        },
      ];
    },
    async run(input, ctx) {
      const t = await own(ctx, str(input.tab));
      return { content: await d.client().call<string>({ op: "kill", tab: t.id }) };
    },
  };

  const hosts: LocalTool = {
    def: def({
      name: "shell_hosts",
      label: "Xem danh sách máy chủ SSH",
      readOnly: true,
      description:
        "Tên các máy chủ người dùng đã đặt trong ~/.ssh/config (tên, địa chỉ, người dùng, cổng; không có khóa). Chạy " +
        "việc trên máy chủ bằng lệnh ssh <tên> '<lệnh>' trong Terminal. Lệnh xem được nhớ theo từng máy chủ; lệnh " +
        "thay đổi máy chủ luôn hỏi người dùng. Khóa có mật khẩu hay máy chủ lạ: người dùng tự trả lời trong khung " +
        "Terminal.",
      input_schema: { type: "object", properties: {} },
    }),
    classify: async () => [
      {
        cls: "exec",
        target: { kind: "command", id: "ssh-hosts", label: "~/.ssh/config" },
        key: "ssh-hosts",
        title: "Cho Synchro xem tên các máy chủ SSH của bạn?",
        detail: "~/.ssh/config",
        session: true,
        always: true,
      },
    ],
    async run() {
      const list = sshHosts(d.home);
      if (!list.length)
        return { content: "Chưa có máy chủ nào trong ~/.ssh/config. Hỏi người dùng địa chỉ máy chủ." };
      const line = (x: (typeof list)[number]) =>
        `${x.name} · ${x.user ? `${x.user}@` : ""}${x.host || x.name}${x.port ? `:${x.port}` : ""}`;
      return { content: list.map(line).join("\n") };
    },
  };
  return [run, read, send, tabs, kill, hosts];
}

const quote = (s: string) => `'${s.replace(/'/g, "'\\''")}'`;
