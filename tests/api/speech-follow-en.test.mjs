// Bản tiếng Anh của những câu Synchro tự viết khi theo ElevenLabs: câu ghép, thông báo nhiều dòng, lý do kỹ thuật.
import { checker } from "../lib/elevenapi.mjs";
import { loadTs } from "../lib/ts.mjs";

const { ok, done } = checker("speech-follow-en");
const { "shared/i18n-dict": D, "shared/i18n-core": C } = await loadTs(["shared/i18n-dict", "shared/i18n-core"]);
const en = (s) => C.trWith({ map: D.VI2EN, rules: D.RULES_EN }, s, "en");
const PAIRS = {
  "Model mới: Eleven v5 (Đọc văn bản)": "New model: Eleven v5 (Text to speech)",
  "Đã ngừng: Music v1 (Nhạc), thay bằng Music v2.5": "Ended: Music v1 (Music), replaced by Music v2.5",
  "Đọc văn bản: giới hạn đổi, số ký tự 5.000 → 10.000, giây ngắn nhất 0,5 → 1":
    "Text to speech: limits changed, characters 5,000 → 10,000, shortest seconds 0.5 → 1",
  "Đọc văn bản: mặc định chuyển từ Eleven v3 sang Eleven v5, giá 1,5 credit mỗi ký tự":
    "Text to speech: the default moved from Eleven v3 to Eleven v5, at 1.5 credits per character",
  "Nhạc: trường mới chưa dùng được, a_b (ô chữ không có giới hạn độ dài); c (hãng sắp bỏ)":
    "Music: new fields not usable yet, a_b (the text has no length limit); c (ElevenLabs is dropping it)",
  "Eleven v4: giá đo được 0,4 credit mỗi ký tự, trước là 0,5":
    "Eleven v4: measured price 0.4 credits per character, was 0.5",
  "Chưa đọc được nguồn \"Mô tả API\": trả lời 503.": "Source \"API description\" could not be read: it answered 503.",
  "ElevenLabs có thay đổi: 2 model mới, 1 giọng đã mất": "ElevenLabs changed: new models: 2, voices lost: 1",
  "Lần chạy này cần giữ trước 3.000 credit, hơn phần bạn còn hôm nay. Mai thử lại, hoặc nhờ quản trị viên.":
    "This run sets aside 3,000 credits, more than you have left today. Try tomorrow, or ask an admin.",
  "Cần gói cao hơn": "Needs a higher plan",
};
for (const [vi, want] of Object.entries(PAIRS)) ok(en(vi) === want, vi, en(vi));
const body = en("Sắp ngừng: Eleven v3 (Đọc văn bản), ngày 1/3/2027, thay bằng Eleven v4\nCông cụ mới: Voice Echo\n"
  + "Dòng lạ\nvà 3 thay đổi khác");
ok(body === "Ending: Eleven v3 (Text to speech), on 2027-03-01, replaced by Eleven v4\nNew tool: Voice Echo\nDòng lạ\n"
  + "and 3 more changes", "thông báo nhiều dòng: dịch từng dòng, dòng lạ giữ nguyên", body);
const body2 = en("Nhạc: tùy chọn mới Warmth\nGói ElevenLabs: free → creator. Hạn mức mỗi người mỗi ngày giữ nguyên.");
ok(body2 === "Music: new options Warmth\nElevenLabs plan: free → creator. Daily limits per person stay the same.",
  "dòng đầu là tên công cụ", body2);
done();
