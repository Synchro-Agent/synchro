// Tên hiện của không gian lập trình (shared/spacename.ts) cho mọi màn của Synchro và cho chính Levitate. Tên riêng:
// giống nhau ở mọi ngôn ngữ, khóa dịch giữ một chỗ để đổi.
import { trc } from "./i18n";
import { CODE_SPACE_NAME } from "../shared/spacename";

export const codeSpaceName = () => trc(CODE_SPACE_NAME, "codeSpace.name");
