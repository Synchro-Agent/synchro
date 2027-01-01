// Các trạng thái của công cụ Speech, dựng bằng thao tác thật trong phòng thử (speechlab.mjs). Bài kiểm bố cục đi qua
// hết;
// chạy với SHOTS thì mỗi trạng thái có ảnh để đặt cạnh bản thiết kế.
import { dubItem, item } from "./speechlab.mjs";
import { sleep } from "./wait.mjs";

const VOICE = "Chuyện con hẻm.m4a", FILM = "chuyen-con-hem.mp4", MEET = "Họp tuần 52.m4a";
const SAID = "Chào cả nhà, mình bắt đầu buổi họp tuần nhé. Tuần này nhóm mình cần xong bản dựng video cho Đà Nẵng.";
/** Bấm nút chính, chờ bản mới hiện. */
const go = async (l, ms = 700) => { await l.main(); await sleep(ms); };
const never = () => new Promise(() => {});
const dubs = (l) => {
  l.state.items = [dubItem("d-en", "en"), dubItem("d-ja", "ja", { seed: 5, ago: 200_000,
    meta: { status: "dubbing", expectedSec: 900, peaks: null }, top: { url: null, mime: null } }), ...l.state.items];
};
/** tên: [công cụ, mục con, việc làm sau khi mở, việc làm trước khi mở] */
export const STATES = {
  "cong-cu": ["home"],
  "da-tao": ["made", "", (l) => l.t.until(`document.querySelectorAll(".sx-it").length > 3`, 5000)],
  doc: ["tts"],
  "tuy-chinh": ["tts", "single", (l) => l.rack()],
  "cach-dung": ["tts", "single", (l) => l.hit(".sx-head>.sx-tb")],
  "chep-vao": ["stt", "file"],
  "chep-san-sang": ["stt", "file", (l) => l.file(MEET, 18)],
  "chep-dang": ["stt", "file", async (l) => { l.over["POST stt"] = never; await l.file(MEET, 18); await go(l); }],
  "chep-xong": ["stt", "file", async (l) => { await l.file(MEET, 18); await go(l); }],
  "truc-tiep": ["stt", "live"],
  "truc-tiep-micro": ["stt", "live", async (l) => {
    await l.t.ev(`navigator.mediaDevices.getUserMedia = () =>
      Promise.reject(new DOMException("x", "NotAllowedError"))`);
    await go(l);
  }],
  "can-loi": ["stt", "align"],
  "can-loi-xong": ["stt", "align", async (l) => { await l.file(VOICE); await l.type(".sx-paper", SAID); await go(l); }],
  "doi-giong-vao": ["changer"],
  "doi-giong": ["changer", "", async (l) => { await l.file(VOICE, 15, "audio/wav", 2); await go(l, 900); }],
  "loc-tap-am": ["isolate", "", async (l) => { await l.file(VOICE, 15, "audio/wav", 3); await go(l, 900); }],
  "long-tieng-vao": ["dub"],
  "long-tieng": ["dub", "", (l) => l.file(FILM, 20, "video/mp4", 3), dubs],
  "tach-nhac": ["music", "stems", async (l) => { await l.file("bai-hat.mp3", 20, "audio/mpeg", 4); await go(l, 1500);
    }],
  "khop-moi": ["more", "lipsync"],
  "khop-moi-chay": ["more", "lipsync", null, (l) => {
    l.state.items = [item("mr", "more", "Khớp môi", 20, { ago: 60_000, meta: { tool: "lipsync", status: "running",
      part: .35 }, top: { url: null, mime: null } }), ...l.state.items];
  }],
  "nhan-biet": ["more", "detect", async (l) => { await l.pick(".sx-file input", "ban-thu.mp3", "audio/mpeg");
    await go(l); }],
  "nhac-trong": ["music", "gen"],
  nhac: ["music", "gen", async (l) => { await l.type(".sx-paper", "Lo-fi ấm, piano, mưa ngoài cửa sổ"); await go(l);
    await go(l); }],
  "tieng-dong": ["sfx"],
  "nhac-video": ["music", "video"],
  "tro-chuyen": ["agent"],
  giong: ["voices", "mine"],
  "thu-vien": ["voices", "lib"],
  "chon-giong": ["tts", "single", (l) => l.hit(".sx-pick.v>button:last-child")],
  "loc-them": ["voices", "lib", (l) => l.hit(".sx-seek .sx-tb")],
  "ma-can-goi": ["voices", "mine", async (l) => { await l.type(".sx-find input", "ongbaAAAAAAAAAAAAAAA");
    await sleep(900); }],
  "ma-khong-co": ["voices", "mine", async (l) => { await l.type(".sx-find input", "zzzzAAAAAAAAAAAAAAAA");
    await sleep(900); }],
  "tao-giong": ["create"],
  "thiet-ke": ["create", "design"],
  "nhan-ban": ["create", "clone"],
  "giong-nhat": ["create", "pvc"],
  "phoi-giong": ["create", "remix"],
  "tu-dien": ["dict"],
  "thay-doi": ["changes"],
};
/** Dựng một trạng thái từ trang mới. lang: "vi" hoặc "en". */
export async function show(lab, name, lang = "vi") {
  const [tool, sub = "", after, before] = STATES[name];
  lab.reset(); before?.(lab);
  await lab.open(tool, sub, { lang });
  await after?.(lab);
  await sleep(250);
}
