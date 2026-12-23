// Thẻ "Thiết bị" của khung Xcode: màn hình máy giả lập ngay trong app (chạm, vuốt, gõ, xoay, sáng/tối, liên kết, quay
// phim), chụp rồi vẽ lên ảnh để gửi vào đoạn chat, và tình trạng iPhone, iPad thật. Hình lấy từng khung khi màn hình
// đổi, dừng hẳn khi khung bị che hay đang ở thẻ khác.
import type { SimFrame, SimView } from "../../../src/xcode/simpanel";
import { h, invoke, mount, t } from "../../approval/local";
import { btn, card, option, said, tool } from "./kit";

const SIZES: [string, string][] = [["small", "Nhỏ"], ["large", "Chuẩn"], ["extra-extra-large", "Lớn"],
  ["accessibility-large", "Rất lớn"], ["accessibility-extra-extra-extra-large", "Lớn nhất"]];
type Mark = [number, number][];

export type DevicePane = {
  el: HTMLElement;
  /** Thẻ đang hiện hay không: chỉ lấy hình khi đang hiện. */
  show(on: boolean): void;
  follow(chat: string): void;
  changed(udid: string): void;
  pick(udid: string): Promise<void>;
};

export function devicePane(useAsDest: (udid: string) => void): DevicePane {
  const bar = h("div", { class: "xc-bar" });
  const stage = h("div", { class: "dv-stage" });
  const foot = h("div", { class: "dv-foot" });
  const el = h("div", { class: "xc-page" }, bar, stage, foot);
  const cv = h("canvas", { class: "dv-screen", role: "img", tabindex: "0" });
  const g = cv.getContext("2d")!;
  const typed = h("input", { class: "dv-in grow", type: "text", maxlength: "2000", autocomplete: "off",
    spellcheck: "false", placeholder: t("Gõ vào máy…"), "aria-label": t("Gõ vào máy…") });
  const url = h("input", { class: "dv-in grow", type: "text", maxlength: "4000", autocomplete: "off",
    spellcheck: "false", placeholder: "https://… · app://…", "aria-label": t("Liên kết cần mở") });
  const note = h("textarea", { class: "dv-in grow", rows: "2", maxlength: "4000",
    placeholder: t("Cần sửa gì ở đây?"), "aria-label": t("Cần sửa gì ở đây?") });

  let chat = "";
  let v: SimView | null = null;
  let on = false;
  let error = "";
  let busy = "";
  let file = "";
  let panel: "" | "url" | "more" = "";
  let frame: SimFrame | null = null;
  let img: HTMLImageElement | null = null;
  // Đang vẽ lên ảnh: hình đứng yên, chuột vẽ nét thay cho chạm.
  let marks: Mark[] | null = null;
  let seq = 0;
  let turn = 0;
  let wake: (() => void) | null = null;

  const sim = () => v?.list.find((d) => d.udid === v!.udid) ?? null;
  const phone = () => v?.phones.find((d) => d.udid === v!.udid) ?? null;
  const call = <T>(ch: string, p: Record<string, unknown> = {}) => invoke<T>(ch, { chat, udid: v?.udid, ...p });
  const act = async (f: () => Promise<unknown>, doing = "") => {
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
    poke();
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
    void loop();
  }
  function take(got: SimView | null) {
    if (got?.udid !== v?.udid) {
      frame = null;
      img = null;
      marks = null;
      file = "";
    }
    v = got;
  }
  const pick = (udid: string) => act(async () => {
    ++seq;
    take(await invoke<SimView>("sim:pick", { chat, udid }));
    void loop();
  });
  const power = () => act(async () => {
    const up = !sim()?.booted;
    ++seq;
    take(await call<SimView>("sim:power", { on: up }));
    if (!up) { frame = null; img = null; marks = null; }
    void loop();
  }, sim()?.booted ? t("Đang tắt…") : t("Đang bật máy, có thể mất một phút…"));

  // ---- Khung hình
  const poke = () => wake?.();
  const live = () => on && !document.hidden && !marks && !!sim()?.booted;
  async function loop() {
    const my = ++turn;
    let rest = 0;
    while (my === turn && live()) {
      try {
        const got = await call<SimFrame | null>("sim:frame", { seen: frame?.id });
        if (my !== turn || !live()) return;
        if (got) await paint(got);
        // Màn hình đứng yên thì hỏi thưa dần: nửa giây một lần gần như không tốn pin.
        rest = got ? 40 : Math.min(500, rest * 1.5 + 40);
      } catch (e) {
        if (my !== turn) return;
        error = said(e);
        draw();
        rest = 3000;
      }
      await new Promise<void>((ok) => {
        const timer = setTimeout(ok, rest);
        wake = () => { clearTimeout(timer); rest = 0; ok(); };
      });
    }
  }
  async function paint(f: SimFrame) {
    const i = new Image();
    i.src = f.src;
    await i.decode();
    const first = !frame;
    frame = f;
    img = i;
    render();
    if (first) draw();
  }
  function render() {
    if (!img || !frame) return;
    const side = frame.turn % 180 !== 0;
    const [w, hh] = side ? [img.naturalHeight, img.naturalWidth] : [img.naturalWidth, img.naturalHeight];
    if (cv.width !== w || cv.height !== hh) [cv.width, cv.height] = [w, hh];
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.translate(w / 2, hh / 2);
    g.rotate((frame.turn * Math.PI) / 180);
    g.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.strokeStyle = "#e5372a";
    g.lineWidth = Math.max(4, w / 110);
    g.lineCap = g.lineJoin = "round";
    for (const m of marks ?? []) {
      g.beginPath();
      m.forEach(([x, y], k) => (k ? g.lineTo(x * w, y * hh) : g.moveTo(x * w, y * hh)));
      if (m.length === 1) g.lineTo(m[0][0] * w + 0.1, m[0][1] * hh);
      g.stroke();
    }
    cv.style.aspectRatio = `${w} / ${hh}`;
    cv.style.setProperty("--ratio", String(w / hh));
    cv.setAttribute("aria-label", t("Màn hình {name}", { name: sim()?.name ?? "" }));
  }

  // ---- Chuột trên màn hình: bấm là chạm, giữ là nhấn giữ, kéo là vuốt
  let down: { x: number; y: number; at: number } | null = null;
  const spot = (e: PointerEvent) => {
    const b = cv.getBoundingClientRect();
    const c = (n: number) => Math.min(1, Math.max(0, n));
    return [c((e.clientX - b.left) / b.width), c((e.clientY - b.top) / b.height)] as [number, number];
  };
  cv.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || !frame) return;
    cv.setPointerCapture(e.pointerId);
    const [x, y] = spot(e);
    down = { x, y, at: performance.now() };
    if (marks) marks.push([[x, y]]);
    render();
  });
  cv.addEventListener("pointermove", (e) => {
    if (!down || !marks) return;
    marks.at(-1)!.push(spot(e));
    render();
  });
  cv.addEventListener("pointercancel", () => { down = null; });
  cv.addEventListener("pointerup", (e) => {
    const a = down;
    down = null;
    if (!a || !frame) return;
    if (marks) return draw();
    const [x, y] = spot(e);
    const { w, h: hh } = frame.size;
    const ms = Math.round(performance.now() - a.at);
    const from = { x: a.x * w, y: a.y * hh };
    const to = { x: x * w, y: y * hh };
    void act(() => (Math.hypot(to.x - from.x, to.y - from.y) < 8
      ? call("sim:tap", { ...from, hold: ms >= 500 ? Math.min(ms, 5000) / 1000 : 0 })
      : call("sim:swipe", { from, to, ms: Math.max(80, ms) })));
  });
  const send = (submit: boolean) => {
    const text = typed.value;
    if (!text && !submit) return;
    void act(async () => {
      await call("sim:type", { text, submit });
      typed.value = "";
    });
  };
  typed.addEventListener("keydown", (e) => {
    // Bộ gõ tiếng Việt dùng Enter để chốt chữ: chưa chốt xong thì chưa gửi.
    if (e.key === "Enter" && !e.isComposing) send(true);
  });
  const openUrl = () => void act(async () => {
    await call("sim:url", { url: url.value.trim() });
    panel = "";
  });
  url.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) openUrl(); });

  // ---- Quay, chụp, vẽ
  const record = () => act(async () => {
    const stop = !!v?.rec;
    file = await call<string | null>("sim:record", { on: !stop }) ?? "";
    take(await invoke<SimView>("sim:view", { chat }));
  });
  const snap = () => {
    if (!frame) return;
    marks = [];
    file = "";
    error = "";
    render();
    draw();
    note.focus();
  };
  const leave = () => {
    marks = null;
    note.value = "";
    render();
    draw();
    void loop();
  };
  const png = () => cv.toDataURL("image/png");
  const keep = () => act(async () => {
    file = await call<string>("sim:save", { png: png() });
    leave();
  });
  const share = () => act(async () => {
    await call("sim:send", { png: png(), text: note.value });
    leave();
    file = "sent";
  });

  // ---- Vẽ khung
  function picker() {
    const s = h("select", { class: "xc-sel grow", "aria-label": t("Máy"), disabled: !!busy || !!v?.rec || !!marks,
      onchange: () => void pick(s.value) });
    const group = (label: string, kids: Node[]) => { if (kids.length) s.append(h("optgroup", { label }, ...kids)); };
    const item = (d: SimView["list"][number]) => option(d.udid, `${d.name} · iOS ${d.os}`);
    const off = v!.list.filter((d) => !d.booted);
    group(t("Đang bật"), v!.list.filter((d) => d.booted).map(item));
    group("iPhone", off.filter((d) => d.name.startsWith("iPhone")).map(item));
    group("iPad", off.filter((d) => d.name.startsWith("iPad")).map(item));
    group(t("Khác"), off.filter((d) => !/^iP(?:hone|ad)/.test(d.name))
      .map((d) => option(d.udid, `${d.name} · ${d.os}`)));
    group(t("Máy thật"), v!.phones.map((p) => option(p.udid, `${p.name} · ${p.model}`)));
    s.value = v!.udid ?? "";
    return s;
  }
  function tools() {
    const d = sim();
    const off = !!busy || !frame;
    const dark = v?.look?.appearance === "dark";
    const press = (b: string) => () => void act(() => call("sim:button", { button: b }));
    const flip = (p: "url" | "more") => () => {
      panel = panel === p ? "" : p;
      draw();
      if (panel === "url") url.focus();
    };
    return h("div", { class: "xc-line dv-tools" },
      tool("Home", t("Màn hình chính"), press("home"), { off }),
      tool("Restore", t("Xoay trái"), press("rotate_left"), { off }),
      tool("Retry", t("Xoay phải"), press("rotate_right"), { off }),
      tool(dark ? "Sun" : "Moon", dark ? t("Giao diện sáng") : t("Giao diện tối"),
        () => void act(() => call("sim:look", { appearance: dark ? "light" : "dark" })), { off: off || !v?.look }),
      tool("Connect", t("Mở liên kết"), flip("url"), { off, on: panel === "url" }),
      tool("Camera", t("Chụp và vẽ"), snap, { off }),
      tool("Film", v?.rec ? t("Dừng quay") : t("Quay màn hình"), () => void record(), { off, on: !!v?.rec }),
      tool("Sliders", t("Thêm"), flip("more"), { off: !!busy, on: panel === "more" }),
      h("span", { class: "xc-state ell", role: "status" }, ...status(!!d?.booted)));
  }
  function status(up: boolean): (Node | string)[] {
    if (busy) return [busy];
    if (v?.driver === "building") return [t("Chuẩn bị chạm lần đầu, khoảng một phút…")];
    if (v?.driver === "starting") return [t("Đang chuẩn bị chạm…")];
    if (v?.rec) return [h("i", { class: "xc-dot bad" }), clock()];
    return up && !frame ? [t("Đang lấy hình…")] : [];
  }
  const clock = () => {
    const s = Math.max(0, Math.round((Date.now() - (v?.rec ?? 0)) / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  };
  function more() {
    const look = v?.look;
    const s = h("select", { class: "xc-sel", "aria-label": t("Cỡ chữ"), disabled: !look,
      onchange: () => void act(() => call("sim:look", { text: s.value })) });
    if (look && !SIZES.some(([k]) => k === look.text)) s.append(option(look.text, look.text));
    s.append(...SIZES.map(([k, l]) => option(k, t(l))));
    s.value = look?.text ?? "large";
    const c = h("input", { type: "checkbox", checked: look?.contrast === "enabled", disabled: !look,
      onchange: () => void act(() => call("sim:look", { contrast: c.checked ? "enabled" : "disabled" })) });
    return h("div", { class: "xc-line dv-more" },
      h("label", {}, t("Cỡ chữ"), s), h("label", {}, c, t("Tương phản cao")),
      v?.lock ? btn(t("Khóa máy"), "", () => void act(() => call("sim:button", { button: "lock" }))) : null,
      btn(t("Mở cửa sổ"), "", () => void act(() => call("sim:window")),
        { name: t("Mở cửa sổ máy giả lập của Xcode") }));
  }
  function drawBar() {
    if (!v || (!v.list.length && !v.phones.length)) return mount(bar);
    const d = sim();
    mount(bar,
      h("div", { class: "xc-line" }, picker(),
        d ? tool("Power", d.booted ? t("Tắt máy") : t("Bật máy"), () => void power(),
          { off: !!busy || !!marks, on: d.booted }) : null),
      d?.booted && !marks ? tools() : null,
      d?.booted && !marks && panel === "url" ? h("div", { class: "xc-line" }, url, btn(t("Mở"), "", openUrl)) : null,
      d?.booted && !marks && panel === "more" ? more() : null,
      marks ? h("div", { class: "xc-line" }, h("span", { class: "grow muted" }, t("Vẽ lên chỗ cần sửa")),
        btn(t("Hoàn tác"), "", () => { marks!.pop(); render(); draw(); }, { off: !marks.length }),
        btn(t("Hủy"), "", leave)) : null);
  }
  function drawStage() {
    const err = error ? h("div", { class: "xc-err", role: "alert" }, h("span", { class: "grow" }, error),
      v ? null : btn(t("Thử lại"), "", () => void load())) : null;
    const p = phone();
    const d = sim();
    if (p) {
      return mount(stage, err, card("Cube", p.name, [p.model, p.os && `iOS ${p.os}`].filter(Boolean).join(" · ")),
        h("div", { class: "dv-phone" }, p.ready ? h("i", { class: "xc-dot ok" }) : null,
          h("span", {}, p.ready ? t("Sẵn sàng. App chạy ngay trên máy, màn hình xem trên máy đó.") : t(p.todo))),
        h("div", { class: "xc-do dv-mid" }, p.ready
          ? btn(t("Chạy trên máy này"), "dark", () => useAsDest(p.udid), { icon: "Play" })
          : btn(t("Kiểm tra lại"), "", () => void load())));
    }
    if (!v) return mount(stage, err, error ? null : h("div", { class: "xc-wait" }, t("Đang tìm máy…")));
    if (!d) {
      return mount(stage, err, card("Cube", t("Chưa có máy giả lập"),
        t("Mở Xcode → Settings → Components để tải iOS, rồi quay lại đây.")));
    }
    if (!d.booted) {
      return mount(stage, err, busy ? h("div", { class: "xc-wait", role: "status" }, busy)
        : card("Cube", t("Máy đang tắt"), t("Bật lên để xem và chạm app ngay ở đây, không cần mở cửa sổ nào khác."),
          btn(t("Bật máy"), "dark", () => void power(), { icon: "Power" })));
    }
    mount(stage, err, frame ? h("div", { class: "dv-fit" }, cv) : h("div", { class: "xc-wait" }, t("Đang lấy hình…")));
  }
  function drawFoot() {
    const ready = !!frame && !!sim()?.booted;
    const done = file === "sent" ? h("div", { class: "xc-line dv-done", role: "status" }, t("Đã gửi vào đoạn chat"))
      : file ? h("div", { class: "xc-line dv-done", role: "status" },
        h("span", { class: "grow ell" }, file.split("/").at(-1)!),
        btn(t("Mở trong Finder"), "", () => void act(() => call("sim:reveal", { file })))) : null;
    mount(foot, done, marks ? h("div", { class: "xc-line dv-note" }, note,
      h("div", { class: "dv-col" }, btn(t("Gửi"), "dark", () => void share(), { off: !!busy }),
        btn(t("Lưu ảnh"), "", () => void keep(), { off: !!busy })))
      : ready ? h("div", { class: "xc-line" }, typed,
        tool("Enter", t("Gõ rồi bấm Return"), () => send(true))) : null);
    foot.hidden = !foot.childElementCount;
  }
  function draw() {
    const at = document.activeElement as HTMLElement | null;
    const inside = !!at && el.contains(at);
    const name = at?.getAttribute("aria-label");
    drawBar();
    drawStage();
    drawFoot();
    // Vẽ lại thay các nút (và gỡ rồi gắn lại ô nhập): trả tiêu điểm về đúng chỗ đang gõ.
    if (!inside || document.activeElement === at) return;
    if (at.isConnected) at.focus({ preventScroll: true });
    else if (name) el.querySelector<HTMLElement>(`[aria-label="${CSS.escape(name)}"]`)?.focus({ preventScroll: true });
  }

  document.addEventListener("visibilitychange", () => { if (!document.hidden) void loop(); });
  setInterval(() => {
    const s = bar.querySelector(".xc-state");
    if (s && v?.rec && !busy) s.lastChild!.textContent = clock();
  }, 1000);
  draw();
  return {
    el,
    show(x) {
      on = x;
      if (x && !v) void load();
      else if (x) void loop();
    },
    follow(c) {
      ++seq;
      chat = c;
      take(null);
      error = "";
      draw();
      if (on) void load();
    },
    changed(udid) {
      poke();
      if (!on || !chat || busy) return;
      if (!udid || udid === v?.udid || !v?.list.some((d) => d.udid === udid && d.booted)) {
        const my = ++seq;
        invoke<SimView>("sim:view", { chat }).then((got) => {
          if (my !== seq) return;
          take(got);
          draw();
          void loop();
        }, (e: unknown) => console.warn("[xcode] máy giả lập:", e));
      }
    },
    pick,
  };
}
