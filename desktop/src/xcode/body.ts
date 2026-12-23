// Hình dáng của một loại máy, đọc từ hồ sơ máy trong Xcode của người dùng lúc chạy: cỡ màn hình, độ bo góc, viền, đảo
// hay tai thỏ, các nút cứng nằm ở đâu và gửi mã gì. Khung Xcode tự vẽ thân máy từ các con số này; không chép hay dùng
// ảnh nào của Xcode.
import fs from "node:fs";
import path from "node:path";
import type { Runner } from "./run";

/**
 * Nút cứng, theo điểm, khi cầm dọc. along: từ góc trên (hoặc góc trái) của thân máy tới đầu nút; số âm: từ góc kia tới
 * cuối nút. Nút tròn dưới màn hình nằm giữa.
 */
export type HardKey = { id: string; page: number; usage: number; side: "left" | "right" | "top" | "bottom";
  along: number; length: number };
export type Corners = [number, number, number, number];
export type Body = {
  /** Cỡ màn hình theo điểm, cầm dọc. */
  w: number;
  h: number;
  /** Số điểm ảnh trên một điểm. */
  scale: number;
  /** Bo góc của màn hình và của thân máy, theo điểm: trên trái, trên phải, dưới phải, dưới trái (máy gập có hai cỡ). */
  corners: Corners;
  outer: Corners;
  bezel: { left: number; right: number; top: number; bottom: number };
  /** island: hình của máy đã có sẵn đảo. notch: hình không có, khung phải vẽ. */
  sensor: { kind: "island" | "notch" | "none"; w: number; h: number };
  /** Máy có nút tròn dưới màn hình. */
  home: boolean;
  keys: HardKey[];
};

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec => (v && typeof v === "object" ? (v as Rec) : {});
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const CHROME = "/Library/Developer/DeviceKit/Chrome";

/** Cỡ trang PDF (chỉ đọc con số ở đầu tệp, không vẽ gì). */
async function pdfSize(f: string) {
  const b = await fs.promises.readFile(f, "latin1").catch((e: Error) => {
    console.warn("[sim] cỡ nút của máy:", e.message);
    return "";
  });
  const m = /\/MediaBox \[\s*[\d.-]+ [\d.-]+ ([\d.]+) ([\d.]+)\s*\]/.exec(b);
  return { w: Number(m?.[1]) || 0, h: Number(m?.[2]) || 0 };
}

/** dir: gói của loại máy (bundlePath trong simctl list devicetypes). chrome: chỗ Xcode để số đo viền máy. */
export async function readBody(run: Runner, dir: string, chrome = CHROME): Promise<Body | null> {
  const res = path.join(dir, "Contents/Resources");
  const plist = async (f: string) => {
    const r = await run("/usr/bin/plutil", ["-convert", "json", "-o", "-", path.join(res, f)]);
    return r.code === 0 ? rec(JSON.parse(r.out)) : {};
  };
  const [cap, profile] = await Promise.all([plist("capabilities.plist"), plist("profile.plist")]);
  const c = rec(cap.capabilities ?? cap);
  const main = (Array.isArray(c.displays) ? c.displays.map(rec) : []).find((d) => d.displayType === "integrated") ?? {};
  // Xcode cũ chưa ghi mục displays: cỡ màn hình nằm ở ScreenDimensionsCapability hoặc profile.plist.
  const old = rec(c.ScreenDimensionsCapability);
  const scale = num(main.scale) || num(old["main-screen-scale"]) || num(profile.mainScreenScale);
  const w = num(main.width) || num(old["main-screen-width"]) || num(profile.mainScreenWidth);
  const h = num(main.height) || num(old["main-screen-height"]) || num(profile.mainScreenHeight);
  if (!scale || !w || !h) return null;
  const corners = ["UL", "UR", "LR", "LL"]
    .map((k) => num(main[`cornerRadius${k}`]) || num(c.DeviceCornerRadius)) as Corners;
  // Góc nhỏ hơn hẳn ba góc kia là phía bản lề của máy gập: thân máy ở đó cũng gần vuông.
  const wide = Math.max(...corners);
  const shell = (outer: number) => corners.map((r) => (r >= wide / 2 ? outer : r + 8)) as Corners;
  const body: Body = { w: Math.round(w / scale), h: Math.round(h / scale), scale, corners, outer: shell(wide + 18),
    bezel: { left: 18, right: 18, top: 18, bottom: 18 }, sensor: { kind: "none", w: 0, h: 0 },
    home: c.HomeButtonType === 1, keys: [] };
  const sensor = typeof profile.sensorBarImage === "string" ? profile.sensorBarImage : "";
  if (c.DeviceSupportsDynamicIsland === true) body.sensor = { kind: "island", w: 0, h: 0 };
  else if (/^[\w-]+$/.test(sensor))
    body.sensor = { kind: "notch", ...await pdfSize(path.join(res, `${sensor}.pdf`)) };
  const id = String(main.chromeIdentifier ?? profile.chromeIdentifier ?? "").split(".").at(-1)!;
  const at = path.join(chrome, `${id}.devicechrome/Contents/Resources`);
  const file = path.join(at, "chrome.json");
  if (!/^\w+$/.test(id) || !fs.existsSync(file)) return body;
  const j = rec(JSON.parse(await fs.promises.readFile(file, "utf8")));
  const z = rec(rec(j.images).sizing);
  body.bezel = { left: num(z.leftWidth), right: num(z.rightWidth), top: num(z.topHeight), bottom: num(z.bottomHeight) };
  const outer = num(rec(rec(j.paths).simpleOutsideBorder).cornerRadiusX);
  if (outer) body.outer = shell(outer);
  for (const k of (Array.isArray(j.inputs) ? j.inputs : []).map(rec)) {
    const side = k.anchor;
    if (k.type !== "button" || (side !== "left" && side !== "right" && side !== "top" && side !== "bottom")) continue;
    const o = rec(rec(k.offsets).normal);
    const flat = side === "top" || side === "bottom";
    const img = typeof k.image === "string" && !k.image.includes("/") ? await pdfSize(path.join(at, `${k.image}.pdf`))
      : { w: 0, h: 0 };
    body.keys.push({ id: String(k.name), page: num(k.usagePage), usage: num(k.usage), side,
      along: num(flat ? o.x : o.y), length: flat ? img.w : img.h });
  }
  return body;
}
