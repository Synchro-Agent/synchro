"use client";
// Cài đặt → Khả năng → Synchro Desktop: các máy Mac đã nối, máy nào đang kết nối, tạm dừng hay khóa. Gỡ máy (máy về
// "chưa ghép nối" và xóa khóa riêng) hay dừng mọi việc Synchro đang làm trên máy, từ bất kỳ thiết bị nào.
import { useCallback, useEffect, useState } from "react";
import * as I from "./icons";

type Say = (m: string) => void;
export type DeskDevice = {
  id: string;
  name: string;
  os: string | null;
  arch: string | null;
  app: string | null;
  createdAt: number;
  lastSeen: number | null;
  connected: boolean;
  state: "online" | "paused" | "locked" | null;
  remote: boolean;
};
type DeskState = { configured: boolean; allowed: boolean; devices: DeskDevice[] };

const call = async (body?: Record<string, unknown>): Promise<DeskState> => {
  const r = await fetch(
    "/api/desktop",
    body
      ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }
      : { cache: "no-store" },
  );
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "Không kết nối được máy chủ.");
  return j;
};
const stateText = (d: DeskDevice) => {
  if (!d.connected) return "Ngoại tuyến";
  if (d.state === "locked") return "Máy đang khóa";
  if (d.state === "paused") return "Đã tạm dừng trên máy";
  return d.remote ? "Đã kết nối · cho phép từ thiết bị khác" : "Đã kết nối";
};

export function DesktopDevices({ say }: { say: Say }) {
  const [st, setSt] = useState<DeskState | null>(null);
  const reload = useCallback(() => {
    call().then(setSt, (e) => console.error("[desktop] tải danh sách máy:", e));
  }, []);
  useEffect(() => {
    reload();
    const t = setInterval(reload, 10_000);
    return () => clearInterval(t);
  }, [reload]);
  if (!st || !st.configured || !st.allowed) return null;
  const act = async (body: Record<string, unknown>, done: string) => {
    try {
      const j = await call(body);
      if (j.devices) setSt(j);
      say(done);
    } catch (e) {
      say((e as Error).message);
    }
  };
  return (
    <div className="cap-ext">
      {st.devices.length ? (
        <div className="cap-dk-list">
          {st.devices.map((d) => (
            <div key={d.id} className="cap-dk-row">
              <span className={`cap-dk-dot ${d.connected && d.state === "online" ? "on" : ""}`} />
              <I.Monitor size={14} />
              <span className="cv-ell" data-notr>
                {d.name}
              </span>
              <span className="cap-dk-s">{stateText(d)}</span>
              {d.connected && (
                <button
                  className="icon-btn"
                  onClick={() => act({ op: "stop", id: d.id }, `Đã dừng mọi việc trên ${d.name}`)}
                  aria-label="Dừng mọi việc trên máy này"
                  data-tip="Dừng mọi việc trên máy này"
                >
                  <I.Stop size={14} />
                </button>
              )}
              <button
                className="icon-btn"
                onClick={() => act({ op: "remove", id: d.id }, `Đã gỡ máy ${d.name}`)}
                aria-label="Gỡ máy này"
                data-tip="Gỡ máy này"
              >
                <I.Trash size={14} />
              </button>
            </div>
          ))}
        </div>
      ) : (
        <p className="cap-note">Chưa có máy Mac nào. Cài Synchro Desktop rồi đăng nhập: máy tự nối với tài khoản.</p>
      )}
    </div>
  );
}
