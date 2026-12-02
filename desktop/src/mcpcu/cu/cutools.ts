// Công cụ `computer`: chụp màn hình, phóng to, chuột, phím, cuộn, kéo. Tọa độ model gửi là pixel của ảnh chụp gần nhất;
// đổi về điểm màn hình ở đây. Trước mỗi thao tác: kiểm mức của app đích (tiers.ts), xin quyền theo app (control.ts),
// rồi helper kiểm lại đúng app đó ngay lúc làm (expectPid, cả điểm thả khi kéo) và không bao giờ đụng cửa sổ của
// Synchro. Phím xét theo app đang giữ bàn phím, không phải app ở trước.
import type { DeskImage } from "../../../../shared/desktop/protocol";
import type { LocalTool, PermSpec, ToolCtx, ToolResult } from "../../contracts";
import { InputError, NONE, num, oneOf, perm, reqNum, str } from "../common";
import { controlSpec } from "./control";
import type { HelperApi } from "./helper";
import type { ControlState } from "./takeover";
import { captureFilter, type Need } from "./tiers";
import type { TierStore } from "./tierstore";

export const ACTIONS = [
  "screenshot", "zoom", "click", "double_click", "right_click", "move", "drag", "scroll", "type", "key", "wait",
  "cursor",
] as const;
export type Action = (typeof ACTIONS)[number];

export type AppHit = { pid: number; bundleId?: string; name: string; self?: boolean };
export type Shot = {
  data: string;
  mime: "image/jpeg";
  width: number;
  height: number;
  display: { id: number; x: number; y: number; w: number; h: number };
  region: [number, number, number, number];
};
// Hình học của ảnh chụp gần nhất mỗi đoạn chat: ảnh rộng width×height pixel phủ vùng region (điểm, toàn cục).
export type ShotGeom = { width: number; height: number; region: [number, number, number, number]; display: number };

/** Đổi tọa độ pixel trên ảnh chụp sang điểm màn hình. Ngoài ảnh thì báo lỗi bằng lời, không kẹp lặng lẽ. */
export function toScreen(g: ShotGeom, x: number, y: number): { x: number; y: number } {
  if (x < 0 || y < 0 || x > g.width || y > g.height) {
    const size = `${g.width}×${g.height}`;
    throw new InputError(`Tọa độ (${x}, ${y}) nằm ngoài ảnh chụp ${size}. Chụp lại màn hình rồi thử lại.`);
  }
  const [rx, ry, rw, rh] = g.region;
  return { x: rx + (x * rw) / g.width, y: ry + (y * rh) / g.height };
}

/** Vùng pixel trên ảnh chụp → vùng điểm màn hình (cho zoom). */
export function regionToScreen(g: ShotGeom, r: number[]): [number, number, number, number] {
  if (r.length !== 4 || r.some((v) => typeof v !== "number" || !Number.isFinite(v))) {
    throw new InputError("region phải là [x, y, rộng, cao] theo pixel của ảnh chụp gần nhất.");
  }
  const a = toScreen(g, r[0], r[1]);
  const b = toScreen(g, Math.min(g.width, r[0] + r[2]), Math.min(g.height, r[1] + r[3]));
  if (b.x - a.x < 4 || b.y - a.y < 4) throw new InputError("Vùng phóng to quá nhỏ.");
  return [a.x, a.y, b.x - a.x, b.y - a.y];
}

// Chuột phải (menu Dán, Dịch vụ) và kéo thả (thả chữ vào ô nhập) làm được việc của bàn phím, nên xếp mức "rich".
const NEED: Record<Action, Need | null> = {
  screenshot: "see", zoom: "see", cursor: null, wait: null, move: null,
  click: "pointer", double_click: "pointer", scroll: "pointer", right_click: "rich", drag: "rich",
  type: "keys", key: "keys",
};
export const MAX_TYPE = 20_000;

/** Tổ hợp mở Spotlight hay trình khởi chạy (⌘Space, ⌥Space, ⌃Space…): gõ tiếp vào đó là chạy lệnh, mở app bị chặn. */
const LAUNCH_MODS = ["cmd", "command", "meta", "super", "ctrl", "control", "alt", "option", "opt"];
export function isLauncherCombo(keys: string): boolean {
  const parts = keys.toLowerCase().split("+").map((x) => x.trim());
  if (parts.length < 2 || parts.at(-1) !== "space") return false;
  return parts.slice(0, -1).some((m) => LAUNCH_MODS.includes(m));
}

// pid đã duyệt cho từng lời gọi (id phong bì), helper kiểm lại lúc làm. Lời gọi bị từ chối hay bị chặn thì run không
// chạy, nên mục cũ tự hết hạn sau 10 phút thay vì nằm mãi.
type Expect = { pid: number; endPid?: number; at: number };
const EXPECT_TTL = 10 * 60_000;

export class ExpectMap {
  private m = new Map<string, Expect>();
  set(id: string, e: Omit<Expect, "at">): void {
    const now = Date.now();
    for (const [k, v] of this.m) if (now - v.at > EXPECT_TTL) this.m.delete(k);
    this.m.set(id, { ...e, at: now });
  }
  take(id: string): Expect | undefined {
    const e = this.m.get(id);
    this.m.delete(id);
    return e && Date.now() - e.at <= EXPECT_TTL ? e : undefined;
  }
  get size(): number {
    return this.m.size;
  }
}

export type FeedItem = { at: number; action: string; text: string; ok: boolean; x?: number; y?: number };
export type CuFeed = {
  shot(s: { data: string; mime: string; width: number; height: number; chat: string | null }): void;
  action(i: FeedItem): void;
};

export type CuDeps = {
  helper: HelperApi;
  tiers: TierStore;
  control: ControlState;
  feed: CuFeed;
  // Cửa sổ xuyên chuột của Synchro (viền điều khiển): helper bỏ qua khi tìm app dưới điểm.
  skipWindows(): number[];
};

const SCHEMA = {
  type: "object",
  properties: {
    action: { type: "string", enum: [...ACTIONS] },
    x: { type: "number", description: "Pixel ngang trên ảnh chụp gần nhất" },
    y: { type: "number", description: "Pixel dọc trên ảnh chụp gần nhất" },
    to_x: { type: "number", description: "drag: điểm thả" },
    to_y: { type: "number" },
    text: { type: "string", description: "type: chữ cần gõ (Unicode, tiếng Việt có dấu được)" },
    keys: { type: "string", description: "key: tổ hợp như cmd+s, cmd+shift+t, return, escape, tab, down" },
    repeat: { type: "number", description: "key: số lần nhấn (≤ 50)" },
    direction: { type: "string", enum: ["up", "down", "left", "right"], description: "scroll" },
    amount: { type: "number", description: "scroll: số nấc (mặc định 3)" },
    modifiers: { type: "array", items: { type: "string" }, description: "click: cmd, shift, alt, ctrl" },
    region: { type: "array", items: { type: "number" }, description: "zoom: [x, y, rộng, cao] theo pixel ảnh" },
    display: { type: "number", description: "screenshot: chỉ số màn hình (0 là màn hình chính)" },
    ms: { type: "number", description: "wait: số mili giây (≤ 10000)" },
  },
  required: ["action"],
};

export class ComputerTool implements LocalTool {
  readonly def = {
    name: "computer",
    family: "computer" as const,
    readOnly: false,
    label: "Thao tác máy tính: {action}",
    description:
      "Nhìn và điều khiển màn hình máy Mac của người dùng. Chụp màn hình trước, rồi click, gõ, cuộn theo " +
      "pixel của ảnh vừa chụp (ảnh thu về cạnh dài ≤ 1456 px). zoom chỉ để nhìn rõ; tọa độ vẫn tính theo ảnh " +
      "chụp đầy đủ. Ưu tiên app_ui (Trợ năng) hoặc applescript_run khi được, computer là cách cuối. Không gõ " +
      "mật khẩu. Người dùng giành chuột hay bấm ⌃⌘Esc thì dừng và hỏi lại.",
    input_schema: SCHEMA,
  };

  private shots = new Map<string, ShotGeom>();
  readonly expect = new ExpectMap();

  constructor(private readonly d: CuDeps) {}

  private geom(chat: string | null): ShotGeom {
    const g = this.shots.get(chat ?? "");
    if (!g) throw new InputError("Chưa có ảnh chụp màn hình trong đoạn chat này. Gọi action screenshot trước.");
    return g;
  }

  private async hitAt(ctx: ToolCtx, x: number, y: number): Promise<AppHit> {
    const p = toScreen(this.geom(ctx.env.conv), x, y);
    const hit = await this.d.helper.call<AppHit | null>("whoAt", { ...p, skipWindows: this.d.skipWindows() });
    if (!hit) throw new InputError(`Không có cửa sổ nào ở (${x}, ${y}).`);
    return hit;
  }

  private appSpec(hit: AppHit, need: Need, verb: string): PermSpec {
    return controlSpec(hit, this.d.tiers.info(hit), need, verb);
  }

  async classify(input: Record<string, unknown>, ctx: ToolCtx): Promise<PermSpec[]> {
    const action = oneOf(input, "action", ACTIONS);
    const need = NEED[action];
    if (need === null) return [];
    if (need === "see") {
      const why = "Synchro xem màn hình để làm việc bạn nhờ.";
      return [perm("screen", NONE, "screen", "Cho Synchro chụp màn hình?", why)];
    }
    let hit: AppHit;
    if (need === "keys") {
      if (action === "key" && isLauncherCombo(str(input, "keys", 64) ?? "")) {
        const why = "Phím tắt mở Spotlight hay trình khởi chạy bị chặn. Mở ứng dụng bằng công cụ apps (action open).";
        return [perm("app-control", NONE, "launcher", "Mở trình khởi chạy?", String(input.keys), { blocked: why })];
      }
      // App đang giữ bàn phím (có thể là bảng Spotlight, Alfred), không phải app ở trước.
      const focus = await this.d.helper.call<AppHit | null>("focused");
      if (!focus) throw new InputError("Không có ứng dụng nào đang nhận bàn phím để gõ vào.");
      hit = focus;
    } else {
      hit = await this.hitAt(ctx, reqNum(input, "x"), reqNum(input, "y"));
      if (action === "drag") {
        const end = await this.hitAt(ctx, reqNum(input, "to_x"), reqNum(input, "to_y"));
        this.expect.set(ctx.env.id, { pid: hit.pid, endPid: end.pid });
        if (end.pid !== hit.pid) {
          return [this.appSpec(hit, need, ""), this.appSpec(end, need, "Kéo sang một ứng dụng khác")];
        }
        return [this.appSpec(hit, need, "")];
      }
    }
    this.expect.set(ctx.env.id, { pid: hit.pid });
    let verb = "";
    if (action === "type") {
      const text = str(input, "text", MAX_TYPE) ?? "";
      const more = text.length > 2000 ? `… (${text.length} ký tự)` : "";
      verb = `Gõ: ${text.slice(0, 2000)}${more}`;
    } else if (action === "key") verb = `Phím ${input.keys}`;
    return [this.appSpec(hit, need, verb)];
  }

  async run(input: Record<string, unknown>, ctx: ToolCtx): Promise<ToolResult> {
    const action = oneOf(input, "action", ACTIONS);
    const expected = this.expect.take(ctx.env.id);
    const expectPid = expected?.pid;
    const call = <T>(m: string, p: Record<string, unknown>, timeoutMs = 20_000) =>
      this.d.helper.call<T>(m, p, { signal: ctx.signal, timeoutMs });
    const chat = ctx.env.conv;
    const note = (text: string, ok = true, at?: { x: number; y: number }) =>
      this.d.feed.action({ at: Date.now(), action, text, ok, ...at });

    if (action === "wait") {
      const ms = Math.max(0, Math.min(10_000, num(input, "ms") ?? 1000));
      await new Promise((r) => setTimeout(r, ms));
      return { content: `Đã chờ ${ms} ms.` };
    }
    if (action === "cursor") {
      const c = await call<{ x: number; y: number }>("cursor", {});
      const g = this.shots.get(chat ?? "");
      if (!g) return { content: `Con trỏ ở (${Math.round(c.x)}, ${Math.round(c.y)}) điểm màn hình.` };
      const [rx, ry, rw, rh] = g.region;
      const px = Math.round(((c.x - rx) * g.width) / rw);
      const py = Math.round(((c.y - ry) * g.height) / rh);
      return { content: `Con trỏ ở (${px}, ${py}) theo pixel của ảnh chụp gần nhất.` };
    }
    if (action === "screenshot" || action === "zoom") {
      const filter = captureFilter(this.d.tiers.get());
      const params: Record<string, unknown> = { ...filter, maxEdge: 1456, maxBytes: 1_500_000 };
      if (action === "zoom") params.region = regionToScreen(this.geom(chat), input.region as number[]);
      else if (num(input, "display") !== undefined) params.display = await this.displayId(num(input, "display")!);
      const s = await call<Shot>("screenshot", params, 20_000);
      const image: DeskImage = { data: s.data, mime: s.mime };
      this.d.feed.shot({ data: s.data, mime: s.mime, width: s.width, height: s.height, chat });
      if (action === "screenshot") {
        this.shots.set(chat ?? "", { width: s.width, height: s.height, region: s.region, display: s.display.id });
        note(`Chụp màn hình ${s.width}×${s.height}`);
        return {
          content:
            `Ảnh màn hình ${s.width}×${s.height} px (màn hình ${s.display.w}×${s.display.h} điểm). ` +
            "Cửa sổ của Synchro và của app bị chặn không có trong ảnh. Tọa độ click tính theo pixel của ảnh này.",
          images: [image],
        };
      }
      note("Phóng to một vùng");
      const content = `Ảnh phóng to ${s.width}×${s.height} px. Tọa độ thao tác vẫn theo ảnh chụp đầy đủ.`;
      return { content, images: [image] };
    }

    await this.d.control.begin(ctx.env.turn);
    const base = { expectPid, skipWindows: this.d.skipWindows() };
    try {
      if (action === "type" || action === "key") {
        const text = str(input, "text", MAX_TYPE) ?? "";
        const keyArgs = { ...base, keys: str(input, "keys", 64), repeat: num(input, "repeat") };
        const r =
          action === "type"
            ? await call<{ target: AppHit }>("type", { ...base, text }, 120_000)
            : await call<{ target: AppHit }>("key", keyArgs);
        const what = action === "type" ? `Đã gõ ${(input.text as string).length} ký tự` : `Đã nhấn ${input.keys}`;
        note(`${what} vào ${r.target.name}`);
        return { content: `${what} vào ${r.target.name}.` };
      }
      const g = this.geom(chat);
      const x = reqNum(input, "x");
      const y = reqNum(input, "y");
      const p = toScreen(g, x, y);
      if (action === "move") {
        await call("mouse", { action: "move", ...p });
        note("Di chuột", true, { x, y });
        return { content: `Đã đưa chuột tới (${x}, ${y}).` };
      }
      if (action === "scroll") {
        const dir = str(input, "direction", 8) ?? "down";
        const n = Math.max(1, Math.min(30, num(input, "amount") ?? 3)) * 40;
        const dy = dir === "down" ? -n : dir === "up" ? n : 0;
        const dx = dir === "right" ? -n : dir === "left" ? n : 0;
        const r = await call<{ target: AppHit }>("mouse", { ...base, action: "scroll", ...p, dx, dy });
        note(`Cuộn ${dir} trong ${r.target.name}`, true, { x, y });
        return { content: `Đã cuộn ${dir} trong ${r.target.name}.` };
      }
      if (action === "drag") {
        const to = toScreen(g, reqNum(input, "to_x"), reqNum(input, "to_y"));
        const dragArgs = { ...base, action: "drag", ...p, toX: to.x, toY: to.y, expectEndPid: expected?.endPid };
        const r = await call<{ target: AppHit }>("mouse", dragArgs);
        note(`Kéo trong ${r.target.name}`, true, { x, y });
        return { content: `Đã kéo từ (${x}, ${y}) tới (${input.to_x}, ${input.to_y}) trong ${r.target.name}.` };
      }
      const count = action === "double_click" ? 2 : 1;
      const button = action === "right_click" ? "right" : "left";
      const mods = Array.isArray(input.modifiers) ? input.modifiers.filter((m) => typeof m === "string") : [];
      const r = await call<{ target: AppHit }>("mouse", { ...base, action: "click", ...p, count, button, mods });
      note(`Click trong ${r.target.name}`, true, { x, y });
      return { content: `Đã ${action === "click" ? "click" : action} tại (${x}, ${y}) trong ${r.target.name}.` };
    } catch (e) {
      note((e as Error).message, false);
      throw e;
    }
  }

  private async displayId(index: number): Promise<number> {
    const list = await this.d.helper.call<{ id: number; main: boolean }[]>("displays");
    const sorted = [...list].sort((a, b) => Number(b.main) - Number(a.main));
    const d = sorted[Math.trunc(index)];
    if (!d) throw new InputError(`Không có màn hình số ${index}; máy có ${list.length} màn hình.`);
    return d.id;
  }
}
