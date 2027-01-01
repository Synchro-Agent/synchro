"use client";
// Mọi thao tác của trang Autopilot: chạy, dừng, bật tắt, xóa, đã đọc, gỡ, và mở gì sau khi quyết xong. Mỗi hàm tự báo
// lỗi và tự tải lại danh sách; danh sách đổi ngay trên màn hình, không đợi máy chủ.
import { useRef, useState } from "react";
import { each, type BulkAct } from "../bulk";
import { tf, tr, trc } from "../i18n";
import * as I from "../icons";
import { useApp } from "../store";
import { api, changed, stopRun, type useAutopilot } from "./api";
import { zoneWhen } from "./clock";
import { isOn, noticeText, trs } from "./state";
import type { Act, Item, Need, OpenChat, Sel, Task } from "./types";

type Opts = {
  ap: ReturnType<typeof useAutopilot>; say: (m: string) => void; onOpenChat: OpenChat;
  needs: Need[]; opened: Sel;
  /** Mở danh sách đoạn chat ở thẻ Autopilot. */
  onResults: () => void;
  /** Báo cho danh sách: các dòng sắp đổi chỗ vì người dùng, cho trượt. */
  moved: () => void;
  setGone: (f: (s: ReadonlySet<string>) => ReadonlySet<string>) => void;
  /** swap: thay thứ đang mở, Lùi không quay lại nó. */
  go: (s: Sel, key?: boolean, swap?: boolean) => void;
};
const placeOf = (s: Sel) => `${s?.k ?? ""} ${s && "id" in s ? s.id : ""}`;
const isLive = (x: Item) => x.status === "running" || x.status === "waiting";
const KEPT = "Lịch sử chạy của việc cũng bị xóa. Đoạn chat kết quả vẫn giữ.";

export function useActs(o: Opts) {
  const { ap, say, needs } = o, app = useApp(), fail = (e: unknown) => say(tr((e as Error).message));
  // Việc đang gửi lệnh chạy: khóa nút tới khi máy chủ trả lời, bấm đúp không gửi hai lệnh.
  const [sending, setSending] = useState<ReadonlySet<string>>(new Set()), sent = useRef(new Set<string>());
  const mark = (id: string, on: boolean) => {
    if (on) sent.current.add(id); else sent.current.delete(id);
    setSending(new Set(sent.current));
  };
  const stuck = () => needs.filter((n) => n.kind === "error").map((n) => n.id);

  // Máy chủ trả lời chậm thì người dùng có thể đã sang chỗ khác: việc họ bấm vẫn chạy, nhưng không kéo họ về.
  const was = placeOf(o.opened), place = useRef(was);
  place.current = was;
  const stayed = () => place.current === was;

  /** quiet: trang tự đánh dấu khi mở ra xem; chưa ghi được thì không làm phiền vì một chấm chưa đọc. */
  const read = async (runs: string[], quiet = false) => {
    const undo = ap.patch((x) => (!isLive(x) && runs.includes(x.run) ? { ...x, read: true } : x));
    let ok = true;
    try { await api("POST", "/api/autopilot", { read: runs }); }
    catch (e) {
      ok = false; undo();
      if (quiet) console.warn("[autopilot] chưa đánh dấu được", e); else fail(e);
    }
    changed();
    await ap.load();
    return ok;
  };
  const remove = async (runs: string[]) => {
    o.moved();
    if (o.opened && "id" in o.opened && runs.includes(o.opened.id)) o.go(null);
    const undo = ap.patch((x) => (runs.includes(x.run) ? null : x));
    try { await api("POST", "/api/autopilot", { remove: runs }); say(tr("Đã xóa khỏi lịch sử chạy")); }
    catch (e) { undo(); fail(e); }
    changed();
    await ap.load();
  };
  const run = async (t: Task) => {
    if (sent.current.has(t.id)) return;
    mark(t.id, true);
    try {
      const r = await api<{ run: string; already?: boolean }>("POST", `/api/tasks/${t.id}/run`);
      if (r.already) say(tr("Việc này đang chạy rồi"));
      o.moved(); changed();
      await ap.load();
      if (stayed()) o.go({ k: "run", id: r.run }); else say(tr("Đang chạy, xong sẽ có thông báo"));
    } catch (e) { fail(e); } finally { mark(t.id, false); }
  };
  const stop = async (id: string) => {
    // cancelled: false là lượt vừa tự xong trước khi bấm tới: tải lại là thấy kết quả.
    try { if ((await stopRun(id)).cancelled) say(tr("Đã dừng")); } catch (e) { fail(e); }
    o.moved();
    await ap.load();
  };
  const turn = (t: Task, enabled: boolean) => api<{ task: Task }>("PATCH", `/api/tasks/${t.id}`, { enabled });
  const flip = async (t: Task) => {
    const on = !isOn(t);
    o.moved();
    const undo = ap.tasks.edit((d) => ({ tasks: d.tasks.map((x) => (x.id === t.id
      ? { ...x, enabled: on, ...(on ? {} : { next_run_at: null, wait_since: null }) } : x)) }));
    try {
      const { task } = await turn(t, on);
      say(!on ? trc("Đã tạm dừng", "autopilot") : task.next_run_at
        ? tf("Đã bật, lần tới {t}", { t: zoneWhen(task.schedule.tz, task.next_run_at) }) : trc("Đã bật", "autopilot"));
    } catch (e) { undo(); fail(e); }
    changed();
    await ap.load();
  };
  const del = (t: Task) => app.confirm(tr("Xóa việc này?"),
    trs(...(t.last?.status === "running" ? ["Lượt đang chạy của việc này dừng lại."] : []), KEPT), tr("Xóa"), () => {
      void (async () => {
        try { await api("DELETE", `/api/tasks/${t.id}`); o.moved(); o.go(null); say(tr("Đã xóa việc này")); }
        catch (e) { fail(e); }
        changed();
        await ap.load();
      })();
    });
  const openChat = (x: Item, art?: string) => {
    if (!x.read && !stuck().includes(x.run)) void read([x.run], true);
    o.onOpenChat(noticeText(x, x.title), x.text, x.chat, art);
  };

  const act: Act = {
    say, reload: async () => { await ap.load(); }, run, stop, flip, del, remove, openChat,
    read: (runs) => read(runs), results: o.onResults,
    settled: (id, ran) => {
      const task = needs.find((n) => n.id === id)?.task;
      o.moved(); changed();
      o.setGone((s) => new Set(s).add(id));
      if (stayed()) {
        if (ran) o.go({ k: "run", id: ran }, false, true);
        else o.go(task ? { k: "job", id: task.id } : null, false, true);
      }
      // Danh sách mới về rồi mới bỏ dấu "đã quyết": mục lỗi còn phải xử lý thì hiện lại.
      void ap.load().finally(() => o.setGone((s) => new Set([...s].filter((x) => x !== id))));
    },
    made: (t, ran) => void (async () => {
      o.moved(); changed();
      const [, got] = await ap.load();
      let run = got?.tasks.find((x) => x.id === t.id)?.last?.run;
      if (ran && !run) {
        // Việc "ngay bây giờ" đợi nhịp hẹn giờ kế tiếp của máy chủ: bắt đầu luôn để có lượt mà mở ra xem.
        run = await api<{ run: string }>("POST", `/api/tasks/${t.id}/run`).then((r) => r.run, (e: Error) => {
          // Chưa chạy được ngay (Chrome chưa kết nối): việc vẫn còn trên lịch và tự ghi nó đang chờ gì.
          console.warn("[autopilot] việc vừa tạo chưa chạy ngay được", e.message);
          return undefined;
        });
        await ap.load();
      }
      o.go(ran && run ? { k: "run", id: run } : { k: "job", id: t.id }, false, true);
    })(),
  };

  // Chọn nhiều
  const patch = (l: Task[], enabled: boolean) => each(l, (t) => turn(t, enabled), ap.load);
  const jobActs: BulkAct<Task>[] = [
    { id: "run", label: tr("Chạy ngay"), icon: <I.Play size={16} />, run: async (l) => {
      await each(l, (t) => api("POST", `/api/tasks/${t.id}/run`), ap.load);
      changed(); say(tr("Đang chạy, xong sẽ có thông báo"));
    } },
    { id: "on", label: trc("Bật lại", "autopilot"), icon: <I.Power size={16} />, when: (l) => l.some((t) => !isOn(t)),
      run: (l) => patch(l.filter((t) => !isOn(t)), true) },
    { id: "off", label: tr("Tạm dừng"), icon: <I.Pause size={16} />, when: (l) => l.some(isOn),
      run: (l) => patch(l.filter(isOn), false) },
    { id: "del", label: tr("Xóa"), icon: <I.Trash size={16} />,
      confirm: (l) => ({ title: l.length === 1 ? tr("Xóa việc này?") : tf("Xóa {n} việc?", { n: l.length }),
        ok: tr("Xóa"), text: tr(KEPT) }), run: async (l) => {
        await each(l, (t) => api("DELETE", `/api/tasks/${t.id}`), ap.load);
        changed(); say(l.length === 1 ? tr("Đã xóa việc này") : tf("Đã xóa {n} việc", { n: l.length }));
      } },
  ];
  return { act, sending, read, jobActs };
}
