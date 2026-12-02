// Ghép nối máy Mac với tài khoản: cặp khóa Ed25519 riêng của máy (khóa riêng chỉ nằm trong kho bí mật), máy chủ giữ
// khóa công khai. Mỗi lần kết nối, máy ký "id|thời điểm|nonce|connect" để xin vé; vé cũ bị chép cũng vô dụng.
import crypto from "node:crypto";
import { adoptMessage } from "../../../shared/desktop/canon";
import type { Http } from "./channel";
import type { Vault } from "./secrets";

const KEY = "device.key";
const ID = "device.id";
const UID = "device.uid";

export type DeviceMeta = { name: string; os: string; arch: string; app: string };
// status: mã HTTP của máy chủ (0 khi không tới được máy chủ), để quyết định có tự thử lại không.
export type PairResult =
  | { ok: true; deviceId: string; uid: string }
  | { ok: false; reauth?: boolean; error: string; status: number };

export class DeviceKeys {
  constructor(private vault: Vault) {}
  paired() {
    return !!this.vault.get(ID) && !!this.vault.get(KEY);
  }
  id() {
    return this.vault.get(ID);
  }
  uid() {
    return this.vault.get(UID);
  }
  sign(msg: string) {
    const pem = this.vault.get(KEY);
    if (!pem) throw new Error("Máy này chưa ghép nối.");
    return crypto.sign(null, Buffer.from(msg), crypto.createPrivateKey(pem)).toString("base64url");
  }
  /** Gỡ ghép nối: xóa khóa riêng (máy chủ đã gỡ, hoặc người dùng tự gỡ). */
  forget() {
    this.vault.remove(KEY);
    this.vault.remove(ID);
    this.vault.remove(UID);
  }
  /**
   * Nhận phiên đăng nhập đang có trong view web (đăng nhập bằng email và mật khẩu ngay trong app) làm phiên của máy:
   * cookie của phiên kèm chữ ký của khóa riêng máy này. Phiên tạo qua trình duyệt hệ thống thì máy chủ không đổi gì.
   */
  async adopt(http: Http): Promise<{ ok: boolean; status: number; error?: string }> {
    const id = this.id();
    if (!id) return { ok: false, status: 0, error: "Máy này chưa ghép nối." };
    const ts = Date.now();
    const nonce = crypto.randomBytes(12).toString("base64url");
    const sig = this.sign(adoptMessage(id, ts, nonce));
    const r = await http(
      "/api/desktop/adopt",
      { deviceId: id, ts, nonce, sig },
      { cookie: true, headers: { "X-Synchro-Desktop": "1" } },
    );
    if (r.status === 200) return { ok: true, status: 200 };
    const e = r.json?.error;
    return { ok: false, status: r.status, error: typeof e === "string" ? e : `Máy chủ trả lỗi ${r.status}.` };
  }
  async pair(http: Http, meta: DeviceMeta): Promise<PairResult> {
    const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
    const pubkey = publicKey.export({ type: "spki", format: "der" }).toString("base64url");
    // Cookie phiên của phân vùng persist:synchro, không Origin; header X-Synchro-Desktop buộc trình duyệt preflight.
    const r = await http(
      "/api/desktop/pair",
      { pubkey, ...meta },
      { cookie: true, headers: { "X-Synchro-Desktop": "1" } },
    );
    const j = r.json ?? {};
    if (r.status !== 200 || typeof j.deviceId !== "string") {
      return {
        ok: false,
        reauth: j.reauth === true,
        error: typeof j.error === "string" ? j.error : `Máy chủ trả lỗi ${r.status}.`,
        status: r.status,
      };
    }
    this.vault.set(KEY, privateKey.export({ type: "pkcs8", format: "pem" }).toString());
    this.vault.set(ID, j.deviceId);
    this.vault.set(UID, String(j.uid ?? ""));
    return { ok: true, deviceId: j.deviceId, uid: String(j.uid ?? "") };
  }
}
