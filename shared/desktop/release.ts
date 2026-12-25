// Bản Synchro Desktop đang phát hành, máy chủ đưa cho trang tải (server/releases.ts → ui/download/view.tsx).
export type DesktopDmg = { arch: "arm64" | "x64"; url: string; size: number };
export type DesktopRelease = { version: string; minMacos: string; dmg: DesktopDmg[] };
