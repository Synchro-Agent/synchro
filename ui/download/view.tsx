"use client";
// Trang tải ứng dụng (/download): Synchro cho macOS, Windows, iPhone và Android.
// Bản macOS lấy từ bản phát hành thật trên máy chủ (server/releases.ts); chưa có bản nào thì không có nút tải.
import "../styles/download.css";
import Link from "next/link";
import { useEffect, useState } from "react";
import * as I from "../icons";
import { Lockup, Mark } from "../brand";
import { tf as tfNow, tr as trNow, useLangVer } from "../i18n";
import { CODE_SPACE_NAME } from "../../shared/spacename";
import type { DesktopDmg, DesktopRelease } from "../../shared/desktop/release";

// Trang dựng ở máy chủ luôn là tiếng Việt. Từ điển tiếng Anh về trước lúc React gắn vào trang thì lần vẽ đầu ra tiếng
// Anh, lệch với bản đó (lỗi hydrate): lần vẽ đầu giữ tiếng Việt, từ điển báo về (useLangVer) mới dịch.
function useWords() {
  const l = useLangVer() ? undefined : "vi";
  return { tr: (s: string) => trNow(s, l), tf: (s: string, v: Parameters<typeof tfNow>[1]) => tfNow(s, v, l) };
}

type Phone = "ios" | "android";
const NAME: Record<Phone, string> = { ios: "iPhone", android: "Android" };

// Logo nền tảng: Apple, Google Play từ simple-icons (CC0).
const Apple = ({ size = 18 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" /></svg>;
const GooglePlay = ({ size = 18 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M22.018 13.298l-3.919 2.218-3.515-3.493 3.543-3.521 3.891 2.202a1.49 1.49 0 0 1 0 2.594zM1.337.924a1.486 1.486 0 0 0-.112.568v21.017c0 .217.045.419.124.6l11.155-11.087L1.337.924zm12.207 10.065l3.258-3.238L3.45.195a1.466 1.466 0 0 0-.946-.179l11.04 10.973zm0 2.067l-11 10.933c.298.036.612-.016.906-.183l13.324-7.54-3.23-3.21z" /></svg>;

// Cửa sổ Synchro thu nhỏ (chỉ để minh họa).
function DesktopArt() {
  return (
    <div className="dl-stage" aria-hidden>
      <div className="dl-win">
        <div className="dl-win-bar"><i /><i /><i /></div>
        <div className="dl-win-body">
          <div className="dl-win-side">
            <div className="dl-win-brand"><Lockup height={11} /></div>
            <span className="on"><I.Plus size={11} />Mới</span>
            <span><I.Folder size={11} />Dự án</span>
            <span><I.Code size={11} />{CODE_SPACE_NAME}</span>
            <em>Gần đây</em>
            <span className="r">Lịch trình Đà Lạt 3 ngày</span>
            <span className="r">Tóm tắt báo cáo quý III</span>
            <span className="r">Ý tưởng tên thương hiệu</span>
            <div className="dl-win-user"><b>TN</b>Thử Nghiệm</div>
          </div>
          <div className="dl-win-main">
            <div className="dl-win-hi">Tối rồi, mọi thứ thế nào?</div>
            <div className="dl-win-box">
              <span>Hôm nay tôi có thể giúp gì cho bạn?</span>
              <div><I.Plus size={11} /><small>Claude Opus 5.5</small><b><I.Arrow size={10} /></b></div>
            </div>
          </div>
        </div>
      </div>
      <div className="dl-dock"><i /><i /><span><Mark size={16} /></span><i /><i /></div>
    </div>
  );
}

// Điện thoại thu nhỏ đang trò chuyện (chỉ để minh họa).
function PhoneArt() {
  return (
    <div className="dl-stage dl-stage-phone" aria-hidden>
      <div className="dl-phone">
        <div className="dl-phone-status"><b>9:41</b><span><i /><i /><i /></span></div>
        <div className="dl-phone-head"><I.Back size={14} /><span>Claude Opus 5.5 <I.Chevron size={10} /></span><I.Plus size={14} /></div>
        <div className="dl-phone-chat">
          <div className="u">Gợi ý cho tôi lịch trình 3 ngày ở Đà Lạt</div>
          <div className="a">
            <p><b>Ngày 1:</b> Hồ Xuân Hương, chợ Đà Lạt và đồi chè Cầu Đất lúc hoàng hôn.</p>
            <p><b>Ngày 2:</b> Thung lũng Tình Yêu, cà phê bên hồ Tuyền Lâm.</p>
            <i /><i /><i className="s" />
          </div>
        </div>
        <div className="dl-phone-box"><span>Trả lời Synchro…</span><b><I.Arrow size={10} /></b></div>
      </div>
    </div>
  );
}

/** Máy Mac chip Intel. Chỉ trình duyệt nhân Chromium cho biết; Safari và Firefox không, khi đó coi là chip Apple. */
async function intelMac(): Promise<boolean> {
  type Hints = { getHighEntropyValues?: (k: string[]) => Promise<{ architecture?: string }> };
  const d = (navigator as Navigator & { userAgentData?: Hints }).userAgentData;
  if (!d?.getHighEntropyValues || !/macintosh/i.test(navigator.userAgent)) return false;
  return (await d.getHighEntropyValues(["architecture"])).architecture === "x86";
}

const CHIP: Record<DesktopDmg["arch"], string> = { arm64: "Apple", x64: "Intel" };
const STEPS = ["Mở tệp vừa tải.", "Kéo Synchro vào thư mục Applications.", "Mở Synchro và đăng nhập."];
const SOON_D = [
  "Ứng dụng cho máy tính đang được hoàn thiện; hiện bạn dùng Synchro ngay trên trình duyệt.",
  "Khi ra mắt, Synchro mở bằng một phím tắt và làm việc được trên tệp, Terminal và ứng dụng của máy.",
];
const MAC_D = [
  "Mở Synchro bằng một phím tắt từ bất kỳ đâu.",
  "Cho Synchro làm việc thẳng trên thư mục, Terminal, Xcode và ứng dụng của máy.",
];

/** Nút tải bản macOS: bản hợp với máy đang xem đứng trước, bản cho loại chip kia là nút phụ. */
function MacDownload({ mac }: { mac: DesktopRelease }) {
  const { tr, tf } = useWords();
  const [arch, setArch] = useState<DesktopDmg["arch"]>("arm64");
  useEffect(() => {
    intelMac().then((x) => { if (x) setArch("x64"); },
      (e: unknown) => console.warn("[download] không biết loại chip của máy:", e));
  }, []);
  const main = mac.dmg.find((d) => d.arch === arch) ?? mac.dmg[0];
  const other = mac.dmg.find((d) => d !== main);
  const size = (d: DesktopDmg) => `${Math.round(d.size / 1e6)} MB`;
  return (
    <>
      <p className="dl-lead">{MAC_D.map((x) => tr(x)).join(" ")}</p>
      <div className="dl-btns">
        <a className="dl-main" href={main.url} download><Apple size={19} />{tr("Tải cho macOS")}</a>
        {other && (
          <a className="dl-alt" href={other.url} download>{tf("Máy chip {chip}", { chip: CHIP[other.arch] })}</a>
        )}
      </div>
      <p className="dl-req">
        {tf("Bản {v} cho máy chip {chip}, {size}. Cần macOS {min} trở lên.",
          { v: mac.version, chip: CHIP[main.arch], size: size(main), min: mac.minMacos })}
      </p>
      <ol className="dl-steps">{STEPS.map((x) => <li key={x}>{tr(x)}</li>)}</ol>
    </>
  );
}

export function DownloadView({ mac }: { mac: DesktopRelease | null }) {
  const { tr } = useWords();
  const [android, setAndroid] = useState(false);
  const [toast, setToast] = useState("");
  useEffect(() => { setAndroid(/android/i.test(navigator.userAgent)); }, []);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(""), 3200); return () => clearTimeout(t); }, [toast]);
  const soon = (o: Phone) => setToast(`Ứng dụng cho ${NAME[o]} đang được phát triển, sẽ sớm ra mắt.`);
  const stores: [Phone, string, (p: { size?: number }) => React.ReactElement][] = [
    ["ios", "App Store", Apple], ["android", "Google Play", GooglePlay],
  ];
  if (android) stores.reverse();

  return (
    <div className="dl">
      <div className="dl-bg" aria-hidden><i /><i /><i /></div>
      <header className="dl-top">
        <Link href="/" className="dl-brand" aria-label="Synchro"><Lockup height={24} className="lk-hover" /></Link>
        <nav className="dl-nav"><a href="#desktop">Máy tính</a><a href="#mobile">Điện thoại</a></nav>
        <Link href="/" className="btn dark dl-open">Mở Synchro</Link>
      </header>

      <section className="dl-hero" id="desktop">
        <div className="dl-copy">
          {!mac && <span className="dl-tag">Sắp ra mắt</span>}
          <h1>Synchro trên máy tính của bạn</h1>
          {mac ? <MacDownload mac={mac} /> : <>
            <p className="dl-lead">{SOON_D.map((x) => tr(x)).join(" ")}</p>
            <div className="dl-btns"><Link href="/" className="dl-main">{tr("Mở Synchro")}</Link></div>
            <p className="dl-req">macOS 12.3 trở lên (Apple Silicon và Intel) · Windows: sau bản macOS</p>
          </>}
        </div>
        <DesktopArt />
      </section>

      <section className="dl-mobile" id="mobile">
        <PhoneArt />
        <div className="dl-copy">
          <h2>Synchro trong túi bạn</h2>
          <p className="dl-lead">Cuộc trò chuyện đi theo bạn. Bắt đầu trên máy tính, hỏi tiếp trên điện thoại, mọi thứ đều được đồng bộ.</p>
          <div className="dl-stores">
            {stores.map(([o, store, L]) => (
              <button key={o} className="dl-store" onClick={() => soon(o)}><L size={22} /><span><small>Sắp có trên</small><b>{store}</b></span></button>
            ))}
          </div>
          <p className="dl-req">iOS 17 trở lên · Android 10 trở lên</p>
        </div>
      </section>

      <section className="dl-feats">
        <div><span><I.Keyboard size={18} /></span><b>Gọi nhanh ở mọi nơi</b><p>Nhấn <kbd>⌥</kbd> <kbd>Space</kbd> để hỏi Synchro mà không rời ứng dụng đang dùng.</p></div>
        <div>
          <span><I.Folder size={18} /></span><b>Thư mục, Terminal và ứng dụng trên máy</b>
          <p>Synchro sửa tệp, chạy lệnh trong Terminal thật và dùng Ghi chú, Lịch, Mail cùng mọi ứng dụng trên máy.</p>
        </div>
        <div><span><I.Mic size={18} /></span><b>Nói chuyện bằng giọng nói</b><p>Hỏi bằng giọng nói khi đang bận tay, nghe câu trả lời ngay trên máy tính hay điện thoại.</p></div>
      </section>

      <footer className="dl-foot">
        <span>© 2026 Synchro</span>
        <nav><Link href="/privacy">Quyền riêng tư</Link><Link href="/terms">Điều khoản sử dụng</Link><Link href="/">Về trang chủ</Link></nav>
      </footer>

      {toast && <div className="toast dl-toast" role="status"><I.InfoCircle size={15} /><span>{toast}</span></div>}
    </div>
  );
}
