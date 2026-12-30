// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Chữ hiện cho từng loại bí mật máy chủ tìm thấy (shared/secretscan.ts) và cho người xem của một trang.
import { tf, tr } from "../../i18n";
import type { SecretHit } from "../../../shared/secretscan";
import type { ShipSite } from "../../../shared/types/ship";

const NAMES: Record<string, string> = {
  pem: "Khóa riêng ‹đưa lên web›", db: "Địa chỉ cơ sở dữ liệu có mật khẩu", openai: "Khóa OpenAI ‹đưa lên web›",
  stripe: "Khóa Stripe ‹đưa lên web›", aws: "Khóa AWS ‹đưa lên web›", github: "Token GitHub",
  gitlab: "Token GitLab", slack: "Token Slack", discord: "Token Discord", google: "Khóa Google ‹đưa lên web›",
  npm: "Token npm", sendgrid: "Khóa SendGrid ‹đưa lên web›", telegram: "Token bot Telegram",
  huggingface: "Token Hugging Face", replicate: "Token Replicate", groq: "Khóa Groq ‹đưa lên web›",
  xai: "Khóa xAI ‹đưa lên web›", synchro: "Khóa Synchro ‹đưa lên web›", jwt: "Token đăng nhập",
  email: "Địa chỉ email", phone: "Số điện thoại", local: "Địa chỉ trong máy",
};
/** Từ ngắn có ngữ cảnh trong từ điển; tiếng Việt hiện chữ gốc, không kèm ngữ cảnh. */
const plain = (s: string) => tr(s).replace(/ ‹[^›]+›$/, "");
export const hitName = (h: SecretHit) => (h.what.startsWith("env:")
  ? tf("Giá trị của {name} trong .env", { name: h.what.slice(4) }) : plain(NAMES[h.what] ?? "Khóa ‹đưa lên web›"));

export const AUDIENCE: { k: ShipSite["visibility"]; t: string; d: string }[] = [
  { k: "link", t: "Ai có đường dẫn", d: "Không cần tài khoản" },
  { k: "org", t: "Người có tài khoản Synchro", d: "Phải đăng nhập và có đường dẫn" },
  { k: "private", t: "Chỉ mình tôi", d: "Chỉ bạn mở được" },
];
