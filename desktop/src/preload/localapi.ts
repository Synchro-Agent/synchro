// Kiểu chung của window.synchroLocal (preload cục bộ, chỉ có ở app://local). Trang của shell, cầu nối và mcpcu cùng
// dùng một khai báo, để mọi trang thấy đúng một hình dạng API mà preload thật sự lộ ra.
export type SynchroLocal = {
  invoke(channel: string, payload?: unknown): Promise<unknown>;
  on(channel: string, cb: (payload: unknown) => void): () => void;
  openPort(channel: string, payload?: unknown): string;
  platform: string;
  // Ngôn ngữ của app lúc này (theo trang Synchro hay macOS, đổi được khi trang đang mở).
  lang(): "vi" | "en";
  // Giao diện đang dùng; trang vẽ lại theo prefers-color-scheme vì app đặt nativeTheme.themeSource.
  theme(): "light" | "dark";
};

declare global {
  interface Window {
    synchroLocal?: SynchroLocal;
  }
}
