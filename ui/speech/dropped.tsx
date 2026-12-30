"use client";
// Thả một tệp âm thanh, video vào Speech khi công cụ đang mở không nhận nó: hỏi làm gì với tệp, mỗi lối ghi giá cho
// đúng độ dài này. Chọn xong thì công cụ đó mở ra với tệp nằm sẵn.
import { trc } from "../i18n";
import type { ToolKey } from "../../shared/types/speechfollow";
import type { SpeechTool } from "../../shared/speech/data";
import { PhIcon } from "../phicon";
import { fmtDur, on, usePlan } from "./client";
import { priceOf } from "./controls";
import { creditsFor, toolInfo, useCatalog } from "./follow";
import { fmtNum } from "./client";
import { toClone, useFileSec } from "./made";
import { In, Screen } from "./shell";
import { sizeText, sourceFile } from "./source";
import type { Feat } from "../../shared/types/speech";

const WAYS: { k: ToolKey | "clone"; feat: Feat; tool: SpeechTool; sub?: string; icon: string; name: string;
  music?: boolean }[] = [
  { k: "stt", feat: "stt", tool: "stt", sub: "file", icon: "text-align-left", name: "Chép thành chữ" },
  { k: "changer", feat: "changer", tool: "changer", icon: "arrows-left-right", name: "Đổi sang giọng khác" },
  { k: "isolate", feat: "isolate", tool: "isolate", icon: "funnel-simple", name: "Lọc tạp âm" },
  { k: "dub", feat: "dub", tool: "dub", icon: "translate", name: "Lồng tiếng nước khác" },
  { k: "stems", feat: "music", tool: "music", sub: "stems", icon: "vinyl-record", name: "Tách giọng hát và nhạc" },
  { k: "clone", feat: "ivc", tool: "create", sub: "clone", icon: "user-plus", name: "Nhân bản giọng trong tệp" },
];
export function Dropped({ file, go }: { file: File; go: (t: SpeechTool, sub?: string) => void }) {
  const plan = usePlan(), cat = useCatalog(), sec = useFileSec(file);
  const price = (k: ToolKey | "clone") => {
    if (k === "clone") return trc("Miễn phí", "Speech");
    const t = toolInfo(cat, k), cost = t.models.find((m) => m.id === t.def)?.cost ?? t.models[0]?.cost;
    const n = creditsFor(cost, { sec });
    return n ? `${fmtNum(n)} ${trc("credit", "Speech")}` : cost ? priceOf(cost) : "";
  };
  return (
    <Screen page={<In>
      <h1>Làm gì với tệp này?</h1>
      <p className="sx-lead num" data-notr>
        {[file.name, sec ? fmtDur(sec) : "", sizeText(file.size)].filter(Boolean).join(" · ")}</p>
      {WAYS.filter((w) => !plan?.connected || on(plan, w.feat)).map((w) => (
        <button key={w.k} type="button" className="sx-bl" onClick={() => {
          if (w.k === "clone") toClone(file); else sourceFile.set(file);
          go(w.tool, w.sub);
        }}><PhIcon ph={w.icon} size={20} /><b>{trc(w.name, "Speech")}</b><small />
          <em className="num">{price(w.k)}</em></button>))}
    </In>} />
  );
}
