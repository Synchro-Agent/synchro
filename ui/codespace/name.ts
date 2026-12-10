// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Tên hiện của không gian lập trình. Levitate không có logo: mọi chỗ (viên thuốc ở góc phải trên, đầu thanh bên, tiêu
// đề thẻ) chỉ ghi chữ, và trang /code dùng biểu tượng thẻ chung của Synchro. Đổi tên chỉ cần sửa CODE_SPACE_NAME.
import { trc } from "../i18n";
import { CODE_SPACE_NAME } from "./brand";

/** Tên riêng: giống nhau ở mọi ngôn ngữ, khóa dịch giữ một chỗ để đổi. */
export const codeSpaceName = () => trc(CODE_SPACE_NAME, "codeSpace.name");
