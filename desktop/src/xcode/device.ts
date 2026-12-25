// iPhone, iPad thật nối với máy Mac: danh sách, tình trạng và cách sửa khi chưa dùng được. Đọc từ devicectl của Xcode.
// Ký app, bật Chế độ nhà phát triển, tin cậy máy đều do người dùng tự làm: ở đây chỉ nói rõ cần bấm gì, ở đâu.
export type Phone = {
  udid: string;
  name: string;
  model: string;
  os: string;
  /** Dựng và chạy được ngay. */
  ready: boolean;
  /** Việc người dùng cần làm trước, khi chưa sẵn sàng. */
  todo: string;
};

type Raw = {
  properties?: {
    connection?: { state?: string; pairingState?: string };
    hardware?: { fidelity?: string; udid?: string; marketingName?: string };
    software?: { osVersionNumber?: { stringValue?: string } };
    state?: { name?: string; developerModeStatus?: Record<string, unknown> };
  };
};
const OFF = "Cắm cáp và mở khóa máy, hoặc bật Wi-Fi chung mạng với máy Mac.";
const PAIR = "Mở khóa máy và bấm Tin cậy máy tính này.";
const DEV = "Trên máy: Cài đặt → Quyền riêng tư & Bảo mật → Chế độ nhà phát triển, bật lên rồi khởi động lại.";

/** `devicectl list devices -j`: bỏ máy giả lập, giữ máy thật. */
export function parsePhones(json: string): Phone[] {
  const list = (JSON.parse(json) as { result?: { devices?: Raw[] } }).result?.devices ?? [];
  return list.flatMap((d) => {
    const p = d.properties;
    if (p?.hardware?.fidelity !== "physical" || !p.hardware.udid) return [];
    const mode = p.state?.developerModeStatus;
    const off = !p.connection?.state || p.connection.state === "unavailable";
    const todo = p.connection?.pairingState !== "paired" ? PAIR : off ? OFF : mode && "disabled" in mode ? DEV : "";
    return [{ udid: p.hardware.udid, name: p.state?.name ?? "", model: p.hardware.marketingName ?? "",
      os: p.software?.osVersionNumber?.stringValue ?? "", ready: !todo, todo }];
  });
}

// Lỗi hay gặp khi dựng và cài lên máy thật: Xcode nói bằng thuật ngữ, câu ở đây nói việc cần bấm.
const HINTS: [RegExp, string][] = [
  [/requires a development team|No signing certificate|No account for team|no team selected/i,
    "Mở dự án trong Xcode, chọn target, thẻ Signing & Capabilities, bật Automatically manage signing và chọn Team "
    + "(tài khoản Apple miễn phí cũng được)."],
  [/No profiles for|provisioning profile/i,
    "Chưa có hồ sơ ký cho máy này. Mở dự án trong Xcode, chọn đúng máy rồi bấm Run một lần để Xcode tự tạo."],
  [/Developer Mode/i, DEV],
  [/explicitly trusted|invalid code signature, inadequate entitlements|profile has not been/i,
    "Trên máy: Cài đặt → Cài đặt chung → VPN & Quản lý thiết bị, chọn tài khoản nhà phát triển rồi bấm Tin cậy."],
  [/not,? or could not be,? unlocked|device (?:is|was) locked|because the device was not/i,
    "Mở khóa màn hình máy rồi chạy lại."],
  [/maximum number of (?:installed )?apps/i,
    "Tài khoản Apple miễn phí chỉ cài được ba app cùng lúc: xóa bớt app thử trên máy."],
  [/unable to locate a device|was not found|not connected|timed out|disconnected/i, OFF],
];
export const deviceHint = (text: string) => HINTS.find(([re]) => re.test(text))?.[1] ?? "";
