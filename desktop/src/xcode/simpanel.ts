// Kênh của thẻ "Thiết bị" trong khung Xcode: danh sách máy, đường sống tới máy, nút, quay phim, chụp rồi vẽ lên ảnh
// và gửi vào đoạn chat. Mọi việc ở đây do chính người dùng bấm nên không qua thẻ duyệt.
import fs from "node:fs";
import path from "node:path";
import { shell } from "electron";
import type { Core } from "../agent/core";
import { isCodeKey } from "../chatkeys";
import type { ShellHooks } from "../contracts";
import type { Phone } from "./device";
import { newestPhone, type SimDevice } from "./dest";
import type { Body } from "./body";
import type { DriverState } from "./driver";
import type { XcodeEnv } from "./env";
import type { Hands } from "./hands";
import type { Live } from "./live";
import type { Xcode } from "./service";
import type { Button, Look, Sims } from "./sim";
import { BUTTONS } from "./simtools";
import { Stream } from "./stream";

export type SimView = {
  list: SimDevice[];
  phones: Phone[];
  udid: string | null;
  driver: DriverState;
  /** Thời điểm bắt đầu quay, khi đang quay. */
  rec: number | null;
  look: Look | null;
  lock: boolean;
};

const obj = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const text = (v: unknown, n = 1000) => (typeof v === "string" && v && v.length <= n ? v : undefined);
// Ảnh khung hình của người dùng vẽ lên: PNG tối đa 20 MB.
const PNG = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/;

export type SimParts = { x: Xcode; sims: Sims; live: Live; hands: Hands };

export function registerSims(h: ShellHooks, core: Core, { x, sims: s, live, hands }: SimParts,
  key: (p: unknown) => string, openViewer: (env: XcodeEnv, udid: string) => Promise<void>) {
  const V = ["simulator"];
  s.onChange((udid) => h.ipc.send("simulator", "sim:changed", { udid }));
  x.onBoot((udid, at) => h.ipc.send("simulator", "sim:boot", { udid, at }));
  // Tạm dừng, khóa máy: đoạn đang quay phải được đóng lại cho xem được; trình điều khiển giữ nguyên để lần sau nhanh.
  core.pause.onHalt(() => void s.stopAll({ drivers: false }));

  const device = async (p: unknown) => {
    const udid = text(obj(p).udid, 60);
    const d = (await s.list()).find((q) => q.udid === udid);
    if (!d) throw new Error("Máy giả lập này không còn. Chọn máy khác.");
    return d;
  };
  const view = async (p: unknown): Promise<SimView> => {
    const chat = key(p);
    const [list, phones] = await Promise.all([s.list(), x.phones()]);
    const on = list.filter((d) => d.booted);
    const want = s.chosen(chat);
    const known = list.some((d) => d.udid === want) || phones.some((d) => d.udid === want);
    const udid = known ? want : on[0]?.udid ?? (newestPhone(list) ?? list.at(-1))?.udid ?? null;
    const now = list.find((d) => d.udid === udid);
    // Máy đang khởi động chưa trả lời câu hỏi về giao diện: khung vẫn hiện, nút sáng/tối chờ lần sau.
    const look = now?.booted ? await s.look(now.udid).catch((e: Error) => {
      console.warn("[sim] giao diện của máy:", e.message);
      return null;
    }) : null;
    return { list, phones, udid, driver: (udid && s.states.get(udid)) || "off", rec: udid ? s.recording(udid) : null,
      look, lock: !!(await s.canLock()) };
  };
  h.ipc.handle("sim:view", V, view);
  h.ipc.handle("sim:pick", V, (p) => {
    s.choose(key(p), text(obj(p).udid, 60) ?? "");
    return view(p);
  });
  h.ipc.handle("sim:power", V, async (p) => {
    const d = await device(p);
    s.choose(key(p), d.udid);
    if (obj(p).on === true) await s.boot(d.udid, core.pause.signal());
    else await s.shutdown(d.udid);
    return view(p);
  });
  // Hình chạy liên tục, chạm và phím: một cổng riêng cho mỗi lần xem (kiểu tin ở stream.ts).
  h.ipc.onPort("sim:live", V, (port, p) => {
    let open: Stream | null = null;
    let shut = false;
    const early: unknown[] = [];
    port.on("message", (e) => (open ? open.hear(e.data) : early.push(e.data)));
    port.on("close", () => {
      shut = true;
      open?.close();
    });
    port.start();
    device(p).then((d) => {
      if (shut) return;
      open = new Stream(live, s, hands, d, (m) => port.postMessage(m));
      for (const m of early) open.hear(m);
    }, (e: Error) => {
      if (!shut) port.postMessage({ t: "error", text: e.message });
    });
  });
  h.ipc.handle("sim:body", V, async (p): Promise<Body> => s.body(await device(p)));
  // Trả máy cho model sau khi người dùng đã cầm.
  h.ipc.handle("sim:back", V, async (p) => hands.back((await device(p)).udid));
  h.ipc.handle("sim:button", V, async (p) => {
    const b = obj(p).button;
    if (typeof b !== "string" || !(BUTTONS as string[]).includes(b)) throw new Error("Không có nút này.");
    const d = await device(p);
    hands.touch(d.udid);
    await s.button(d, b as Button);
  });
  h.ipc.handle("sim:look", V, async (p) => {
    const { appearance: a, contrast: c, text: size } = obj(p);
    await s.setLook((await device(p)).udid, { ...(a === "dark" || a === "light" ? { appearance: a } : {}),
      ...(c === "enabled" || c === "disabled" ? { contrast: c } : {}),
      ...(typeof size === "string" && /^[a-z-]{4,60}$/.test(size) ? { text: size } : {}) });
  });
  h.ipc.handle("sim:url", V, async (p) => s.openUrl(await device(p), text(obj(p).url, 4096) ?? ""));
  h.ipc.handle("sim:window", V, async (p) => openViewer(await x.need(), (await device(p)).udid));
  h.ipc.handle("sim:record", V, async (p) => {
    const d = await device(p);
    if (obj(p).on === true) return void await s.record(d.udid, core.draftDir(key(p)));
    return (await s.stopRec(d.udid))?.file ?? null;
  });

  const save = async (p: unknown) => {
    const m = PNG.exec(text(obj(p).png, 28_000_000) ?? "");
    if (!m) throw new Error("Ảnh không hợp lệ.");
    const at = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
    const f = path.join(core.draftDir(key(p)), `man-hinh-${at}.png`);
    const bytes = Buffer.from(m[1], "base64");
    await fs.promises.writeFile(f, bytes);
    return { f, bytes };
  };
  h.ipc.handle("sim:save", V, async (p) => (await save(p)).f);
  // Chỉ mở tệp do chính khung này tạo trong thư mục nháp của đoạn chat.
  h.ipc.handle("sim:reveal", V, (p) => {
    const f = path.resolve(text(obj(p).file, 4096) ?? "");
    const ours = /^(?:man-hinh|may-gia-lap)-\d+\.(?:png|mp4)$/.test(path.basename(f));
    if (path.dirname(f) !== core.draftDir(key(p)) || !ours)
      throw new Error("Tệp này không còn.");
    shell.showItemInFolder(f);
  });
  h.ipc.handle("sim:send", V, async (p) => {
    const chat = key(p);
    const d = await device(p);
    const { f, bytes } = await save(p);
    const note = text(obj(p).text, 4000)?.trim() ?? "";
    const en = h.lang() === "en";
    const code = isCodeKey(chat);
    const about = en ? `${d.name} screen (iOS ${d.os}), marked where needed`
      : `Màn hình ${d.name} (iOS ${d.os}), đã vẽ chỗ cần xem`;
    // Phiên Levitate chạy ngay trên máy này nên đọc ảnh theo đường dẫn; đoạn chat thường thì đính kèm ảnh vào tin.
    const plain = en ? "Look at this screen and fix what I marked." : "Xem màn hình này và sửa chỗ tôi đã vẽ.";
    const body = [note || plain, "",
      code ? `${about}: ${f}` : `${about}.`].join("\n");
    h.compose({ text: body, send: true, folder: null, chat,
      files: code ? [] : [{ name: path.basename(f), mime: "image/png", size: bytes.length,
        bytes: new Uint8Array(bytes).buffer }] });
  });
}
