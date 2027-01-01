// Các gói ElevenLabs từ thấp đến cao, và tên để hiện.
const TIERS = ["free", "starter", "creator", "pro", "scale", "business", "enterprise"];
export const TIER_NAME: Record<string, string> = { free: "Free", starter: "Starter", creator: "Creator", pro: "Pro",
  scale: "Scale", business: "Business", enterprise: "Enterprise" };
/** Thứ tự của gói. Gói chưa biết tên (gói mới, dùng thử): coi như gói trả phí phổ thông. */
export const tierRank = (t: string | undefined): number => {
  const s = (t ?? "").toLowerCase();
  if (s.includes("enterprise")) return 6;
  if (s.includes("business")) return 5;
  const i = TIERS.indexOf(s);
  return i >= 0 ? i : 2;
};
export const tierName = (t: string | undefined): string =>
  !t || t === "unknown" ? "Chưa rõ gói" : TIER_NAME[t] ?? t.charAt(0).toUpperCase() + t.slice(1);
