// SPDX-License-Identifier: GPL-3.0-only
// Mô-đun cầu thay omni-server.mjs cho các mô-đun daemon upstream (xem server/prismhooks.mjs). Mọi tên xuất là của bản
// upstream; lớp OmniServer kế thừa lớp upstream, máy chủ HTTP, token, sandbox và các hành động RPC không đổi.
//
// Trên PC, cổng loopback của Omni ở cùng máy với cửa sổ nên trang mở thẳng http://127.0.0.1:<cổng>. Trang web không tới
// được cổng loopback của máy chủ Synchro, nên địa chỉ báo cho trang (baseUrl) là một route cùng origin
// (app/api/code/prism/omni) chuyển nguyên yêu cầu tới cổng đó. Cổng thật chỉ báo cho máy chủ Synchro.
import { OmniServer as Upstream } from "#prism-omni-real";

export * from "#prism-omni-real";

export class OmniServer extends Upstream {
  // "Hiện trong thư mục" và "Mở bằng ứng dụng mặc định" mở trình quản lý tệp và ứng dụng của máy chạy daemon; ở đây
  // máy đó là máy chủ. Điểm cắm execHooks của upstream giao việc cho tab đã gọi, sau khi upstream kiểm xong đường dẫn: khung
  // Tệp mở cây thư mục tới đúng tệp, hoặc trình duyệt tải tệp về cho ứng dụng trên máy người dùng mở.
  constructor(options = {}) {
    super(options);
    const ws = globalThis.__synPrismWorkspace;
    const show = (path, url = "") => ws.call("omni-show", { wsUrl: ws.where()?.wsUrl ?? null, path, url });
    this.execHooks = {
      revealInFolder: (path) => show(path),
      openExternal: async (target, { kind }) => {
        // Trang web: trang tự mở thẻ mới của trình duyệt khi daemon không mở được (omni-client.js openExternalTarget).
        if (kind === "url") throw new Error("máy chủ không mở trang web thay người dùng");
        const dir = (await ws.call("omni-look", { wsUrl: ws.where()?.wsUrl ?? null, path: target })).dir === true;
        const q = new URLSearchParams({ token: this.token, path: target });
        await show(target, dir ? "" : `${this.baseUrl}/stream?${q}`);
      },
    };
  }

  async start() {
    if (this.running) return this.getServerInfo();
    const ws = globalThis.__synPrismWorkspace;
    // Yêu cầu HTTP của mọi tab đi qua cùng máy chủ này: không để nó thừa hưởng tab đã gọi getServerInfo đầu tiên.
    await ws.detached(() => super.start());
    if (ws.omniBase) this.baseUrl = ws.omniBase;
    ws.omniPort(this.port);
    return this.getServerInfo();
  }

  // Trang nhớ gốc workspace đầu tiên nó thấy cho cả đời trang (omni-client.js: discoverWorkspaceRoot), đúng trên PC vì
  // mỗi cửa sổ mở một workspace. Tab /code đổi phiên không tải lại trang, nên gốc của đường dẫn tương đối lấy theo
  // phiên đang mở trong tab gọi.
  async handleRpcAction(action, params = {}) {
    const ws = globalThis.__synPrismWorkspace, wsUrl = ws.where()?.wsUrl;
    const root = wsUrl ? await ws.call("omni-root", { wsUrl }) : "";
    return super.handleRpcAction(action, root ? { ...params, workspaceHint: root } : params);
  }

  async stop() {
    const was = this.port;
    await super.stop();
    if (was) globalThis.__synPrismWorkspace.omniPort(0);
  }
}
