"use client";
// Nghe chữ bằng giọng của trình duyệt: khi chưa nối ElevenLabs hoặc đã hết credit. Chỉ nghe, không có tệp tải về.
import { useEffect, useRef, useState } from "react";
import { readBrowser, stopBrowserRead } from "../browserspeak";
import { tr, trc } from "../i18n";
import { PhIcon } from "../phicon";
import { useApp, usePref, VOICE_RATE } from "../store";
import { toSpeech, VI } from "../voiceflow";
import { usePlan } from "./client";
import { Paper, type EditorHandle } from "./script";
import { In, Stage } from "./shell";
import { stripTags } from "../../shared/speech/data";

/** Đọc chữ này, hoặc dừng nếu đang đọc. */
export function useBrowserRead() {
  const app = useApp(), [on, setOn] = useState(false), [rate] = usePref("vspeed", "Normal");
  useEffect(() => () => stopBrowserRead(), []);
  const read = (text: string) => {
    if (on) { stopBrowserRead(); setOn(false); return; }
    const parts = toSpeech(stripTags(text));
    if (!parts.length) return;
    setOn(true);
    readBrowser(parts, { lang: VI.test(text) ? "vi-VN" : "en-US", rate: VOICE_RATE[rate] ?? 1,
      onEnd: () => setOn(false), onFail: (m) => { setOn(false); app.say(m); }, onNote: app.say });
  };
  return { on, read };
}

/** Chưa nối ElevenLabs: nói cách bắt đầu, và vẫn nghe được chữ bằng giọng trình duyệt. */
export function NotConnected({ admin }: { admin: boolean }) {
  const app = useApp(), plan = usePlan(), voice = useBrowserRead();
  const [open, setOpen] = useState(false), [text, setText] = useState("");
  const paper = useRef<EditorHandle>(null);
  useEffect(() => { if (open) paper.current?.focus(); }, [open]);
  const hear = () => { if (open && text.trim()) voice.read(text); else { setOpen(true); paper.current?.focus(); } };
  return (
    <Stage scroll><In className="sx-start">
      <h1>{admin ? "Nối ElevenLabs để bắt đầu" : "Speech chưa sẵn sàng"}</h1>
      <p className="sx-lead">{plan?.note ?? tr(admin
        ? "Dán khóa một lần trong Cài đặt, mục Model và khóa chung. Mọi công cụ ở đây chạy được ngay sau đó."
        : "Người quản trị chưa nối ElevenLabs. Trong lúc chờ, trình duyệt vẫn đọc chữ cho bạn nghe, miễn phí.")}
      </p>
      {open && <Paper ref={paper} value={text} onChange={setText} label="Chữ cần đọc"
        placeholder="Gõ hoặc dán chữ vào đây" />}
      <div className={`sx-btns ${open ? "sx-gap" : ""}`}>
        {admin && <button type="button" className="sx-btn big ink" onClick={() => app.openSettings?.("Shared models and keys")}>
          <span>Mở Cài đặt</span></button>}
        <button type="button" className={`sx-btn big ${admin ? "" : "ink"}`} onClick={hear}>
          <PhIcon ph={voice.on ? "stop" : "play"} />
          <span>{voice.on ? trc("Dừng", "Speech") : tr("Đọc bằng giọng trình duyệt")}</span></button>
      </div>
    </In></Stage>
  );
}
