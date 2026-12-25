// Công cụ xcode_* cho model của mọi hãng: xem dự án, dựng, chạy, kiểm thử. Lỗi trả về có sẵn tệp và dòng nên model
// không phải đọc nhật ký xcodebuild dài hàng nghìn dòng. Dựng một dự án là chạy script của dự án đó: cùng lớp quyền với
// chạy lệnh trong Terminal.
import path from "node:path";
import type { DeskToolDef } from "../../../shared/desktop/protocol";
import type { LocalTool, PermSpec, ToolCtx, ToolResult } from "../contracts";
import type { Dest } from "./dest";
import { type Action, type Ask, isLive, type JobState, type Xcode } from "./service";
import type { Show } from "./show";
import { about, report } from "./text";

const str = (v: unknown, n = 1000) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : undefined);
const def = (d: Omit<DeskToolDef, "family">): DeskToolDef => ({ ...d, family: "sim" });
const TITLE: Record<Action, string> = { build: "Dựng", run: "Chạy", test: "Kiểm thử" };
/** Bước đang làm, báo cho người dùng ở đoạn chat trong lúc chờ. */
const DOING: Partial<Record<JobState, string>> = { booting: "Đang bật máy…", installing: "Đang cài app…" };
// Dựng được chưa phải là chạy đúng: model thử luôn trên chính chiếc máy người dùng đang nhìn.
const NEXT = "App đang mở trên máy giả lập ở cạnh đoạn chat. Kiểm tra ngay trên máy đó: sim_screenshot với "
  + "elements=true để thấy màn hình và nhãn, rồi sim_tap theo label, sim_type.";
const onSim = (d: Dest) => d.kind === "sim" || (d.kind === "any" && d.platform.endsWith("Simulator"));
const COMMON = {
  scheme: { type: "string", description: "Scheme (từ xcode_info); bỏ trống thì dùng scheme đang chọn" },
  project: { type: "string", description: "Đường dẫn dự án, khi thư mục có nhiều dự án" },
  destination: { type: "string",
    description: "Nơi chạy: tên hoặc mã máy giả lập, \"platform=macOS\", "
      + "hay \"generic/platform=iOS Simulator\" (chỉ dựng)" },
  configuration: { type: "string", description: "Debug (mặc định) hoặc Release" },
  why: { type: "string", description: "Một câu cho người dùng: vì sao cần làm việc này" },
  wait_ms: { type: "number", description: "Chờ tối đa bao lâu (mặc định và tối đa 600000)" },
};

/** Mã máy giả lập; mã của máy thật và máy Mac có dạng khác. */
const SIM_ID = /^[\dA-F]{8}(?:-[\dA-F]{4}){3}-[\dA-F]{12}$/i;

export function xcodeTools(x: Xcode, folders: (chat: string) => boolean, show: Show): LocalTool[] {
  const chatOf = (ctx: ToolCtx) => {
    if (!ctx.env.conv) throw new Error("Lượt này không gắn đoạn chat nào nên không có thư mục dự án.");
    return ctx.env.conv;
  };
  const askOf = (i: Record<string, unknown>): Ask => ({
    project: str(i.project, 4000), scheme: str(i.scheme), config: str(i.configuration), dest: str(i.destination),
    ...(i.clean === true ? { clean: true } : {}),
    ...(Array.isArray(i.only) ? { only: i.only.map(String).slice(0, 50) } : {}),
  });
  // Dự án đã hiện trên thẻ của lời gọi: dựng đúng nó, dù trong lúc chờ duyệt dự án đang chọn đã đổi.
  const agreed = new WeakMap<ToolCtx, string>();
  const classify = (a: Action) => async (i: Record<string, unknown>, ctx: ToolCtx): Promise<PermSpec[]> => {
    const p = await x.project(chatOf(ctx), str(i.project, 4000));
    agreed.set(ctx, p.path);
    const key = `xcodebuild@${p.path}`;
    return [{ cls: "exec", target: { kind: "command", id: key, label: p.name }, key,
      title: `${TITLE[a]} ${p.name} bằng Xcode?`,
      detail: [path.dirname(p.path), str(i.scheme), str(i.destination)].filter(Boolean).join(" · "),
      session: true, always: true }];
  };
  const go = (a: Action) => async (i: Record<string, unknown>, ctx: ToolCtx): Promise<ToolResult> => {
    const chat = chatOf(ctx);
    const wait = Math.max(1000, Math.min(Number(i.wait_ms) || 600_000, 600_000));
    // Xcode đọc dự án lần đầu có khi mất cả phút: đã biết máy nào thì cho người dùng thấy máy ngay.
    ctx.progress("Đang đọc dự án…");
    const named = str(i.destination);
    if (named && SIM_ID.test(named)) show.step(chat, ctx.env.turn, named.toUpperCase());
    const { job, done } = await x.start(chat, a, { ...askOf(i), project: agreed.get(ctx) }, "model",
      ctx.signal);
    ctx.progress(`${TITLE[a]} ${job.scheme} · ${job.dest.name}`);
    if (onSim(job.dest)) show.step(chat, ctx.env.turn, job.dest.udid ?? "");
    const stop = () => void x.stop(job.project).catch((e: Error) => console.error("[xcode] dừng:", e.message));
    ctx.signal.addEventListener("abort", stop, { once: true });
    if (ctx.signal.aborted) stop();
    try {
      const end = Date.now() + wait;
      const now = () => x.job(job.project)!;
      let settled = false;
      const over = done.then(() => { settled = true; });
      // App đã mở thì trả lời ngay sau vài giây nhật ký đầu, không chờ người dùng đóng app.
      let said: JobState = "building";
      while (!settled && now().state !== "running" && Date.now() < end) {
        const s = now().state;
        if (s !== said && DOING[s]) ctx.progress(DOING[s]);
        said = s;
        await Promise.race([over, new Promise((r) => setTimeout(r, 300))]);
      }
      if (now().state === "running") await Promise.race([over, new Promise((r) => setTimeout(r, 4000))]);
      const j = now();
      const tail = a === "run" && (j.state === "running" || j.app)
        ? x.log(j.project).split("\n").slice(-40).join("\n") : "";
      const more = isLive(j) && j.state !== "running" ? "\nCòn đang chạy: gọi xcode_info để xem kết quả."
        : j.state === "running" && j.dest.kind === "sim" ? `\n${NEXT}` : "";
      // Nhật ký của app là chữ do app in ra, có thể lấy từ mạng: coi như nội dung bên ngoài.
      return { content: report(j, tail) + more, isError: j.state === "failed", ...(tail ? { taint: true } : {}) };
    } finally {
      ctx.signal.removeEventListener("abort", stop);
    }
  };
  const when = (conv: string | null) => x.ready() && !!conv && folders(conv);

  return [
    {
      def: def({ name: "xcode_info", label: "Xem dự án Xcode", readOnly: true,
        description: "Xem dự án Xcode và gói Swift trong thư mục đã cấp: scheme, cấu hình, nơi chạy được (máy Mac, máy "
          + "giả lập), và kết quả lần dựng gần nhất kèm lỗi theo tệp và dòng.",
        input_schema: { type: "object", properties: { project: COMMON.project } } }),
      available: (conv) => !!conv && (x.has(conv) || (x.present() && folders(conv))),
      classify: async () => [{ cls: "exec-read", target: { kind: "none", id: "xcode_info", label: "" },
        key: "xcode_info", title: "Xem dự án Xcode", detail: "", session: true, always: true }],
      run: async (i, ctx) => {
        const chat = chatOf(ctx);
        const p = str(i.project, 4000);
        return { content: about(p ? await x.set(chat, { project: p }) : await x.view(chat, !x.ready())) };
      },
    },
    {
      def: def({ name: "xcode_build", label: "Dựng bằng Xcode", readOnly: false,
        description: "Dựng dự án bằng Xcode. Trả về lỗi và cảnh báo theo tệp:dòng:cột. Dùng thay cho gọi xcodebuild "
          + "trong Terminal; sau khi sửa mã thì gọi lại cho tới khi không còn lỗi. Muốn thấy app iOS chạy thì gọi "
          + "xcode_run.",
        input_schema: { type: "object", properties: { ...COMMON,
          clean: { type: "boolean", description: "Dựng lại từ đầu, chỉ khi bản dựng cũ gây lỗi lạ" } } } }),
      available: when, classify: classify("build"), run: go("build"),
    },
    {
      def: def({ name: "xcode_run", label: "Chạy bằng Xcode", readOnly: false,
        description: "Dựng rồi mở app: trên máy giả lập (tự bật, cài, mở) hoặc trên máy Mac. "
          + "Trả về khi app đã chạy, kèm "
          + "nhật ký đầu tiên của app. App chạy tiếp cho tới khi dừng bằng shell_kill hoặc chạy lại. Người dùng thấy "
          + "chiếc iPhone sống ngay cạnh đoạn chat; app iOS đã chạy thì thử tiếp trên chính máy đó bằng "
          + "sim_screenshot, sim_tap, sim_type.",
        input_schema: { type: "object", properties: COMMON } }),
      available: when, classify: classify("run"), run: go("run"),
    },
    {
      def: def({ name: "xcode_test", label: "Kiểm thử bằng Xcode", readOnly: false,
        description: "Chạy kiểm thử của scheme (XCTest, Swift Testing) và trả về số đạt, số hỏng, "
          + "từng chỗ hỏng theo tệp "
          + "và dòng.",
        input_schema: { type: "object", properties: { ...COMMON,
          only: { type: "array", items: { type: "string" },
            description: "Chỉ chạy các kiểm thử này: Target, Target/Lớp hoặc Target/Lớp/hàm" } } } }),
      available: when, classify: classify("test"), run: go("test"),
    },
  ];
}
