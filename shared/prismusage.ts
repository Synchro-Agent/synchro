// SPDX-License-Identifier: GPL-3.0-only
// Bộ đệm mức dùng mà Home Studio của Obsidian Prism giữ trong trình duyệt (home-studio-storage.js: localStorage
// "ag-prism:trajRollup.v1…" và IndexedDB "ag-prism-usage-v1") không mang tên tài khoản: trên máy của chủ nhà gốc mỗi
// người dùng có trình duyệt / hồ sơ máy riêng. Trên web, hai tài khoản Synchro có thể dùng chung một trình duyệt, và
// Prism giữ cả phiên đã xóa như lịch sử, nên tài khoản sau sẽ thấy mức dùng của tài khoản trước. Chủ nhà vì thế ghi
// tài khoản đang giữ bộ đệm đó, và xóa bộ đệm trước khi Prism chạy khi tài khoản đổi. Hàm này tự chứa (không dùng gì
// bên ngoài) vì máy chủ chèn chính mã của nó vào script đầu tài liệu (server/prismtransport.ts newDocument).
export function claimPrismUsageCache(uid: string, store: Storage, idb: IDBFactory | undefined): boolean {
  const OWNER = "synPrismUsageOwner";
  try {
    if (store.getItem(OWNER) === uid) return false;
    for (let i = store.length - 1; i >= 0; i--) {
      const k = store.key(i);
      if (k && k.indexOf("ag-prism:trajRollup") === 0) store.removeItem(k);
    }
    try { idb?.deleteDatabase("ag-prism-usage-v1"); }
    catch (e) { console.warn("[code-space] không xóa được kho mức dùng cũ của Prism", e); }
    store.setItem(OWNER, uid);
    return true;
  } catch (e) {
    console.warn("[code-space] không đọc được bộ đệm mức dùng của Prism", e);
    return false;
  }
}
