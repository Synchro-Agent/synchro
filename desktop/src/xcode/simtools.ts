// Công cụ sim_* cho model: tự xem app vừa dựng trên máy giả lập, chạm, vuốt, gõ như người dùng thử app. Ảnh trả về có
// đúng cỡ điểm của máy: tọa độ nhìn thấy trong ảnh dùng thẳng để chạm. Màn hình và nhật ký là chữ do app in ra, có thể
// lấy từ mạng, nên luôn bị coi là nội dung bên ngoài.
import type { DeskToolDef } from "../../../shared/desktop/protocol";
import type { LocalTool, PermSpec, ToolCtx, ToolResult } from "../contracts";
import { newestPhone, type SimDevice } from "./dest";
import type { Node } from "./driver";
import type { Again, Gate, Hands } from "./hands";
import type { Xcode } from "./service";
import type { Show } from "./show";
import type { Button, Sims } from "./sim";

const str = (v: unknown, n = 1000) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : undefined);
const num = (v: unknown, what: string) => {
  const n = Number(v);
  if (v === undefined || v === null || !Number.isFinite(n)) throw new Error(`Thiếu ${what}.`);
  return n;
};
const DEVICE = { type: "string",
  description: "Tên hoặc mã máy; bỏ trống thì dùng máy đang xem hay máy duy nhất đang bật" };
const XY = (n: string) => ({ type: "number", description: `Tọa độ ${n} trong ảnh của sim_screenshot` });
/** Trích ngắn cho dòng chữ dưới máy. */
const brief = (v: string) => {
  const s = v.replace(/\s+/g, " ").trim();
  return [...s].length > 24 ? `${[...s].slice(0, 23).join("")}…` : s;
};
const LOOKS = { light: "Sáng", dark: "Tối" } as const;
const SIZES = ["extra-small", "small", "medium", "large", "extra-large", "extra-extra-large", "extra-extra-extra-large",
  "accessibility-medium", "accessibility-large", "accessibility-extra-large", "accessibility-extra-extra-large",
  "accessibility-extra-extra-extra-large"];
/** Nút bấm được, và câu khung hiện khi model bấm. */
const PRESS: Record<Button, string> = { home: "Về màn hình chính", lock: "Khóa máy", rotate_left: "Xoay trái",
  rotate_right: "Xoay phải", volume_up: "Tăng âm lượng", volume_down: "Giảm âm lượng", action: "Bấm nút tác vụ",
  switcher: "Xem các app đang mở", shake: "Lắc máy" };
export const BUTTONS = Object.keys(PRESS) as Button[];
// XCUIElement.ElementType: các loại hay gặp, còn lại không ghi tên loại.
const KIND: Record<number, string> = { 7: "hộp báo", 9: "nút", 21: "thanh tiêu đề", 22: "thanh tab", 33: "thanh trượt",
  40: "công tắc", 42: "liên kết", 43: "ảnh", 44: "biểu tượng", 45: "ô tìm", 48: "chữ", 49: "ô nhập", 50: "ô mật khẩu",
  52: "ô chữ", 75: "ô" };

export const outline = (list: Node[]) => list.map((n) => {
  const text = [n.l, n.v && n.v !== n.l ? `= ${n.v}` : ""].filter(Boolean).join(" ").slice(0, 160);
  const [x, y, w, h] = n.f;
  return `- ${[KIND[n.t], text && `"${text}"`, n.i && n.i !== n.l && `#${n.i.slice(0, 80)}`, !n.on && "(tắt)"]
    .filter(Boolean).join(" ")} @ ${Math.round(x + w / 2)},${Math.round(y + h / 2)}`;
}).join("\n");

/** Lỗi có trích chữ đang hiện trên máy: chữ ấy có thể từ mạng, nên lỗi cũng mang dấu nội dung lạ. */
const quoted = (m: string) => Object.assign(new Error(m), { taint: true });
const names = (n: Node) => [n.l, n.i, n.v].filter(Boolean).map((v) => v.toLowerCase());
/** Phần tử có nhãn này: trùng khớp trước, rồi mới tới chứa chữ. Nhiều phần tử giống nhau thì hỏi lại chứ không đoán. */
export function byLabel(list: Node[], want: string): Node {
  const k = want.trim().toLowerCase();
  const same = list.filter((n) => names(n).includes(k));
  const some = same.length ? same : list.filter((n) => names(n).some((v) => v.includes(k)));
  // Cùng một nút thường hiện hai lần (nút và chữ nằm trong nó): một chỗ chạm là một phần tử.
  const press = some.filter((n) => n.t !== 48);
  const hits = press.length ? press : some;
  if (hits.length === 1) return hits[0];
  if (!hits.length) throw quoted(`Không thấy "${want}" trên màn hình. Đang có:\n${outline(list.slice(0, 40))}`);
  throw quoted(`Có ${hits.length} chỗ tên "${want}", hãy chạm bằng tọa độ:\n${outline(hits.slice(0, 20))}`);
}

const STALE = "CHƯA làm thao tác này: người dùng vừa tự dùng máy rồi trả lại, màn hình có thể đã khác. "
  + "Xem ảnh mới dưới đây rồi quyết định bước tiếp theo.";
const HALF = "Thao tác này mới làm được một phần thì người dùng chạm vào máy; họ đã trả máy. "
  + "Xem ảnh mới dưới đây rồi quyết định bước tiếp theo, đừng cho là đã xong.";
type Input = Record<string, unknown>;
type Spec = {
  name: string; label: string; description: string; readOnly?: boolean; props: Input; required?: string[];
  title: (i: Input, d: string) => string;
  /** Thao tác lên máy: chờ người dùng trả máy rồi mới làm, và khung hiện câu ngắn này trong lúc làm. */
  step?: (i: Input) => string | undefined;
  /** Chọn chỗ theo màn hình đã thấy: người dùng vừa dùng máy xong thì xem lại màn hình, không làm theo chỗ cũ. */
  aims?: boolean;
  /** Không cần đưa khung máy lên cho việc này. */
  quiet?: boolean;
  /** Mở liên kết chạy được mã của app khác: hỏi khi đoạn chat vừa đọc nội dung lạ. */
  guard?: boolean;
  /** gate: hỏi ngay trước khi gửi lệnh vào máy; người dùng vừa chạm vào thì thôi. */
  run(i: Input, ctx: ToolCtx, chat: string, gate: Gate): Promise<ToolResult>;
};

export function simTools(x: Xcode, s: Sims, folders: (chat: string) => boolean, hands: Hands,
  show: Show): LocalTool[] {
  const name = (d: SimDevice) => `${d.name} (${d.os})`;
  const look = async (d: SimDevice, say: string): Promise<ToolResult> => {
    const p = await s.picture(d);
    return { content: `${say} Màn hình ${p.size.w}×${p.size.h} điểm, một điểm ảnh là một điểm chạm.`,
      images: [{ data: p.data, mime: "image/jpeg" }], taint: true };
  };
  /** App vừa mở thì vài giây đầu chưa khai phần tử nào, hoặc mới khai vài cái: chờ thêm một chút, để model không tưởng
   *  màn hình trống hay thiếu nút đang tìm. */
  const seen = async (d: SimDevice, signal: AbortSignal, want?: string) => {
    const k = want?.trim().toLowerCase();
    for (let i = 0; ; i++) {
      const t = await s.tree(d);
      const there = k ? t.list.some((n) => names(n).some((v) => v.includes(k))) : t.list.length > 0;
      if (there || i === 6 || signal.aborted) return t;
      await new Promise((r) => setTimeout(r, 500));
    }
  };
  /** Sau một thao tác: chờ app vẽ xong rồi chụp, để model khỏi phải gọi thêm một lần. */
  const after = async (d: SimDevice, i: Input, say: string) => {
    if (i.look === false) return { content: say };
    await s.settle(d);
    return look(d, say);
  };
  const LOOK = { type: "boolean", description: "false: không cần ảnh màn hình sau thao tác" };
  const specs: Spec[] = [
    { name: "sim_devices", quiet: true, label: "Xem máy giả lập", readOnly: true, props: {},
      description: "Liệt kê máy giả lập và iPhone, iPad thật nối với máy Mac này, máy nào đang bật.",
      title: () => "Xem danh sách máy giả lập",
      run: async (_i, _c, chat) => {
        const [list, phones] = await Promise.all([s.list(), x.phones()]);
        const now = s.chosen(chat);
        return { content: ["Máy giả lập:",
          ...list.map((d) => ["-", name(d), d.booted && "· đang bật", d.udid === now && "· đang xem", `· ${d.udid}`]
            .filter(Boolean).join(" ")),
          ...(phones.length ? ["Máy thật (chạy app bằng xcode_run, không chụp hay chạm được từ đây):",
            ...phones.map((p) => `- ${p.name} · ${p.model} · iOS ${p.os} · ${p.ready ? "sẵn sàng" : p.todo}`)] : []),
        ].join("\n") };
      } },
    { name: "sim_boot", quiet: true, step: (i) => (i.off === true ? "Tắt máy" : undefined),
      label: "Bật máy giả lập", props: { device: DEVICE,
      off: { type: "boolean", description: "true: tắt máy này" } },
      description: "Bật (hoặc tắt) một máy giả lập. Không cần mở cửa sổ nào. xcode_run đã tự bật máy.",
      title: (i, d) => `${i.off === true ? "Tắt" : "Bật"} máy giả lập ${d}?`,
      run: async (i, ctx, chat, gate) => {
        const list = await s.list();
        const d = str(i.device) || i.off === true ? await s.pick(chat, str(i.device))
          : list.find((q) => q.booted) ?? newestPhone(list) ?? list.at(-1);
        if (!d) throw new Error("Chưa có máy giả lập nào. Mở Xcode → Settings → Components để tải iOS.");
        if (i.off === true) {
          await s.shutdown(d.udid, gate);
          return { content: `Đã tắt ${name(d)}.` };
        }
        ctx.progress(`Đang bật ${d.name}`);
        show.step(chat, ctx.env.turn, d.udid);
        await s.boot(d.udid, ctx.signal, chat);
        s.choose(chat, d.udid);
        return look(d, `${name(d)} đã bật.`);
      } },
    { name: "sim_launch", step: () => "Mở app",
      label: "Mở app {bundle_id}", required: [],
      props: { device: DEVICE,
        app: { type: "string", description: "Đường dẫn gói .app trong thư mục đã cấp, để cài rồi mở" },
        bundle_id: { type: "string", description: "Mã gói của app đã cài, ví dụ com.apple.mobilesafari" } },
      description: "Mở lại (hoặc cài rồi mở) một app trên máy giả lập. App của dự án thì dùng xcode_run.",
      title: (i, d) => `Mở ${str(i.bundle_id) ?? str(i.app) ?? "app"} trên ${d}?`,
      run: async (i, ctx, chat, gate) => {
        const d = await s.pick(chat, str(i.device));
        const app = str(i.app, 4096);
        const r = await s.launch(d, { app: app && await ctx.resolve(app, "ro"), bundle: str(i.bundle_id) }, gate);
        return after(d, i, `Đã mở ${r.bundle}${r.pid ? ` (pid ${r.pid})` : ""}.`);
      } },
    { name: "sim_screenshot", label: "Xem màn hình máy giả lập", readOnly: true,
      props: { device: DEVICE, elements: { type: "boolean",
        description: "true: kèm danh sách nút, chữ, ô nhập và tâm của chúng" } },
      description: "Chụp chiếc máy giả lập người dùng đang thấy cạnh đoạn chat. elements=true cho nhãn để chạm bằng "
        + "sim_tap; tọa độ trong ảnh dùng thẳng cho sim_tap, sim_swipe. Dùng sau xcode_run để kiểm app thật.",
      title: (_i, d) => `Xem màn hình ${d}`,
      run: async (i, ctx, chat) => {
        const d = await s.pick(chat, str(i.device));
        hands.saw(d.udid);
        const t = i.elements === true ? await seen(d, ctx.signal) : null;
        const r = await look(d, `${name(d)}.`);
        if (!t) return r;
        return { ...r, content: `${r.content}\n${t.app ? `App: ${t.app}\n` : ""}${
          outline(t.list) || "(App chưa khai nút hay chữ nào trên màn hình này: xem ảnh, chạm bằng tọa độ)"}${
          t.cut ? "\n(Màn hình có nhiều phần tử hơn, mới đọc một phần)" : ""}` };
      } },
    { name: "sim_tap", aims: true, step: (i) => (str(i.label) ? `Chạm ${brief(str(i.label)!)}` : "Chạm"),
      label: "Chạm màn hình máy giả lập",
      props: { device: DEVICE, label: { type: "string",
        description: "Nhãn của nút, ô, dòng chữ cần chạm (như trong elements); không có thì dùng x, y" },
        x: XY("x"), y: XY("y"), look: LOOK,
        hold_ms: { type: "number", description: "Nhấn giữ bao lâu (tối đa 10000)" },
        double: { type: "boolean", description: "true: chạm hai lần" } },
      description: "Chạm vào một phần tử theo nhãn (nên dùng), hoặc vào một điểm, chờ màn hình đứng yên rồi trả ảnh. "
        + "Người dùng thấy chấm chạm và có thể giành máy: khi đó công cụ chờ họ trả máy rồi trả ảnh mới.",
      title: (i, d) => (str(i.label) ? `Chạm "${str(i.label, 80)}" trên ${d}?` : `Chạm vào màn hình ${d}?`),
      run: async (i, ctx, chat, gate) => {
        const d = await s.pick(chat, str(i.device));
        const want = str(i.label, 200);
        const n = want ? byLabel((await seen(d, ctx.signal, want)).list, want) : null;
        const p = n ? { x: Math.round(n.f[0] + n.f[2] / 2), y: Math.round(n.f[1] + n.f[3] / 2) }
          : { x: num(i.x, "tọa độ x (hoặc label)"), y: num(i.y, "tọa độ y") };
        await s.tap(d, p, { hold: i.hold_ms === undefined ? 0 : num(i.hold_ms, "hold_ms") / 1000,
          count: i.double === true ? 2 : 1, gate });
        return after(d, i, `Đã chạm ${want ? `"${want}" ở ` : ""}(${p.x}, ${p.y}).`);
      } },
    { name: "sim_swipe", aims: true, step: () => "Vuốt",
      label: "Vuốt màn hình máy giả lập", required: ["x1", "y1", "x2", "y2"],
      props: { device: DEVICE, x1: XY("x đầu"), y1: XY("y đầu"), x2: XY("x cuối"), y2: XY("y cuối"), look: LOOK,
        ms: { type: "number", description: "Thời gian vuốt (mặc định 300)" } },
      description: "Vuốt hay kéo từ điểm này tới điểm kia: cuộn danh sách, lật trang, kéo thanh trượt.",
      title: (_i, d) => `Vuốt màn hình ${d}?`,
      run: async (i, _c, chat, gate) => {
        const d = await s.pick(chat, str(i.device));
        await s.swipe(d, { x: num(i.x1, "x1"), y: num(i.y1, "y1") }, { x: num(i.x2, "x2"), y: num(i.y2, "y2") },
          i.ms === undefined ? 300 : num(i.ms, "ms"), gate);
        return after(d, i, "Đã vuốt.");
      } },
    { name: "sim_type", aims: true, step: (i) => (str(i.text) ? `Gõ "${brief(str(i.text)!)}"` : "Gõ chữ"),
      label: "Gõ vào máy giả lập", required: ["text"],
      props: { device: DEVICE, text: { type: "string", description: "Chữ cần gõ (tiếng Việt được)" }, look: LOOK,
        submit: { type: "boolean", description: "true: bấm Return sau khi gõ" } },
      description: "Gõ chữ vào ô đang chọn trên máy giả lập (chạm vào ô trước). Không gõ được vào ô mật khẩu.",
      title: (_i, d) => `Gõ chữ vào ${d}?`,
      run: async (i, _c, chat, gate) => {
        const d = await s.pick(chat, str(i.device));
        const text = typeof i.text === "string" ? i.text.slice(0, 5000) : "";
        if (!text && i.submit !== true) throw new Error("Thiếu chữ cần gõ.");
        await s.type(d, text, { submit: i.submit === true, gate });
        await s.settle(d);
        // Đọc lại ô vừa gõ: app có thể tự sửa chữ, cắt bớt hoặc bỏ qua.
        const now = await s.focus(d);
        const got = now?.kind === "field" ? ` Trong ô đang là: ${JSON.stringify(now.value)}` : "";
        const said = `Đã gõ ${[...text].length} ký tự.${got}`;
        return i.look === false ? { content: said, taint: !!got } : look(d, said);
      } },
    { name: "sim_button", step: (i) => PRESS[i.button as Button] ?? "Bấm nút",
      label: "Bấm nút máy giả lập", required: ["button"],
      props: { device: DEVICE, look: LOOK,
        button: { type: "string", enum: BUTTONS } },
      description: "Về màn hình chính, khóa máy, xoay, âm lượng, nút tác vụ, xem các app đang mở, lắc máy.",
      title: (_i, d) => `Bấm nút trên ${d}?`,
      run: async (i, _c, chat, gate) => {
        const b = String(i.button);
        if (!(BUTTONS as string[]).includes(b)) throw new Error("Không có nút này.");
        const d = await s.pick(chat, str(i.device));
        await s.button(d, b as Button, gate);
        return after(d, i, "Đã bấm.");
      } },
    { name: "sim_openurl", step: () => "Mở liên kết",
      label: "Mở liên kết trên máy giả lập", required: ["url"], guard: true,
      props: { device: DEVICE, look: LOOK,
        url: { type: "string", description: "https://… hoặc deep link tenapp://…" } },
      description: "Mở một địa chỉ web hay deep link trên máy giả lập, để thử liên kết sâu của app.",
      title: (i, d) => `Mở ${str(i.url, 200) ?? ""} trên ${d}?`,
      run: async (i, _c, chat, gate) => {
        const d = await s.pick(chat, str(i.device));
        await s.openUrl(d, str(i.url, 4096) ?? "", gate);
        return after(d, i, "Đã mở liên kết.");
      } },
    { name: "sim_appearance", step: () => "Đổi giao diện",
      label: "Đổi giao diện máy giả lập",
      props: { device: DEVICE, look: LOOK, appearance: { type: "string", enum: Object.keys(LOOKS) },
        contrast: { type: "boolean", description: "Tăng độ tương phản" },
        text_size: { type: "string", enum: SIZES, description: "Cỡ chữ của hệ thống" } },
      description: "Đổi sáng/tối, độ tương phản, cỡ chữ của máy giả lập, để kiểm app ở từng giao diện.",
      title: (_i, d) => `Đổi giao diện của ${d}?`,
      run: async (i, _c, chat, gate) => {
        const a = str(i.appearance);
        const size = str(i.text_size);
        if (a && !(a in LOOKS)) throw new Error("appearance chỉ nhận light hoặc dark.");
        if (size && !SIZES.includes(size)) throw new Error(`Không có cỡ chữ "${size}". Đang có: ${SIZES.join(", ")}`);
        if (!a && !size && typeof i.contrast !== "boolean") throw new Error("Chưa nói đổi gì.");
        const d = await s.pick(chat, str(i.device));
        await s.setLook(d.udid, { appearance: a, text: size,
          ...(typeof i.contrast === "boolean" ? { contrast: i.contrast ? "enabled" : "disabled" } : {}) }, gate);
        return after(d, i, "Đã đổi giao diện.");
      } },
    { name: "sim_record", label: "Quay màn hình máy giả lập", required: ["action"],
      props: { device: DEVICE, action: { type: "string", enum: ["start", "stop"] } },
      description: "Quay phim màn hình máy giả lập: start để bắt đầu, stop để dừng và nhận đường dẫn tệp MP4.",
      title: (_i, d) => `Quay màn hình ${d}?`,
      run: async (i, ctx, chat) => {
        const d = await s.pick(chat, str(i.device));
        if (i.action === "start") {
          await s.record(d.udid, ctx.draftDir);
          return { content: "Đang quay (tự dừng sau 10 phút). Xong thì gọi lại với action=stop." };
        }
        if (i.action !== "stop") throw new Error("action chỉ nhận start hoặc stop.");
        const r = await s.stopRec(d.udid);
        if (!r) throw new Error("Máy này không có đoạn nào đang quay.");
        return { content: `Đã quay ${r.seconds} giây: ${r.file}` };
      } },
    { name: "sim_log", quiet: true, label: "Đọc nhật ký {bundle_id}", readOnly: true, required: ["bundle_id"],
      props: { device: DEVICE, bundle_id: { type: "string", description: "Mã gói của app" },
        minutes: { type: "number", description: "Lấy bao nhiêu phút gần nhất (mặc định 5)" },
        lines: { type: "number", description: "Số dòng cuối (mặc định 200)" },
        debug: { type: "boolean", description: "true: cả dòng mức debug" } },
      description: "Nhật ký hệ thống của một app trên máy giả lập (Logger, os_log). print() thì xem ở xcode_run.",
      title: (i, d) => `Đọc nhật ký ${str(i.bundle_id) ?? "app"} trên ${d}`,
      run: async (i, _c, chat) => {
        const d = await s.pick(chat, str(i.device));
        const out = await s.log(d, str(i.bundle_id) ?? "", { lines: Number(i.lines) || undefined,
          minutes: Number(i.minutes) || undefined, debug: i.debug === true });
        return { content: out || "Không có dòng nhật ký nào.", taint: true };
      } },
  ];
  const chatOf = (ctx: ToolCtx) => {
    if (!ctx.env.conv) throw new Error("Lượt này không gắn đoạn chat nào.");
    return ctx.env.conv;
  };
  return specs.map((q): LocalTool => {
    const def: DeskToolDef = { name: q.name, label: q.label, description: q.description, readOnly: q.readOnly === true,
      family: "sim", input_schema: { type: "object", properties: q.props,
        ...(q.required?.length ? { required: q.required } : {}) } };
    return {
      def,
      // Máy giả lập chỉ có ích khi làm app: thư mục không có dự án Xcode thì không khai, đỡ dài lời nhắc cho model.
      available: (conv) => x.ready() && !!conv && folders(conv) && x.maybe(conv),
      classify: async (i, ctx): Promise<PermSpec[]> => {
        const chat = chatOf(ctx);
        const free = q.name === "sim_devices" || (q.name === "sim_boot" && !str(i.device) && i.off !== true);
        const d = free ? null : await s.pick(chat, str(i.device));
        const label = d ? name(d) : "";
        // Tắt máy do người dùng (hay đoạn chat khác) đang dùng là mất việc đang dở trên đó: luôn hỏi, quyền đã cho với
        // máy này không tính. Máy do chính đoạn chat này bật thì dọn được.
        const off = q.name === "sim_boot" && i.off === true && !!d && !x.mine(d.udid, chat);
        const key = `${off ? "simoff" : "sim"}:${d?.udid ?? "list"}`;
        return [{ cls: q.name === "sim_devices" ? "exec-read" : "simulator",
          target: { kind: d ? "app" : "none", id: key, label: label || "Máy giả lập" }, key,
          title: q.title(i, label).replace(/ {2,}/g, " ").replace(/ \?/, "?"), detail: str(i.text, 300) ?? "",
          session: !off, always: !off, ...(off ? { irreversible: true } : {}), ...(q.guard ? { guard: true } : {}) }];
      },
      run: async (i, ctx) => {
        const chat = chatOf(ctx);
        const doing = q.step?.(i);
        const gate: Gate = { signal: ctx.signal, free: () => true };
        if (q.quiet && !doing) return q.run(i, ctx, chat, gate);
        const d = await s.pick(chat, str(i.device));
        if (!q.quiet) show.step(chat, ctx.env.turn, d.udid);
        if (!doing) return q.run(i, ctx, chat, gate);
        return hands.step(d.udid, chat, doing, {
          signal: ctx.signal,
          onWait: () => ctx.progress("Người dùng đang cầm máy giả lập. Chờ được trả máy…"),
        }, async (again: Again, mine) => {
          if (again === "cut") return look(d, HALF);
          if (again && q.aims) return look(d, STALE);
          // Chỉ nhấc ngón tay của chính bước này; lúc còn đang chờ thì ngón trên máy là của người dùng.
          const stop = () => s.cancel(d.udid);
          ctx.signal.addEventListener("abort", stop);
          try {
            return await q.run(i, ctx, chat, mine);
          } finally {
            ctx.signal.removeEventListener("abort", stop);
          }
        });
      },
    };
  });
}
