// Bản dịch cho Orchestra (sơ đồ tổ chức trong khung chat và Autopilot, dòng tiến trình của máy chủ). Bổ sung vào
// i18n-dict.ts. Nhãn vai và trạng thái là chữ ngắn dễ trùng với nút khác trên trang, nên dịch theo ngữ cảnh (trc,
// khóa "chữ ‹Orchestra›").
const C = (s: string) => `${s} ‹Orchestra›`;
export const ORCH_VI2EN: Record<string, string> = {
  [C("Trưởng nhóm")]: "Lead", [C("Quản lý")]: "Manager", [C("Nhân viên")]: "Staff", [C("Thực tập")]: "Intern",
  [C("Đang chờ")]: "Waiting", [C("Đang làm")]: "Working", [C("Đã xong")]: "Done", [C("Lỗi")]: "Failed",
  [C("Đang làm lại")]: "Redoing", [C("Bỏ qua")]: "Skipped", [C("Đã làm lại")]: "Redone",
  [C("Đang hoàn tất")]: "Finishing up", "≈{k} token": "≈{k} token|≈{k} tokens",
  "Trưởng nhóm đang chia việc": "The lead is splitting the work", "Cả nhóm đang làm": "The team is working",
  "Quản lý đang duyệt": "The manager is reviewing",
  "Trưởng nhóm đang viết câu trả lời": "The lead is writing the answer",
  "Nhóm đã xong": "The team is done", "Nhóm chưa làm xong": "The team didn't finish",
  "hết thời gian / lượt gọi": "out of time / calls", "vượt trần chi phí": "over the cost cap",
  "Model trả về câu trả lời trống.": "The model returned an empty answer.",
  "Sơ đồ nhóm": "Team chart", "Phân công việc": "Assignments",
  "{done}/{total} việc": "{done}/{total} tasks", "{n} model cùng làm": "{n} model at work|{n} models at work",
  "{n} agent": "{n} agent|{n} agents", "Việc của nhóm": "Team task", "Nhật ký của nhóm": "Team log",
  [C("Xung đột")]: "Conflict",
  "{m} dẫn nhóm vì là model của lượt này; model mạnh hơn chỉ duyệt hoặc nhận phần quá sức nó":
    "{m} leads because it is this turn's model; stronger models only review or take parts beyond it",
  "{t} đã giao cho {m}": "{t} assigned to {m}", "{m} bắt đầu {t}": "{m} started {t}",
  "{m} đã xong {t}": "{m} finished {t}",
  "{t} chuyển sang {m}": "{t} moved to {m}",
  "{t} chuyển sang {m}: gói chưa có agent / model này": "{t} moved to {m}: the plan lacks this agent / model",
  "Quản lý trả lại {t}: {why}": "Manager sent back {t}: {why}",
  "{t} lỗi: {why}": "{t} failed: {why}", "{t} bỏ qua: {why}": "{t} skipped: {why}",
  "{m} duyệt kết quả": "{m} reviewing the results", "{m} viết câu trả lời": "{m} writing the answer",
  "Việc này có nhiều phần, chờ mình một chút nhé.": "This one has several parts, give me a moment.",
  "Chờ bạn duyệt": "Waiting for your approval", "Nhóm đã dừng": "The team stopped",
  "Chưa kiểm được bản vá: {why}": "Couldn't check the patches: {why}",
  "{t}: bản vá chưa có trong workspace": "{t}: patch isn't in the workspace",
  "Trưởng nhóm chờ bạn duyệt công cụ": "The lead is waiting for you to approve a tool",
  [C("Chưa áp")]: "Not applied", "Bản vá chưa kiểm được": "Patch not checked",
  "Bản vá chưa có trong workspace": "Patch isn't in the workspace",
  "Gói chưa có agent / model này": "Your plan doesn't include this agent / model",
  // Nhóm chuẩn bị chất liệu chạy song song (server/orchestra/material.ts).
  "Đang thiết kế": "Designing", "Đang viết sản phẩm": "Writing the piece",
  "Dữ kiện và nguồn": "Facts and sources", "Ảnh có giấy phép": "Licensed pictures",
  "Mốc thời gian và số liệu": "Timeline and figures", "Bối cảnh và con người": "Context and people",
  "{n} dữ kiện": "{n} fact|{n} facts", "{n} nguồn": "{n} source|{n} sources",
  "Trưởng nhóm đã bắt đầu viết": "The lead has started writing",
  // Bộ slide hiện dần trong khung xem lúc đang viết (ui/artifactui.tsx).
  "Đã có {n} slide · đang viết tiếp": "{n} slide ready · still writing|{n} slides ready · still writing",
  "Đã có {n} slide · chưa viết xong": "{n} slide ready · not finished|{n} slides ready · not finished",
  "Hết ngân sách của việc này": "This task's budget is used up",
  "Không tìm được ảnh có giấy phép": "No licensed pictures found",
};
export const ORCH_RULES_EN: [RegExp, (m: RegExpMatchArray) => string][] = [
  [
    /^Orchestra · (\d+) model · trưởng nhóm (.+) viết câu trả lời$/,
    (m) => `Orchestra · ${m[1]} models · ${m[2]} writes the answer`,
  ],
  [
    /^Orchestra · (\d+) model · trưởng nhóm (.+) thiết kế và viết$/,
    (m) => `Orchestra · ${m[1]} models · ${m[2]} designs and writes`,
  ],
  [/^Quá (\d+) giây chưa xong\.$/, (m) => `Not done after ${m[1]} seconds.`],
  [/^Gói trả lỗi (\d+)\.$/, (m) => `The plan returned error ${m[1]}.`],
  [/^Xung đột với nhánh (.+): (.+)$/, (m) => `Conflicts with branch ${m[1]}: ${m[2]}`],
  [/^Bản vá không khớp: (.+)$/, (m) => `Patch doesn't apply: ${m[1]}`],
];
