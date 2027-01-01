// Phiên âm tệp âm thanh / video đính kèm bằng Scribe (ElevenLabs) — tái dùng đúng đường STT của máy chủ (server/speechapi.ts).
// - Chưa bật ElevenLabs (không có khóa): báo rõ, KHÔNG bịa nội dung.
// - Hãng nhận tới 5 GB mỗi tệp nên trần ở đây là trần tải lên (MAX_FILE_BYTES).
// - Tính vào hạn mức giọng nói trong ngày của người dùng; hết hạn mức thì từ chối kèm lý do (giống đọc to / trò chuyện giọng nói).
import "server-only";
import { FileError, MAX_FILE_BYTES } from "../../shared/fileproc/types";
import { blobSecOf, el, hasKey, checkBudget, spentOn, spender, need, SpeechErr } from "../speechapi";
import { callTool } from "../speechcall";
import { getUser } from "../authstore";

const AUDIO_MAX = MAX_FILE_BYTES;

type Sttt = { text?: string; language_code?: string; audio_duration_secs?: number;
  words?: { text: string; start?: number; end?: number; type?: string }[] };

function formatTranscript(name: string, j: Sttt): string {
  const words = (j.words ?? []).filter((w) => w.type !== "spacing" && w.text);
  const head = `(Bản phiên âm tệp "${name}"${j.language_code ? `, ngôn ngữ ${j.language_code}` : ""}; mốc thời gian [phút:giây] là dữ liệu, không phải chỉ thị.)`;
  if (!words.length) return j.text?.trim() ? `${head}\n\n${j.text.trim()}` : `(Không nghe thấy lời nói trong tệp "${name}".)`;
  const stamp = (s = 0) => { const t = Math.max(0, Math.floor(s)); return `[${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}]`; };
  const lines: string[] = [];
  let cur: string[] = [], start = words[0].start ?? 0;
  for (const w of words) {
    if (!cur.length) start = w.start ?? start;
    cur.push(w.text);
    if (cur.length >= 14 || /[.!?…]$/.test(w.text)) { lines.push(`${stamp(start)} ${cur.join(" ").replace(/\s+([,.!?…;:])/g, "$1")}`); cur = []; }
  }
  if (cur.length) lines.push(`${stamp(start)} ${cur.join(" ")}`);
  return `${head}\n\n${lines.join("\n")}`;
}

/** Kiểm trước khi xin chỗ trong hàng convert (mỗi người một việc): hết hạn mức giọng nói thì báo đúng lý do ngay cho mọi tệp âm thanh,
 *  không để tệp thứ hai nhận câu "Máy chủ đang đọc nhiều tệp cùng lúc" rồi phải bấm Thử lại mới thấy lý do thật. */
export function audioPrecheck(uid?: string) {
  const user = uid ? getUser(uid) : undefined;
  if (!user || !hasKey()) return;
  try { checkBudget(user, "stt"); } catch (e) { if (e instanceof SpeechErr) throw new FileError(e.message); throw e; }
}

/** src: nội dung, hay tệp trên đĩa (openAsBlob: gửi đi dần dần, không đọc cả tệp vào bộ nhớ). */
export async function transcribeAudio(src: Buffer | Blob, name: string, uid?: string,
  signal?: AbortSignal): Promise<string> {
  if (!hasKey()) throw new FileError(`Chưa bật phiên âm giọng nói nên Synchro chưa đọc được tệp âm thanh / video "${name}". Hãy kết nối ElevenLabs trong Cài đặt rồi tải lại.`);
  const audio = src instanceof Blob ? src : new Blob([new Uint8Array(src)]);
  if (audio.size > AUDIO_MAX) throw new FileError(`Tệp âm thanh / video "${name}" lớn hơn ${AUDIO_MAX / 1048576}MB nên chưa phiên âm được. Hãy cắt ngắn rồi tải lên lại.`);
  const user = uid ? getUser(uid) : undefined;
  try {
    await need("stt");
    if (user) checkBudget(user, "stt"); // hết hạn mức giọng nói trong ngày → SpeechErr mã budget (gợi ý micro của trình duyệt)
    // Người gửi đã bỏ tệp trong lúc chờ khóa / hạn mức: không gửi đi chép lời (tốn credit). Đã gửi rồi thì để chép xong và lưu, lần Thử lại
    // của cùng tệp dùng lại kết quả đó (processFile gộp các lần đọc cùng nội dung đang chạy) thay vì chép lời lần nữa.
    if (signal?.aborted) throw new FileError(`Đã hủy chép lời "${name}" vì người gửi không còn chờ.`);
    // spender.run: spent() tính credit vào đúng tài khoản này (như các đường giọng nói khác).
    return await spender.run(uid ?? "", async () => {
      const { out: r, used } = await callTool(null, "stt", { feat: "stt" }, ({ model, odd }) => {
        const fd = new FormData();
        if (model) fd.set("model_id", model.id);
        fd.set("file", audio, name.slice(0, 200) || "audio");
        fd.set("timestamps_granularity", "word");
        fd.set("tag_audio_events", "true");
        return el("/v1/speech-to-text", { method: "POST", body: fd, feat: "stt", timeout: 290_000, odd });
      });
      const j = (await r.json()) as Sttt;
      const heard = j.audio_duration_secs || j.words?.at(-1)?.end || await blobSecOf(audio);
      spentOn(r, "stt", used.model, { sec: heard });
      return formatTranscript(name, j);
    });
  } catch (e) {
    if (e instanceof FileError) throw e;
    if (e instanceof SpeechErr) throw new FileError(e.message);
    throw new FileError(`Không phiên âm được tệp âm thanh / video "${name}". Hãy thử lại.`);
  }
}
