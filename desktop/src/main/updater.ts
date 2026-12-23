// Cập nhật: electron-updater với nguồn generic (latest-mac.yml + zip trên máy chủ tĩnh). Squirrel.Mac chỉ thay được app
// đã ký Developer ID, nên bản ký ad-hoc chỉ đọc latest-mac.yml, báo có bản mới và mở trang tải.
// Nguồn cập nhật nằm trên chính máy chủ app đang nối: bản thử với máy chủ thử nghiệm không gọi tới máy chủ chính thức.
import { app, net, shell } from "electron";
import { execFile } from "node:child_process";
import { dirname } from "node:path";

export type UpdateStatus =
  | "idle" | "checking" | "none" | "available" | "downloading" | "ready" | "error" | "unsupported";
export type UpdateState = {
  status: UpdateStatus;
  version: string | null;
  signed: boolean;
  error: string | null;
  at: number;
};

const SIX_HOURS = 6 * 3600_000;

export const feedUrl = (origin: string, channel: "stable" | "beta"): string =>
  `${origin}/desktop/releases/${channel}/`;

/** So hai phiên bản x.y.z (bỏ phần -beta…): a mới hơn b không. */
export function newer(a: string, b: string): boolean {
  const p = (v: string) => v.replace(/^v/, "").split(/[-+]/)[0].split(".").map((n) => Number.parseInt(n, 10) || 0);
  const x = p(a);
  const y = p(b);
  for (let i = 0; i < 3; i++) {
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  }
  return false;
}

/** Dòng "version: 1.2.3" của latest-mac.yml (đủ dùng, không cần thư viện YAML cho một trường). */
export function ymlVersion(yml: string): string | null {
  const m = /^version:\s*['"]?([0-9][\w.+-]*)['"]?\s*$/m.exec(yml);
  return m ? m[1] : null;
}

/**
 * Máy chủ trả 404 cho tệp mô tả khi kênh chưa có bản nào (beta chưa từng phát, máy chủ thử nghiệm): đó là "không có
 * bản mới", không phải lỗi để báo đỏ trong Cài đặt.
 */
export const noRelease = (e: unknown): boolean =>
  (e as { code?: unknown } | null)?.code === "ERR_UPDATER_CHANNEL_FILE_NOT_FOUND";

function bundlePath(): string {
  // …/Synchro.app/Contents/MacOS/Synchro → …/Synchro.app
  return dirname(dirname(dirname(process.execPath)));
}

function devIdSigned(): Promise<boolean> {
  return new Promise((resolve) => {
    execFile("codesign", ["-dv", "--verbose=2", bundlePath()], (err, _out, errOut) => {
      if (err) {
        console.warn("[updater] không đọc được chữ ký của app:", err.message);
        resolve(false);
        return;
      }
      resolve(/Authority=Developer ID Application/.test(errOut));
    });
  });
}

export class Updater {
  private st: UpdateState = { status: "idle", version: null, signed: false, error: null, at: 0 };
  private timer: NodeJS.Timeout | null = null;
  private subs = new Set<(s: UpdateState) => void>();
  private native: typeof import("electron-updater").autoUpdater | null = null;

  constructor(private origin: string, private channel: () => "stable" | "beta",
    private ask: (version: string) => void) {}

  state(): UpdateState {
    return this.st;
  }

  onChange(f: (s: UpdateState) => void): () => void {
    this.subs.add(f);
    return () => this.subs.delete(f);
  }

  private set(p: Partial<UpdateState>): void {
    this.st = { ...this.st, ...p, at: Date.now() };
    for (const f of this.subs) f(this.st);
  }

  async start(): Promise<void> {
    if (!app.isPackaged) {
      this.set({ status: "unsupported", error: "Bản đang chạy từ mã nguồn không tự cập nhật" });
      return;
    }
    const signed = await devIdSigned();
    this.set({ signed });
    if (signed) await this.initNative();
    setTimeout(() => void this.check(), 10_000);
    this.timer = setInterval(() => void this.check(), SIX_HOURS);
  }

  private async initNative(): Promise<void> {
    const { autoUpdater } = await import("electron-updater");
    autoUpdater.setFeedURL({ provider: "generic", url: feedUrl(this.origin, this.channel()), channel: "latest" });
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    // Bản phát hành không kèm tệp .blockmap: tải trọn zip, không thử tải từng phần rồi mới quay lại.
    autoUpdater.disableDifferentialDownload = true;
    autoUpdater.on("checking-for-update", () => this.set({ status: "checking", error: null }));
    autoUpdater.on("update-not-available", () => this.set({ status: "none" }));
    autoUpdater.on("update-available", (i) => this.set({ status: "downloading", version: i.version }));
    autoUpdater.on("update-downloaded", (i) => {
      this.set({ status: "ready", version: i.version });
      this.ask(i.version);
    });
    autoUpdater.on("error", (e) => {
      if (noRelease(e)) this.set({ status: "none", version: null });
      else this.set({ status: "error", error: e.message });
    });
    this.native = autoUpdater;
  }

  async check(): Promise<UpdateState> {
    if (this.st.status === "unsupported" || this.st.status === "checking"
      || this.st.status === "downloading") return this.st;
    if (this.native) {
      try {
        await this.native.checkForUpdates();
      } catch (e) {
        if (noRelease(e)) this.set({ status: "none", version: null });
        else this.set({ status: "error", error: (e as Error).message });
      }
      return this.st;
    }
    this.set({ status: "checking", error: null });
    try {
      const r = await net.fetch(feedUrl(this.origin, this.channel()) + "latest-mac.yml", { cache: "no-store" });
      if (r.status === 404) {
        this.set({ status: "none", version: null });
        return this.st;
      }
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const v = ymlVersion(await r.text());
      if (v && newer(v, app.getVersion())) this.set({ status: "available", version: v });
      else this.set({ status: "none", version: v });
    } catch (e) {
      this.set({ status: "error", error: (e as Error).message });
    }
    return this.st;
  }

  /** Bản đã ký: khởi động lại để cài. Bản chưa ký: mở trang tải bản mới. */
  install(): void {
    if (this.native && this.st.status === "ready") {
      this.native.quitAndInstall();
      return;
    }
    shell.openExternal(`${this.origin}/download`)
      .catch((e: unknown) => console.warn("[updater] không mở được trang tải:", e));
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
