// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Người dùng chọn hàng Orchestra ở bộ chọn model: lượt gửi kèm team = true để máy chủ chia việc nhiều bước cho nhóm
// (như việc Autopilot), không chỉ khi việc đủ khó. Giữ ở đây như mức nỗ lực (ui/llm.ts) vì ô soạn và phần gửi lượt
// (session.ts) là hai cây React khác nhau.
let team = false;
export const setCodeTeam = (on: boolean) => { team = on; };
export const getCodeTeam = () => team;
