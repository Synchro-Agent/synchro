// Dịch vụ hội thoại cho replica gốc khi chụp Home Studio. Replica của upstream (workbench/replica.js) không có máy chủ
// ngôn ngữ: Home Studio trên đó luôn là 0. Để ảnh gốc và ảnh Levitate so được trên cùng số liệu, bộ chụp đặt vào trang
// replica đúng hình dạng chủ nhà gốc cho Prism đọc (cùng hình dạng ui/codespace/hoststore.tsx dựng trong Levitate):
//   - một Provider trên fiber gốc (#root hoặc body, khóa __reactContainer$) mang dịch vụ có getUserStatus,
//     getAllCascadeTrajectories, getCascadeTrajectory, retrieveUserQuotaSummary — renderer-rpc-adapter.mjs tìm nó;
//   - trên các mốc ui-runtime.js đi ngược fiber (lời chào trang chủ, ô soạn…): prop `store` và context có dịch vụ đó.
// Dữ liệu là bản chụp các câu trả lời của /api/code/prism/ls cho cùng tài khoản giả lập, nên hai bên đọc cùng bản ghi.
// Chỉ có trong tab replica của lần chụp; không tệp nào của upstream bị sửa.

const METHODS = ["getUserStatus", "getAllCascadeTrajectories", "retrieveUserQuotaSummary"];

/** Gọi một phương thức của dịch vụ hội thoại Levitate cho tài khoản có cookie phiên. */
export async function lsCall(base, cookie, method, body = {}) {
  const r = await fetch(base + "/api/code/prism/ls", { method: "POST",
    headers: { "content-type": "application/json", origin: base, cookie: `synchro_session=${cookie}` },
    body: JSON.stringify({ method, body }) });
  if (!r.ok) throw new Error(`${method}: ${r.status}`);
  return r.json();
}

/** Mọi câu trả lời Home Studio cần: ba phương thức chung và từng hội thoại trong danh sách. */
export async function lsSnapshot(base, cookie) {
  const snap = { traj: {} };
  for (const m of METHODS) snap[m] = await lsCall(base, cookie, m);
  for (const id of Object.keys(snap.getAllCascadeTrajectories?.trajectorySummaries ?? {})) {
    snap.traj[id] = await lsCall(base, cookie, "getCascadeTrajectory", { cascadeId: id });
  }
  return snap;
}

/** Script đầu tài liệu cho tab replica: cài dịch vụ và kho lên fiber của trang. */
export const fixtureScript = (snap) => `(() => {
  const SNAP = ${JSON.stringify(snap)};
  const copy = (v) => Promise.resolve(JSON.parse(JSON.stringify(v)));
  const ls = {
    getUserStatus: () => copy(SNAP.getUserStatus),
    getAllCascadeTrajectories: () => copy(SNAP.getAllCascadeTrajectories),
    retrieveUserQuotaSummary: () => copy(SNAP.retrieveUserQuotaSummary),
    getCascadeTrajectory: (req) => SNAP.traj[req && req.cascadeId]
      ? copy(SNAP.traj[req.cascadeId]) : Promise.reject(new Error('not found')),
  };
  const state = { userStatus: SNAP.getUserStatus.userStatus || {}, conversation: { convoState: { type: 'none' } },
    trajectorySummaries: { summaries: {} } };
  const store = { getState: () => state, subscribe: () => () => {}, dispatch: (a) => a };
  const provider = { memoizedProps: { value: ls }, child: null, sibling: null };
  const holder = { memoizedProps: { store }, dependencies: { firstContext: { memoizedValue: ls, next: null } },
    return: null };
  const KEY = '__reactFiber$prismRefHome';
  // Cùng các mốc ensureHooks của ui-runtime.js tìm (khung hội thoại, ô soạn, hàng phiên, nút phiên mới, lời chào).
  const ANCHORS = ['conversation-view', 'agent-input-box', 'conversation-row-sidebar', 'new-conversation-button',
    'home-greeting'].map((t) => '[data-testid="' + t + '"]').join(',');
  const mark = () => {
    const root = document.getElementById('root') || document.body;
    if (root && !root.__reactContainer$prismRefHome) root.__reactContainer$prismRefHome = { child: provider };
    for (const el of document.querySelectorAll(ANCHORS)) {
      if (!el[KEY]) el[KEY] = { memoizedProps: {}, return: holder };
    }
  };
  new MutationObserver(mark).observe(document, { subtree: true, childList: true });
  document.addEventListener('DOMContentLoaded', mark);
})()`;
