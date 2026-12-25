import "server-only";
// Công cụ riêng của lượt làm sản phẩm (slide, trang web, báo cáo): tìm ảnh có giấy phép, và lấy chất liệu nhóm đang
// chuẩn bị song song. Gom ở một chỗ để đường CLI (cầu nối MCP) và đường khóa API có đúng một bộ như nhau.
import { findImages } from "../pictures";
import { TEAM_TOOL, TEAM_WAIT_MS, teamRules, type LiveTeam } from "../orchestra/material";

/** web: tài khoản được dùng web; art / code: lượt có artifact, có chạy code; feature: màn hình gọi tới. */
export type BuildTurn = { web: boolean; art: boolean; code: boolean; feature?: unknown; team?: LiveTeam | null };

export const FIND_IMAGES = "find_images";
/** Ảnh tìm ở máy chủ nên không cần hộp cát có mạng; Levitate viết mã, không dựng sản phẩm có ảnh tư liệu. */
export const picturesOn = (o?: BuildTurn | null) => !!o && o.web && (o.art || o.code) && o.feature !== "code";

const FIND_TOOL = {
  name: FIND_IMAGES,
  description: "Tìm ảnh thật có giấy phép mở (Wikipedia, Wikimedia Commons, Openverse), trả về trong tối đa 25 giây:"
    + " một tấm ghép đánh số để bạn xem và chọn, kèm địa chỉ nhúng, tác giả, giấy phép, trang nguồn của từng ảnh. Gộp"
    + " mọi thứ cần tìm vào một lần gọi (tối đa 8 truy vấn, 40 ảnh). Người, địa điểm, sự kiện, loài vật, món ăn có"
    + " thật: luôn ghi article (tên bài Wikipedia), kết quả đúng và nhiều hơn từ khóa.",
  input_schema: {
    type: "object",
    properties: {
      queries: {
        type: "array", minItems: 1, maxItems: 8,
        items: {
          type: "object",
          properties: {
            q: { type: "string", description: "Từ khóa ngắn, tiếng Anh cho nhiều kết quả nhất, vd. Marie Curie lab" },
            article: { type: "string", description: "Tên bài Wikipedia, kèm được mã ngôn ngữ, vd. \"en:Marie Curie\"" },
            category: { type: "string", description: "Tên thể loại trên Wikimedia Commons, khi biết chắc" },
            count: { type: "number", description: "Số ảnh cần (mặc định 6, tối đa 10)" },
          },
          required: ["q"],
        },
      },
      orientation: {
        type: "string", enum: ["wide", "tall", "any"],
        description: "Chỉ lấy ảnh ngang (wide, có bản 1920px cho ảnh nền), ảnh dọc (tall), hay cả hai (any, mặc định)",
      },
      min_width: {
        type: "number", description: "Bề rộng ảnh gốc tối thiểu, px (mặc định 1000). Ảnh tư liệu cũ thường nhỏ hơn",
      },
    },
    required: ["queries"],
  },
};
const PICTURE_RULES = `<real_pictures>
Cần ảnh có thật (người, nơi chốn, sự kiện, đồ vật, món ăn, loài vật): gọi find_images, dồn mọi truy vấn vào một lần gọi.
Không tự viết script tìm ảnh, không tự nhớ hay đoán địa chỉ ảnh, không mở trình duyệt để tìm ảnh.
- Xem tấm ghép rồi chọn ảnh đúng nội dung, nét, hợp bố cục. Ảnh ghi CHƯA XEM ĐƯỢC chỉ dùng khi tên và mô tả nói rõ là
  đúng.
- Đặt nguyên địa chỉ ở dòng "nhúng" vào src hoặc url(...): đổi số px trong địa chỉ là ảnh không tải được.
- Ghi nguồn cho mọi ảnh dùng trong sản phẩm, kể cả ảnh thuộc phạm vi công cộng: tác giả, giấy phép, link trang nguồn
  (chú thích nhỏ dưới ảnh, hoặc một trang nguồn ảnh ở cuối).
- Còn thiếu thì gọi thêm một lần với tên bài hoặc từ khóa khác, rồi làm tiếp với ảnh đang có.
- Cần tệp ảnh trong hộp cát (PowerPoint, Word, PDF, video): run_code tải đúng các địa chỉ nhúng đã chọn, mỗi lúc tối đa
  2 ảnh.
</real_pictures>`;

export const buildTools = (o: BuildTurn) => [...(picturesOn(o) ? [FIND_TOOL] : []), ...(o.team ? [TEAM_TOOL] : [])];
export const buildRules = (o: BuildTurn) => (picturesOn(o) ? PICTURE_RULES : "");
/** Lời dặn về nhóm chỉ có ở lượt có nhóm: đi cạnh tin nhắn, không vào hướng dẫn hệ thống (phần đó giữ nguyên từng chữ
 *  giữa các lượt để model đọc lại từ bộ nhớ đệm). */
export const buildNote = (o?: BuildTurn | null) => teamRules(o?.team);

/** Lời gọi có phải công cụ ở đây và đang bật trong lượt không. */
export const isBuildTool = (name: string, o?: BuildTurn | null) =>
  (name === FIND_IMAGES && picturesOn(o)) || (name === TEAM_TOOL.name && !!o?.team);

type Got = { content: string; is_error: boolean; image?: string; mime?: string; sum?: string };
export async function runBuildTool(
  o: BuildTurn, uid: string, c: { name: string; input: Record<string, unknown> }, signal?: AbortSignal,
): Promise<Got> {
  if (c.name === TEAM_TOOL.name) return { ...(await o.team!.ready(TEAM_WAIT_MS, signal)), is_error: false };
  const { items: _items, ...r } = await findImages(c.input ?? {}, { uid, signal });
  return r;
}
/** Dòng tiến trình trong khung chat. */
export function buildLabel(c: { name: string; input?: Record<string, unknown> }): string {
  if (c.name !== FIND_IMAGES) return "Đang lấy chất liệu của nhóm";
  const list = c.input?.queries as ({ q?: unknown } | string)[] | undefined;
  const first = Array.isArray(list) ? list[0] : list;
  const q = String((typeof first === "object" ? first?.q : first) ?? "").replace(/\s+/g, " ").trim().slice(0, 100);
  return q ? `Đang tìm ảnh: ${q}` : "Đang tìm ảnh";
}

// ---------------------------------------------------------------- run_code tự đi tìm ảnh
// Chỉ tính khi script gọi tới địa chỉ của kho ảnh: chữ "Wikimedia Commons" trong dòng ghi nguồn không phải đi tìm ảnh.
const PIC_HOST = new RegExp("\\b(?:commons\\.wikimedia|(?:upload|thumb)\\.wikimedia|api\\.openverse|(?:images\\.|api\\.|www\\.)?"
  + "unsplash|(?:images\\.|api\\.|www\\.)?pexels|pixabay|(?:www\\.|api\\.|live\\.static)?flickr)\\.(?:org|com)\\b", "i");
// Script vừa lấy ảnh vừa dựng video, tài liệu hay phân tích dữ liệu: phần lớn thời gian là việc đó, giữ giới hạn cũ.
const HEAVY = new RegExp("\\b(?:ffmpeg|moviepy|soffice|libreoffice|synchro-video|synchro-doc|synchro-chart|puppeteer|playwright"
  + "|chromium|pptx|docx|openpyxl|xlsxwriter|reportlab|weasyprint|typst|pandoc|fitz|pypdf|pdfplumber|cv2|sklearn|pandas"
  + "|matplotlib|whisper|tesseract|pip3? install|npm install)\\b", "i");
export const PIC_RUN_SEC = 60;
/** Trần giây cho một script chỉ đi tìm, tải ảnh; null: không phải loại đó. */
export const pictureRunCap = (code: string, o?: BuildTurn | null) =>
  (picturesOn(o) && PIC_HOST.test(code) && !HEAVY.test(code) ? PIC_RUN_SEC : null);
export const PIC_RUN_NOTE = `\n<use_find_images>\nScript tìm hay tải ảnh từ kho ảnh bị dừng sau ${PIC_RUN_SEC} giây`
  + " (kho ảnh giới hạn tốc độ, chờ thêm không nhanh hơn). Dùng find_images: ảnh có sẵn địa chỉ nhúng, tác giả và giấy"
  + " phép.\n</use_find_images>";
