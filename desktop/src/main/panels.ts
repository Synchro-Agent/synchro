// Khay khung bên phải: các nhóm đăng ký khung (Terminal, Tệp, Màn hình; phần sau: Simulator, Xem trước, Thay đổi, Magic
// Scan) qua PanelHost; shell vẽ thẻ trên khay và mở đúng trang của khung. Shell không biết gì về nội dung từng khung.
import type { PanelHost, PanelSpec } from "../contracts";
import type { PanelId } from "../../../shared/desktop/webapi";
import { LOCAL_ORIGIN } from "./localproto";

export const PANEL_IDS: readonly PanelId[] = ["terminal", "files", "computer", "simulator", "preview", "diff", "scan"];

export function isPanelId(v: unknown): v is PanelId {
  return typeof v === "string" && (PANEL_IDS as readonly string[]).includes(v);
}

/** Khung chỉ được trỏ vào trang cục bộ: một nhóm không thể (vô tình) mở trang web có quyền của view cục bộ. */
export function validPanelSpec(p: PanelSpec): boolean {
  return isPanelId(p.id) && p.url.startsWith(LOCAL_ORIGIN + "/") && !p.url.includes("..") && p.title.length > 0;
}

export class PanelRegistry {
  private specs = new Map<PanelId, PanelSpec>();
  private subs = new Set<() => void>();

  register(p: PanelSpec): void {
    if (!validPanelSpec(p)) throw new Error(`Khung không hợp lệ: ${p.id}`);
    this.specs.set(p.id, { ...p });
    for (const f of this.subs) f();
  }

  get(id: PanelId): PanelSpec | undefined {
    return this.specs.get(id);
  }

  /** Khung đang có mặt. Khung có điều kiện (Xcode) ẩn khi không hợp đoạn chat, trừ khi nó đang mở (keep). */
  list(keep: PanelId | null = null): PanelSpec[] {
    return [...this.specs.values()].filter((p) => p.id === keep || p.when?.() !== false)
      .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  }

  onChange(f: () => void): () => void {
    this.subs.add(f);
    return () => this.subs.delete(f);
  }
}

export function panelHost(reg: PanelRegistry, open: (id: PanelId, arg?: unknown) => void,
  close: (id: PanelId) => void): PanelHost {
  return {
    register: (p) => reg.register(p),
    open: (id, arg) => open(id, arg),
    close: (id) => close(id),
  };
}
