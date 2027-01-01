"use client";
// Thả một tệp âm thanh, video vào Speech khi công cụ đang mở không nhận nó: hỏi làm gì với tệp, mỗi lối ghi giá cho
// đúng độ dài này. Chọn xong thì công cụ đó mở ra với tệp nằm sẵn.
import { tr, trc } from "../i18n";
import type { ToolKey } from "../../shared/types/speechfollow";
import { STT_CREDIT_PER_MIN, VOICE_CREDIT_PER_MIN, type SpeechTool } from "../../shared/speech/data";
import { PhIcon } from "../phicon";
import { fmtDur, on, usePlan } from "./client";
import { perMin } from "./choose";
import { priceOf } from "./controls";
import { creditsFor, toolInfo, useCatalog } from "./follow";
import { fmtNum } from "./client";
import { toClone, useFileSec } from "./made";
import { In, Screen } from "./shell";
import { sizeText, sourceFile } from "./source";
import type { Feat } from "../../shared/types/speech";

const WAYS: { k: ToolKey | "clone"; feat: Feat; tool: SpeechTool; sub?: string; icon: string; name: string;
  /** Giá mỗi phút khi danh mục không có model hay giá cho công cụ này. */
  rate?: number }[] = [
  { k: "stt", feat: "stt", tool: "stt", sub: "file", icon: "text-align-left", name: "Chép thành chữ",
    rate: STT_CREDIT_PER_MIN },
  { k: "changer", feat: "changer", tool: "changer", icon: "arrows-left-right", name: "Đổi sang giọng khác",
    rate: VOICE_CREDIT_PER_MIN },
  { k: "isolate", feat: "isolate", tool: "isolate", icon: "funnel-simple", name: "Lọc tạp âm",
    rate: VOICE_CREDIT_PER_MIN },
  { k: "dub", feat: "dub", tool: "dub", icon: "translate", name: "Lồng tiếng nước khác" },
  { k: "stems", feat: "music", tool: "music", sub: "stems", icon: "vinyl-record", name: "Tách giọng hát và nhạc" },
  { k: "clone", feat: "ivc", tool: "create", sub: "clone", icon: "user-plus", name: "Nhân bản giọng trong tệp" },
];
export function Dropped({ file, go }: { file: File; go: (t: SpeechTool, sub?: string) => void }) {
  const plan = usePlan(), cat = useCatalog(), sec = useFileSec(file);
  const price = ({ k, rate }: (typeof WAYS)[number]) => {
    if (k === "clone") return trc("Miễn phí", "Speech");
    const t = toolInfo(cat, k), cost = t.models.find((m) => m.id === t.def)?.cost ?? t.models[0]?.cost
      ?? (rate ? perMin(rate) : null);
    const n = creditsFor(cost, { sec });
    return n ? `${fmtNum(n)} ${trc("credit", "Speech")}` : cost ? priceOf(cost) : "";
  };
  return (
    <Screen title={tr("Làm gì với tệp này?")} page={<In>
      <p className="sx-lead num" data-notr>
        {[file.name, sec ? fmtDur(sec) : "", sizeText(file.size)].filter(Boolean).join(" · ")}</p>
      {WAYS.filter((w) => !plan?.connected || on(plan, w.feat)).map((w) => (
        <button key={w.k} type="button" className="sx-bl" onClick={() => {
          if (w.k === "clone") toClone(file); else sourceFile.set(file);
          go(w.tool, w.sub);
        }}><PhIcon ph={w.icon} size={20} /><b>{trc(w.name, "Speech")}</b><small />
          <em className="num">{price(w)}</em></button>))}
    </In>} />
  );
}
