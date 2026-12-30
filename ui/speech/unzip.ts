// Mở gói ZIP nhạc đã tách ngay trong trình duyệt, để mỗi phần thành một làn nghe được.
import { tr, trc } from "../i18n";

export type Part = { id: string; name: string; url: string; file: string };
const NAME: [RegExp, () => string][] = [
  [/vocal|voice/, () => trc("Giọng hát", "Speech")], [/drum/, () => trc("Trống", "Speech")], [/bass/, () => "Bass"],
    [/guitar/, () => "Guitar"],
  [/piano|keys/, () => "Piano"], [/instrumental|accompan|no_vocals|music/, () => trc("Nhạc nền", "Speech")],
  [/other|rest/, () => tr("Phần còn lại")],
];
/** two: gói chỉ có hai phần, phần không phải giọng hát là nhạc nền dù tệp mang tên gì. */
export function partName(file: string, two: boolean): string {
  const base = file.split("/").pop()!.replace(/\.[a-z0-9]+$/i, "").toLowerCase();
  const hit = NAME.find(([re]) => re.test(base));
  if (two && (!hit || /other|rest/.test(base))) return trc("Nhạc nền", "Speech");
  return hit ? hit[1]() : base.replace(/[_-]+/g, " ");
}
const MIME: Record<string, string> = { mp3: "audio/mpeg", wav: "audio/wav", m4a: "audio/mp4", ogg: "audio/ogg",
  opus: "audio/ogg", flac: "audio/flac" };
const open = new Map<string, Part[]>();
/** Các phần của gói có mã id. Giữ hai gói gần nhất trong bộ nhớ; gói cũ hơn thì đọc lại khi cần. */
export async function partsOf(id: string, url: string): Promise<Part[]> {
  const got = open.get(id);
  if (got) return got;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const JSZip = (await import("jszip")).default, zip = await JSZip.loadAsync(await r.blob());
  const files = Object.values(zip.files).filter((f) => !f.dir && MIME[ext(f.name)] && !f.name.startsWith("__MACOSX"));
  if (!files.length) throw new Error("gói không có tệp âm thanh nào");
  const parts = await Promise.all(files.map(async (f) => ({
    id: `${id}:${f.name}`, name: partName(f.name, files.length === 2), file: f.name.split("/").pop()!,
    url: URL.createObjectURL(new Blob([await f.async("arraybuffer")], { type: MIME[ext(f.name)] })),
  })));
  open.set(id, parts);
  for (const [k, l] of [...open].slice(0, -2)) { l.forEach((p) => URL.revokeObjectURL(p.url)); open.delete(k); }
  return parts;
}
const ext = (n: string) => n.split(".").pop()!.toLowerCase();
