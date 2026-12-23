// Chữ cho model và cho tin "Sửa lỗi này". Lỗi ghi theo dạng đường dẫn:dòng:cột để model mở đúng chỗ ngay.
import path from "node:path";
import type { Dest } from "./dest";
import type { Job, View } from "./service";
import type { Problem } from "./xcresult";

const MAX = 50;
const VERB = { build: "Dựng", run: "Chạy", test: "Kiểm thử" };
export const destName = (d: Dest) => (d.os ? `${d.name} (${d.os})` : d.name);

const at = (p: Problem, root: string) => {
  if (!p.file) return "";
  const f = root && p.file.startsWith(root + path.sep) ? p.file.slice(root.length + 1) : p.file;
  return [f, p.line, p.col].filter((x) => x !== undefined).join(":");
};
const line = (p: Problem, root = "") =>
  [at(p, root), p.kind === "test" && p.where ? `[${p.where}]` : "", p.message].filter(Boolean).join(" ");

/** Kết quả một việc cho model: trạng thái trước, rồi lỗi, cảnh báo, và cách đọc tiếp. */
export function report(j: Job, log = ""): string {
  const secs = Math.round(((j.ended ?? Date.now()) - j.at) / 1000);
  const state = { building: "đang dựng", testing: "đang kiểm thử", booting: "đang bật máy giả lập",
    installing: "đang cài app", running: "app đang chạy", ok: "xong, không lỗi", failed: "có lỗi", stopped: "đã dừng",
  }[j.state];
  const bad = j.problems.filter((p) => p.kind !== "warning");
  const warn = j.problems.filter((p) => p.kind === "warning");
  const list = (name: string, l: Problem[]) => (l.length
    ? [`${name} (${l.length}):`, ...l.slice(0, MAX).map((p) => `- ${line(p)}`),
      ...(l.length > MAX ? ["- …"] : [])] : []);
  return [
    `${VERB[j.action]} ${j.scheme} (${j.config}) trên ${destName(j.dest)}: ${state}, ${secs} giây.`,
    ...(j.tests ? [`Kiểm thử: ${j.tests.passed} đạt, ${j.tests.failed} hỏng, ${j.tests.skipped} bỏ qua.`] : []),
    ...list("Lỗi", bad),
    ...list("Cảnh báo", warn),
    ...(j.note ? [j.note] : []),
    ...(j.hint ? [`Người dùng cần làm: ${j.hint}`] : []),
    ...(j.app ? [`App: ${j.app.path}${j.app.bundle ? ` · ${j.app.bundle}` : ""}`] : []),
    ...(log ? ["Nhật ký mới nhất:", log] : []),
    ...(j.tab ? [`[tab ${j.tab}: nhật ký đầy đủ đọc bằng shell_read, dừng bằng shell_kill]`] : []),
  ].join("\n");
}

export function about(v: View): string {
  if (v.env.state === "none")
    return "Máy này chưa có Xcode. Người dùng cài Xcode từ App Store rồi mở một lần; Synchro không tự tải được.";
  if (v.env.state === "setup")
    return "Xcode đã cài nhưng chưa sẵn sàng: người dùng cần mở Xcode một lần để đồng ý giấy phép và cài thành phần.";
  const head = `Xcode ${v.env.version}.`;
  if (!v.projects.length) return `${head} Chưa thấy dự án Xcode hay Package.swift trong thư mục đã cấp.`;
  const sims = v.dests.map((d) => (d.udid
    ? `- ${destName(d)}${d.booted ? " · đang bật" : ""} · ${d.udid}` : `- ${d.id}`));
  return [
    head,
    "Dự án:",
    ...v.projects.map((p) => `- ${p.path}${p.path === v.project ? " (đang chọn)" : ""}`),
    ...(v.error ? [v.error] : []),
    ...(v.schemes.length ? [`Scheme: ${v.schemes.join(", ")}`, `Cấu hình: ${v.configs.join(", ")}`] : []),
    ...(sims.length ? ["Nơi chạy:", ...sims.slice(0, 40)] : []),
    ...(v.noRuntime ? ["Máy chưa tải iOS cho máy giả lập: người dùng bấm Tải iOS trong khung Xcode (vài GB)."] : []),
    ...(v.schemes.length ? [`Đang chọn: ${v.pick.scheme} · ${v.pick.config} · ${v.pick.dest}`] : []),
    ...(v.job ? ["", "Lần gần nhất:", report(v.job)] : []),
  ].join("\n");
}

/** Tin gửi vào đoạn chat khi người dùng bấm "Sửa lỗi này": đọc được như chính họ viết. Tin của người
 *  dùng hiện nguyên chữ, không dựng Markdown, nên không dùng dấu ` ở đây. */
export function fixText(j: Job, list: Problem[], root: string, lang: "vi" | "en"): string {
  const items = list.slice(0, 20).map((p) => {
    const where = at(p, root);
    const test = p.kind === "test" && p.where ? `${p.where}: ` : "";
    return `- ${where ? `${where}: ` : ""}${test}${p.message}`;
  });
  const one = list.length === 1;
  const test = j.action === "test";
  const head = lang === "en"
    ? `${test ? "Testing" : "Building"} ${j.scheme} in Xcode failed. Fix ${
      one ? "this problem" : "these problems"}, then ${test ? "test" : "build"} again until it passes:`
    : `${test ? "Kiểm thử" : "Dựng"} ${j.scheme} bằng Xcode bị lỗi. Sửa ${one ? "lỗi này" : "các lỗi này"} rồi ${
      test ? "kiểm thử" : "dựng"} lại cho tới khi hết lỗi:`;
  return [head, "", ...items, ...(!list.length && j.note ? [j.note] : [])].join("\n");
}
