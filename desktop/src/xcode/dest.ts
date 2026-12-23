// Nơi chạy: máy Mac này, máy giả lập, hay "chỉ dựng" cho một nền tảng. Đọc từ `xcodebuild -showdestinations` (đúng
// những gì scheme nhận) và ghép trạng thái đang bật từ simctl.
export type DestKind = "mac" | "sim" | "any" | "device";
export type Dest = {
  /** Chuỗi cho -destination, cũng là khóa để nhớ lựa chọn. */
  id: string;
  kind: DestKind;
  platform: string;
  name: string;
  os: string;
  udid?: string;
  booted?: boolean;
};

const HEAD = /^\s*(?:Destinations compatible with|Available destinations for)/;
const STOP = /^\s*(?:Destinations incompatible with|Ineligible destinations for)/;

function toDest(line: string): Dest | null {
  const body = /^\{\s*(.+?)\s*\}$/.exec(line)?.[1];
  if (!body) return null;
  // Tên máy có thể chứa dấu phẩy và ngoặc ("Designed for [iPad,iPhone]"): chỉ cắt ở dấu phẩy đứng trước "khóa:".
  const f = Object.fromEntries(body.split(/,\s*(?=\w+:)/).map((kv) => {
    const i = kv.indexOf(":");
    return [kv.slice(0, i).trim(), kv.slice(i + 1).trim()];
  })) as Record<string, string | undefined>;
  const platform = f.platform ?? "";
  const name = f.name ?? "";
  if (!platform || !name || f.error || platform === "DriverKit") return null;
  const variant = f.variant ?? "";
  // "Designed for iPad" không chạy được bằng dòng lệnh; DriverKit không phải app.
  if (variant && variant !== "Mac Catalyst") return null;
  const v = variant ? `,variant=${variant}` : "";
  const any = !f.id || f.id.includes("placeholder");
  if (any) return { id: `generic/platform=${platform}${v}`, kind: "any", platform: variant || platform, name, os: "" };
  if (platform === "macOS")
    return { id: `platform=macOS${v}`, kind: "mac", platform: variant || platform, name, os: "" };
  const kind = platform.endsWith("Simulator") ? "sim" : "device";
  return { id: `platform=${platform},id=${f.id}`, kind, platform, name, os: f.OS ?? "", udid: f.id };
}

/** Danh sách nơi chạy, bỏ trùng. Máy thật được nhận ra để nơi gọi quyết định có đưa vào hay không. */
export function parseDestinations(out: string): Dest[] {
  const list = new Map<string, Dest>();
  let on = false;
  for (const line of out.split("\n")) {
    if (HEAD.test(line)) on = true;
    else if (STOP.test(line)) on = false;
    else if (on) {
      const d = toDest(line.trim());
      if (d && !list.has(d.id)) list.set(d.id, d);
    }
  }
  const all = [...list.values()];
  const real = new Set(all.filter((d) => d.kind !== "any").map((d) => d.platform));
  // Gói Swift khai mọi nền tảng: mục "chỉ dựng" chỉ giữ cho máy giả lập iPhone và nền tảng thật sự có máy để chạy.
  const keep = all.filter((d) => d.kind !== "any" || d.platform === "iOS Simulator"
    || (d.platform.endsWith("Simulator") && real.has(d.platform)));
  return keep.length ? keep : all.filter((d) => d.platform.endsWith("Simulator") || d.platform === "macOS");
}

/** type: mã loại máy của Xcode (cỡ màn hình). */
export type SimDevice = { udid: string; name: string; os: string; booted: boolean; type: string };
/** `simctl list -j devices`: chỉ máy còn dùng được. */
export function parseSims(json: string): SimDevice[] {
  const j = JSON.parse(json) as { devices?: Record<string, Record<string, unknown>[]> };
  return Object.entries(j.devices ?? {}).flatMap(([rt, list]) => {
    const os = (/SimRuntime\.\w+?-([\d-]+)$/.exec(rt)?.[1] ?? "").replace(/-/g, ".");
    return list.filter((d) => d.isAvailable !== false && typeof d.udid === "string").map((d) =>
      ({ udid: String(d.udid), name: String(d.name ?? ""), os, booted: d.state === "Booted",
        type: String(d.deviceTypeIdentifier ?? "") }));
  });
}

export const withState = (list: Dest[], sims: SimDevice[]): Dest[] => {
  const on = new Set(sims.filter((s) => s.booted).map((s) => s.udid));
  return list.map((d) => (d.udid && on.has(d.udid) ? { ...d, booted: true } : d));
};

const gen = (d: { name: string }) => Number(/iPhone (\d+)/.exec(d.name)?.[1] ?? 0);
const cmp = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true });
/** iPhone đời mới nhất ở iOS mới nhất; cùng đời thì máy tên ngắn (không phải Pro Max). */
export function newestPhone<T extends { name: string; os: string }>(list: T[]): T | undefined {
  const phones = list.filter((d) => d.name.startsWith("iPhone"));
  const os = phones.map((d) => d.os).sort(cmp).at(-1);
  return phones.filter((d) => d.os === os).sort((a, b) => gen(b) - gen(a) || a.name.length - b.name.length)[0];
}
/**
 * Lựa chọn khi người dùng chưa chọn: máy giả lập đang bật, rồi máy Mac (với gói Swift hay app chỉ có cho Mac), rồi
 * iPhone đời mới nhất ở iOS mới nhất.
 */
export function pickDest(list: Dest[], isPackage: boolean): Dest | null {
  const mac = list.find((d) => d.id === "platform=macOS");
  if (isPackage && mac) return mac;
  const on = list.find((d) => d.booted);
  if (on) return on;
  const phone = newestPhone(list.filter((d) => d.kind === "sim"));
  return phone ?? mac ?? list.find((d) => d.kind === "sim") ?? list.find((d) => d.kind === "mac") ?? list[0] ?? null;
}
