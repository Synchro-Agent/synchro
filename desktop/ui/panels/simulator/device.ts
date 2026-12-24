// Thẻ "Thiết bị" của khung Xcode: cả chiếc iPhone hay iPad đang sống ngay trong app. Chạm, vuốt, chụm, gõ thẳng vào máy
// (touch.ts), hình chạy liên tục (screen.ts), chiếc máy tự vẽ (stage.ts). Ở đây: đang ở tình trạng nào thì nói gì, hàng
// nút dưới máy, chụp rồi vẽ lên ảnh để gửi vào đoạn chat, và iPhone, iPad thật.
import type { Body } from "../../../src/xcode/body";
import type { Hand } from "../../../src/xcode/hands";
import type { Job, JobState } from "../../../src/xcode/service";
import type { SimView } from "../../../src/xcode/simpanel";
import type { Mode } from "../../../src/xcode/stream";
import { h, icon, invoke, mount, said, t } from "../../approval/local";
import { btn, option, tool, twin } from "./kit";
import { type Mark, spot, strokes } from "./marks";
import { PLAIN } from "./phone";
import { Screen } from "./screen";
import { Stage } from "./stage";
import { hands } from "./touch";

const SIZES: [string, string][] = [["small", "Nhỏ"], ["large", "Chuẩn"], ["extra-extra-large", "Lớn"],
  ["accessibility-large", "Rất lớn"], ["accessibility-extra-extra-extra-large", "Lớn nhất"]];
// Mỗi bước bật máy (service.ts, onBoot) ứng với phần thanh tiến độ sẽ chạy tới.
const BOOT = [0.16, 0.34, 0.5, 0.6, 0.92, 1];
const JOB: Partial<Record<JobState, string>> = { building: "Đang dựng app…", booting: "Đang bật máy…",
  installing: "Đang cài app…" };
// Mất hình lâu hơn chừng này mới báo, để một nhịp trễ không làm màn hình nháy.
const LOST_MS = 900;
const GIVE_UP_MS = 12_000;

/** Điều phải làm trước khi xem được máy: thiếu Xcode, chưa có dự án… Nói ngay trên mặt máy. */
export type Gate = { icon?: string; title: string; text?: string; acts?: HTMLElement[]; error?: boolean;
  /** Chỉ là chưa có dự án hay còn đang đọc: máy nào đang bật vẫn hiện và dùng được. */
  soft?: boolean };
export type DevicePane = {
  el: HTMLElement;
  /** Thẻ đang hiện hay không: chỉ lấy hình khi đang hiện. */
  show(on: boolean): void;
  gate(g: Gate | null): void;
  follow(chat: string): void;
  changed(udid: string): void;
  boot(udid: string, at: number): void;
  job(j: Job | null): void;
  pick(udid: string): Promise<void>;
  /** Máy giả lập đang xem. */
  udid(): string | null;
};
export type DeviceDeps = { useAsDest(udid: string): void; toBuild(): void; runtime(): void };

export function devicePane(d: DeviceDeps): DevicePane {
  const line = h("div", { class: "dv-line" });
  const bar = h("div", { class: "dv-bar" });
  const url = h("input", { class: "dv-in grow", type: "text", maxlength: "4000", autocomplete: "off",
    spellcheck: "false", placeholder: "https://… · app://…", "aria-label": t("Liên kết cần mở") });
  const note = h("textarea", { class: "dv-in grow", rows: "2", maxlength: "4000",
    placeholder: t("Cần sửa gì ở đây?"), "aria-label": t("Cần sửa gì ở đây?") });

  let chat = "";
  let v: SimView | null = null;
  let on = false;
  let gate: Gate | null = null;
  let hint: Gate | null = { title: t("Đang tìm máy…") };
  let error = "";
  let busy: "" | "boot" | "off" | "work" = "";
  let file = "";
  let menu = false;
  let job: Job | null = null;
  let mode: Mode = "starting";
  let why = "";
  // Đang bật tới bước nào; -1: không bật. Model bật máy thì cũng thấy ở đây.
  let bootAt = -1;
  let hand: Hand | null = null;
  let tip = "";
  let lost: "" | "wait" | "long" = "";
  // Đang vẽ lên ảnh: hình đứng yên, chuột vẽ nét thay cho chạm.
  let marks: Mark[] | null = null;
  let seq = 0;
  let wait = 0;

  const sim = () => v?.list.find((q) => q.udid === v!.udid) ?? null;
  const phone = () => v?.phones.find((q) => q.udid === v!.udid) ?? null;
  const call = <T>(ch: string, p: Record<string, unknown> = {}) => invoke<T>(ch, { chat, udid: v?.udid, ...p });

  const screen = new Screen({
    frame(first) {
      if (!first) return;
      looks = 0;
      lookLater();
      lost = "";
      bootAt = -1;
      clearTimeout(wait);
      draw();
      // Máy được bật từ nơi khác: danh sách đang giữ còn ghi là tắt.
      if (!sim()?.booted && !busy) refresh();
    },
    mode(m, reason) {
      const was = mode;
      [mode, why] = [m, reason];
      if (m === "off") {
        screen.blank();
        stage.set(stage.body, 0);
        if (sim()?.booted && !busy) refresh();
      }
      if (m === "starting" && was !== "starting") losing();
      if (m === "live" || m === "shots") {
        clearTimeout(wait);
        lost = "";
      }
      draw();
    },
    other(m) {
      if (m.t === "turn") return stage.set(stage.body, m.turn);
      if (m.t === "touch") return stage.model(m.phase, m.p);
      if (m.t === "hand") {
        hand = m;
        // Model vừa mở app hay đổi giao diện: hỏi lại nếu lúc máy mới bật chưa hỏi được.
        if (!v?.look) lookLater();
      }
      if (m.t === "error") error = t(m.text);
      drawLine();
    },
  });
  const losing = () => {
    clearTimeout(wait);
    wait = window.setTimeout(() => {
      lost = "wait";
      draw();
      wait = window.setTimeout(() => {
        lost = "long";
        draw();
      }, GIVE_UP_MS);
    }, LOST_MS);
  };
  const stage = new Stage(screen.canvas, () => resize(), (k, down) => {
    error = "";
    screen.send({ t: "button", page: k.page, usage: k.usage, down });
  });
  const el = h("div", { class: "dv" }, stage.back, stage.el, h("div", { class: "dv-foot" }, line, bar));
  const box = () => {
    const r = stage.el.getBoundingClientRect();
    const s = stage.at.screen;
    return { x: r.x + s.x, y: r.y + s.y, w: s.w, h: s.h };
  };
  const live = () => screen.has && !marks && (mode === "live" || mode === "shots");
  const finger = hands({ glass: stage.glass, keys: stage.keys, live, send: (m) => screen.send(m),
    screen: () => {
      const side = stage.turn % 180 !== 0;
      const { w, h: hh } = stage.body;
      return { box: box(), turn: stage.turn, w: side ? hh : w, h: side ? w : hh };
    },
    dots: (ps, ghost) => stage.touch(ps, ghost ? "ghost" : "me"),
    draft: (s) => stage.draft(s) });
  // Lần đầu bàn phím vào máy: nói một câu cách thoát ra, rồi thôi.
  let told = false;
  stage.keys.addEventListener("focus", () => {
    stage.el.classList.add("typing");
    if (told || !live()) return;
    told = true;
    tip = t("Bàn phím đang gõ vào máy. Bấm Esc để thôi.");
    drawLine();
    setTimeout(() => { tip = ""; drawLine(); }, 5000);
  });
  stage.keys.addEventListener("blur", () => stage.el.classList.remove("typing"));

  // Chỉ xin hình khi có người nhìn, đúng bằng số điểm ảnh đang hiện.
  let sizing = 0;
  const resize = () => {
    clearTimeout(sizing);
    const now = () => {
      const see = on && !document.hidden && !gate && !!sim();
      screen.size(see ? Math.max(64, Math.round(stage.body.h * stage.at.k * devicePixelRatio)) : 0);
    };
    if (marks) return;
    if (!on || document.hidden || !screen.has) now();
    else sizing = window.setTimeout(now, 120);
  };
  document.addEventListener("visibilitychange", () => {
    finger.lift();
    resize();
  });

  const act = async (f: () => Promise<unknown>, doing: typeof busy = "") => {
    error = "";
    busy = doing;
    if (doing) draw();
    try {
      await f();
    } catch (e) {
      error = said(e);
    }
    busy = "";
    draw();
  };
  async function load() {
    const my = ++seq;
    try {
      const got = chat ? await invoke<SimView>("sim:view", { chat }) : null;
      if (my !== seq) return;
      take(got);
      error = "";
    } catch (e) {
      if (my !== seq) return;
      v = null;
      error = said(e);
    }
    draw();
  }
  const refresh = () => {
    if (!chat || gate) return;
    const my = ++seq;
    invoke<SimView>("sim:view", { chat }).then((got) => {
      if (my !== seq) return;
      take(got);
      draw();
    }, (e: unknown) => console.warn("[xcode] máy giả lập:", e));
  };
  // Máy vừa bật chưa trả lời câu hỏi về giao diện: hỏi lại, thưa dần, tới khi có.
  let looks = 0;
  let looking = 0;
  const lookLater = () => {
    clearTimeout(looking);
    if (!on || !sim()?.booted || v?.look || looks > 7) return;
    looking = window.setTimeout(refresh, Math.min(8000, 700 * 2 ** looks++));
  };
  const bodies = new Map<string, Body>();
  function take(got: SimView | null) {
    const other = got?.udid !== v?.udid;
    v = got;
    const s = sim();
    if (other) {
      clearTimeout(wait);
      [marks, file, hand, lost, mode, why, bootAt] = [null, "", null, "", "starting", "", -1];
      looks = 0;
      finger.lift();
      stage.set((s && bodies.get(s.type)) || PLAIN, 0);
    }
    if (s && !s.booted && busy !== "boot" && mine()?.state !== "booting") bootAt = -1;
    screen.open(s && !gate ? { chat, udid: s.udid } : null);
    // Máy vừa bật lại: đường ảnh chụp đã nghỉ từ lúc máy tắt, gọi nó dậy.
    if (s?.booted && mode === "off") screen.send({ t: "retry" });
    if (s && !bodies.has(s.type)) {
      call<Body>("sim:body").then((b) => {
        bodies.set(s.type, b);
        if (sim()?.type === s.type) stage.set(b, stage.turn);
      }, (e: unknown) => console.warn("[xcode] hình dáng máy:", e));
    }
    lookLater();
    resize();
  }
  const pick = (udid: string) => act(async () => {
    ++seq;
    take(await invoke<SimView>("sim:pick", { chat, udid }));
  });
  const power = () => {
    const up = !sim()?.booted;
    menu = false;
    bootAt = up ? 0 : -1;
    return act(async () => {
      ++seq;
      take(await call<SimView>("sim:power", { on: up }));
      if (!up) screen.blank();
    }, up ? "boot" : "off");
  };
  const press = (b: string) => () => void act(() => call("sim:button", { button: b }));
  // Nút Màn hình chính đi thẳng vào máy như nút cứng, không chờ một lượt hỏi đáp.
  const home = () => {
    error = "";
    const b = { t: "button", page: 0x0c, usage: 0x40 } as const;
    screen.send({ ...b, down: true });
    setTimeout(() => screen.send({ ...b, down: false }), 90);
    drawLine();
  };
  const handBack = () => {
    if (hand) hand = { ...hand, held: false, waiting: false };
    screen.send({ t: "back" });
    drawLine();
  };
  const openUrl = () => void act(async () => {
    await call("sim:url", { url: url.value.trim() });
    menu = false;
  });
  url.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) openUrl(); });

  // ---- Quay, chụp, vẽ
  const record = () => act(async () => {
    const stop = !!v?.rec;
    saved(await call<string | null>("sim:record", { on: !stop }) ?? "");
    take(await invoke<SimView>("sim:view", { chat }));
  });
  /** Vừa lưu hay gửi xong một tệp: nói một lúc rồi thôi. */
  let savedAt = 0;
  const saved = (f: string) => {
    file = f;
    clearTimeout(savedAt);
    if (f) savedAt = window.setTimeout(() => { file = ""; drawLine(); }, 12_000);
  };
  const snap = async () => {
    if (!screen.has) return;
    [file, error, menu] = ["", "", false];
    await screen.sharp(stage.body.h * stage.body.scale);
    marks = [];
    draw();
    paintMarks();
    note.focus();
  };
  const leave = () => {
    marks = null;
    note.value = "";
    screen.hold(false);
    draw();
    resize();
  };
  /** Ảnh màn hình đúng hướng đang cầm, kèm nét vẽ. */
  const png = () => {
    const c = screen.canvas;
    const side = stage.turn % 180 !== 0;
    const out = document.createElement("canvas");
    [out.width, out.height] = side ? [c.height, c.width] : [c.width, c.height];
    const g = out.getContext("2d")!;
    g.translate(out.width / 2, out.height / 2);
    g.rotate((stage.turn * Math.PI) / 180);
    g.drawImage(c, -c.width / 2, -c.height / 2);
    g.setTransform(1, 0, 0, 1, 0, 0);
    strokes(g, marks ?? []);
    return out.toDataURL("image/png");
  };
  const keep = () => act(async () => {
    saved(await call<string>("sim:save", { png: png() }));
    leave();
  }, "work");
  const share = () => act(async () => {
    await call("sim:send", { png: png(), text: note.value });
    leave();
    saved("sent");
  }, "work");
  function paintMarks() {
    const { w, h: hh } = stage.at.screen;
    const dpr = devicePixelRatio;
    [stage.pen.width, stage.pen.height] = [Math.round(w * dpr), Math.round(hh * dpr)];
    strokes(stage.pen.getContext("2d")!, marks ?? []);
  }
  let drawing = false;
  stage.pen.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || !marks) return;
    e.preventDefault();
    stage.pen.setPointerCapture(e.pointerId);
    marks.push([spot(stage.pen, e)]);
    drawing = true;
    paintMarks();
  });
  stage.pen.addEventListener("pointermove", (e) => {
    if (!drawing || !marks) return;
    marks.at(-1)!.push(spot(stage.pen, e));
    paintMarks();
  });
  for (const k of ["pointerup", "pointercancel"] as const) {
    stage.pen.addEventListener(k, () => {
      if (!drawing) return;
      drawing = false;
      drawBar();
    });
  }

  // ---- Lời trên mặt kính
  const face = (g: Gate): Node[] => [
    ...(g.icon ? [icon(g.icon, 22)] : []),
    h("b", { role: g.error ? "alert" : undefined }, g.title), ...(g.text ? [h("p", {}, g.text)] : []),
    ...(g.acts?.length ? [h("div", { class: "dv-acts" }, ...g.acts)] : [])];
  const again = () => btn(t("Thử lại"), "", () => void load());
  /** Chưa có dự án (hay còn đang đọc): nói điều đó, trừ khi có một máy đang bật để dùng. */
  const hinting = () => !!hint && !screen.has && !sim()?.booted && !busy && bootAt < 0 && !mine();
  const mine = () => (job && job.dest.udid === v?.udid ? job : null);
  function speak() {
    const p = phone();
    const s = sim();
    const name = s?.name ?? "";
    // Dựng app để chạy trên máy này: máy được bật song song, không mời người dùng bật nữa.
    const j = mine();
    const coming = j?.state === "booting" || (j?.state === "building" && j.action === "run");
    const booting = busy === "boot" || coming || (bootAt >= 0 && bootAt < 5);
    const part = BOOT[Math.max(0, bootAt)];
    let say: Node[] | null = null;
    let over = false;
    if (gate) say = face(gate);
    else if (hinting()) say = face(hint!);
    else if (!v) say = face(error ? { icon: "Alert", title: error, acts: [again()], error: true }
      : { title: t("Đang tìm máy…") });
    else if (p) {
      say = face({ icon: "Phone", title: p.name, text: [[p.model, p.os && `iOS ${p.os}`].filter(Boolean).join(" · "),
        p.ready ? t("Sẵn sàng. App chạy ngay trên máy, màn hình xem trên máy đó.") : t(p.todo)].join("\n"),
      acts: [p.ready ? btn(t("Chạy trên máy này"), "dark", () => d.useAsDest(p.udid), { icon: "Play" })
        : btn(t("Kiểm tra lại"), "", () => void load())] });
    } else if (!s) {
      say = face({ icon: "Phone", title: t("Chưa có máy giả lập"),
        text: t("Tải iOS về một lần là có iPhone và iPad để thử app ngay ở đây."),
        acts: [btn(t("Tải iOS"), "dark", () => d.runtime(), { icon: "Download" }), again()] });
    } else if (busy === "off") say = face({ title: t("Đang tắt…") });
    else if (screen.has && !lost) say = null;
    else if (booting) {
      const making = j?.state === "building" && !busy;
      say = [h("b", {}, making ? t("Đang dựng app") : t("Đang bật {name}", { name })),
        ...(making ? [h("p", {}, t("Máy sẽ tự bật"))] : []), h("div", { class: "dv-prog", role: "progressbar",
        "aria-label": t("Đang bật máy…"), "aria-valuemin": "0", "aria-valuemax": "100" }, h("i", {}))];
    } else if (lost) {
      over = screen.has;
      say = face({ title: t("Mất kết nối với máy"), text: t("Đang nối lại…"),
        acts: lost === "long" ? [btn(t("Nối lại"), "dark", () => retry())] : [] });
    } else if (!s.booted) {
      say = face({ title: t("Máy đang tắt"), text: name,
        acts: [btn(t("Bật máy"), "dark", () => void power(), { icon: "Power" })] });
    } else say = face({ title: t("Đang lấy hình…") });
    stage.lit(screen.has && !gate && !!s, mode === "shots");
    // Thanh tiến độ đang chạy dở thì giữ nguyên phần tử, chỉ đổi đích.
    const now = stage.el.querySelector<HTMLElement>(".dv-prog");
    const next = say?.at(-1) as HTMLElement | undefined;
    if (now && next?.classList?.contains("dv-prog")) {
      const [a, b] = [now.parentElement!, say!.slice(0, -1).map((e) => (e as HTMLElement).outerHTML).join("")];
      const was = [...a.children].slice(0, -1).map((e) => e.outerHTML).join("");
      if (was !== b) {
        while (a.firstChild !== now) a.firstChild!.remove();
        now.before(...say!.slice(0, -1));
      }
    } else stage.say(say, over);
    const prog = stage.el.querySelector<HTMLElement>(".dv-prog");
    prog?.setAttribute("aria-valuenow", String(Math.round(part * 100)));
    if (prog) requestAnimationFrame(() => (prog.firstChild as HTMLElement).style.setProperty("--at", String(part)));
    screen.canvas.setAttribute("aria-label", t("Màn hình {name}", { name }));
    stage.keys.setAttribute("aria-label", t("Gõ vào {name}", { name }));
    stage.keys.disabled = !screen.has || !!marks;
    stage.pen.hidden = !marks;
  }
  const retry = () => {
    lost = "wait";
    screen.send({ t: "retry" });
    screen.open(null);
    if (sim()) screen.open({ chat, udid: sim()!.udid });
    draw();
  };

  // ---- Một dòng dưới máy: chỉ một điều, điều quan trọng nhất. Từ đang gõ và giờ quay có chỗ riêng.
  const clock = () => {
    const s = Math.max(0, Math.round((Date.now() - (v?.rec ?? 0)) / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  };
  type Said = { key: string; text: string; dot?: "on"; bad?: boolean; rest?: () => Node[] };
  function saying(): Said | null {
    const j = mine();
    const doing = hand?.step?.state === "doing" ? hand.step : null;
    if (gate || !v || hinting()) return null;
    if (error) {
      return { key: "error", text: error, bad: true,
        rest: () => [tool("X", t("Đóng"), () => { error = ""; drawLine(); })] };
    }
    // Trả máy chỉ có nghĩa khi Synchro đang chờ hay đang làm dở.
    if (hand?.held && (hand.waiting || hand.busy)) {
      return { key: "held", text: hand.waiting ? t("Synchro đang chờ bạn trả máy") : t("Bạn đang cầm máy"),
        rest: () => [btn(t("Trả lại cho Synchro"), "", handBack)] };
    }
    if (file === "sent") return { key: "sent", text: t("Đã gửi vào đoạn chat") };
    if (file) {
      return { key: file, text: file.split("/").at(-1)!,
        rest: () => [btn(t("Mở trong Finder"), "", () => void act(() => call("sim:reveal", { file })))] };
    }
    if (doing || hand?.busy) {
      return { key: "model", dot: "on", text: doing ? t("Synchro: {text}", { text: t(doing.text) })
        : t("Synchro đang dùng máy") };
    }
    if (busy === "boot" && screen.has) return { key: "job", dot: "on", text: t(JOB.booting!) };
    if (j && JOB[j.state] && screen.has) return { key: "job", dot: "on", text: t(JOB[j.state]!) };
    if (j?.crashed) {
      return { key: "crashed", text: t("App vừa dừng đột ngột"),
        rest: () => [btn(t("Xem lý do"), "", () => d.toBuild())] };
    }
    if (j?.state === "failed") {
      return { key: "failed", text: t("Dựng app chưa được"), rest: () => [btn(t("Xem lỗi"), "", () => d.toBuild())] };
    }
    if (v.driver === "building") return { key: "driver", text: t("Chuẩn bị chạm lần đầu, khoảng một phút…") };
    if (v.driver === "starting") return { key: "driver", text: t("Đang chuẩn bị chạm…") };
    if (tip) return { key: "tip", text: tip };
    if (mode !== "shots" || !screen.has) return null;
    return { key: "shots", text: t("Đang xem bằng ảnh chụp, chậm hơn"),
      rest: () => [btn(t("Thử lại"), "", () => retry(), { name: `${t("Thử lại")}: ${t(why)}` })] };
  }
  let spoken = "";
  function drawLine() {
    const s = saying();
    line.title = mode === "shots" && !error ? t(why) : error;
    // Vẫn là chuyện ấy, chỉ khác chữ: đổi chữ tại chỗ, để dòng lời không nháy và nút không bị thay dưới tay.
    const at = line.querySelector(".dv-say");
    if (s && s.key === spoken && at) {
      if (at.textContent !== s.text) at.textContent = s.text;
      return;
    }
    spoken = s?.key ?? "";
    line.className = `dv-line ${s?.bad ? "bad" : ""}`;
    line.setAttribute("role", s?.bad ? "alert" : "status");
    if (!s) return mount(line);
    mount(line, s.dot ? h("i", { class: "xc-dot on" }) : null, h("span", { class: "dv-say" }, s.text),
      ...(s.rest?.() ?? []));
  }

  // ---- Hàng nút
  function picker() {
    const s = h("select", { class: "dv-pick", "aria-label": t("Máy"),
      disabled: !!busy || !!v?.rec, onchange: () => void pick(s.value) });
    const group = (label: string, kids: Node[]) => { if (kids.length) s.append(h("optgroup", { label }, ...kids)); };
    const item = (q: SimView["list"][number]) => option(q.udid, `${q.name} · iOS ${q.os}${twin(v!.list, q)}`);
    const off = v!.list.filter((q) => !q.booted);
    group(t("Đang bật"), v!.list.filter((q) => q.booted).map(item));
    group("iPhone", off.filter((q) => q.name.startsWith("iPhone")).map(item));
    group("iPad", off.filter((q) => q.name.startsWith("iPad")).map(item));
    group(t("Khác"), off.filter((q) => !/^iP(?:hone|ad)/.test(q.name))
      .map((q) => option(q.udid, `${q.name} · ${q.os}${twin(v!.list, q)}`)));
    group(t("Máy thật"), v!.phones.map((p) => option(p.udid, `${p.name} · ${p.model}`)));
    s.value = v!.udid ?? "";
    // Tên hiện trên nút ngắn hơn trong danh sách: chỉ tên máy.
    const now = sim();
    const name = now ? now.name + twin(v!.list, now) : phone()?.name ?? t("Chọn máy");
    s.title = name;
    return h("label", { class: "dv-picker" }, icon(/^iPad/.test(name) ? "Tablet" : "Phone", 16),
      h("span", { class: "ell" }, name), icon("Chevron", 11), s);
  }
  /** iPhone chỉ đi giữa dọc và ngang; iPad xoay hết vòng. */
  const rotate = () => {
    const back = !sim()?.name.startsWith("iPad") && stage.turn !== 0;
    press(back && stage.turn === 270 ? "rotate_right" : "rotate_left")();
  };
  function tools() {
    const off = !!busy || !screen.has;
    const dark = v?.look?.appearance === "dark";
    return [
      tool("Home", t("Màn hình chính"), home, { off }),
      tool("Rotate", t("Xoay máy"), rotate, { off }),
      tool(dark ? "Sun" : "Moon", dark ? t("Giao diện sáng") : t("Giao diện tối"),
        () => void act(async () => {
          await call("sim:look", { appearance: dark ? "light" : "dark" });
          if (v?.look) v.look.appearance = dark ? "light" : "dark";
        }), { off: off || !v?.look }),
      tool("Camera", t("Chụp và vẽ"), () => void snap(), { off }),
      tool(v?.rec ? "Stop" : "Record", v?.rec ? t("Dừng quay") : t("Quay màn hình"), () => void record(),
        { off, on: !!v?.rec }),
      ...(v?.rec ? [h("span", { class: "dv-clock", role: "timer" }, clock())] : []),
      tool("Dots", t("Thêm"), () => { menu = !menu; drawBar(); }, { off: !!busy, on: menu })];
  }
  function sheet() {
    const look = v?.look;
    const off = !screen.has;
    const s = h("select", { class: "xc-sel", "aria-label": t("Cỡ chữ"), disabled: !look,
      onchange: () => void act(() => call("sim:look", { text: s.value })) });
    if (look && !SIZES.some(([k]) => k === look.text)) s.append(option(look.text, look.text));
    s.append(...SIZES.map(([k, l]) => option(k, t(l))));
    s.value = look?.text ?? "large";
    const c = h("input", { type: "checkbox", checked: look?.contrast === "enabled", disabled: !look,
      onchange: () => void act(() => call("sim:look", { contrast: c.checked ? "enabled" : "disabled" })) });
    const row = (i: string, label: string, f: () => void, dis = off) => h("button", { class: "dv-row", type: "button",
      disabled: dis, onclick: () => { menu = false; f(); } }, icon(i, 16), h("span", { class: "grow ell" }, label));
    return h("div", { class: "dv-menu", role: "group", "aria-label": t("Thêm") },
      h("div", { class: "dv-url" }, url, btn(t("Mở"), "", openUrl)),
      h("label", { class: "dv-row" }, icon("TextIn", 16), h("span", { class: "grow" }, t("Cỡ chữ")), s),
      h("label", { class: "dv-row" }, icon("Eye", 16), h("span", { class: "grow" }, t("Tương phản cao")), c),
      h("hr", {}),
      row("Restore", t("Xoay trái"), press("rotate_left")), row("Retry", t("Xoay phải"), press("rotate_right")),
      v?.lock ? row("Lock", t("Khóa máy"), press("lock")) : null,
      h("hr", {}),
      row("AppWindow", t("Mở cửa sổ của Xcode"), () => void act(() => call("sim:window")), false),
      row("Power", t("Tắt máy"), () => void power(), false));
  }
  function drawBar() {
    const s = sim();
    // Chỗ của hàng nút luôn được chừa sẵn: máy không nhảy khi nút hiện ra.
    const none = !!gate || !v || hinting() || (!v.list.length && !v.phones.length);
    el.classList.toggle("marking", !!marks);
    if (none) return mount(bar);
    if (marks) {
      return mount(bar, h("div", { class: "dv-note" }, note, h("div", { class: "dv-acts" },
        btn(t("Hủy"), "", leave), btn(t("Hoàn tác"), "", () => { marks!.pop(); paintMarks(); drawBar(); },
          { off: !marks.length }), h("span", { class: "grow" }),
        btn(t("Lưu ảnh"), "", () => void keep(), { off: !!busy }),
        btn(t("Gửi"), "dark", () => void share(), { off: !!busy }))));
    }
    const up = s && (s.booted || screen.has) && busy !== "boot" && busy !== "off";
    mount(bar, h("div", { class: "dv-pill" }, picker(), ...(up ? [h("i", { class: "dv-sep" }), ...tools()] : [])),
      up && menu ? sheet() : null);
  }
  function draw() {
    const at = document.activeElement as HTMLElement | null;
    const inside = !!at && el.contains(at);
    const name = at?.getAttribute("aria-label");
    speak();
    drawLine();
    drawBar();
    // Vẽ lại thay các nút (và gỡ rồi gắn lại ô nhập): trả tiêu điểm về đúng chỗ.
    if (!inside || document.activeElement === at) return;
    if (at.isConnected) at.focus({ preventScroll: true });
    else if (name) el.querySelector<HTMLElement>(`[aria-label="${CSS.escape(name)}"]`)?.focus({ preventScroll: true });
  }
  // Bảng "Thêm": bấm ra ngoài hay Esc là đóng.
  const shut = () => { menu = false; drawBar(); };
  document.addEventListener("pointerdown", (e) => {
    if (menu && !(e.target as Element).closest(".dv-menu,.dv-pill")) shut();
  });
  bar.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !menu) return;
    shut();
    bar.querySelector<HTMLElement>(`[aria-label="${CSS.escape(t("Thêm"))}"]`)?.focus();
  });
  setInterval(() => {
    const c = v?.rec ? bar.querySelector(".dv-clock") : null;
    if (c) c.textContent = clock();
  }, 1000);

  draw();
  return {
    el,
    udid: () => sim()?.udid ?? null,
    show(x) {
      on = x;
      if (x && !v && !gate) void load();
      if (!x) finger.lift();
      resize();
    },
    gate(g) {
      const was = !!gate;
      gate = g?.soft ? null : g;
      hint = g?.soft ? g : null;
      if (gate) {
        ++seq;
        take(null);
      } else if (was && on) void load();
      draw();
    },
    follow(c) {
      ++seq;
      chat = c;
      take(null);
      [error, menu, job, hint] = ["", false, null, { title: t("Đang tìm máy…") }];
      draw();
      if (on && !gate) void load();
    },
    changed(udid) {
      if (!on || !chat || busy || gate) return;
      if (!udid || udid === v?.udid || !v?.list.some((q) => q.udid === udid && q.booted)) refresh();
    },
    boot(udid, at) {
      if (udid !== v?.udid) return;
      bootAt = Math.max(bootAt, at);
      speak();
    },
    job(j) {
      if (j === job) return;
      if (j?.state === "running" && job?.state !== "running") {
        looks = 0;
        lookLater();
      }
      job = j;
      draw();
    },
    pick,
  };
}
