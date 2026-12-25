// Model tự đọc lại và tự kiểm tra artifact của chính mình (chỉ chạy ở máy chủ).
// - read_artifact: bản hiện tại của một artifact trong đoạn chat (kể cả bản vừa viết trong lượt này), kèm số dòng. Lịch sử gửi cho model
//   chỉ giữ vài artifact gần nhất và tối đa 60 KB (<current_artifacts>): bộ slide lớn bị lược, model từng trả lời "không đọc được artifact".
// - check_artifact: dựng artifact trong Chromium (container chạy code, image workspace) đúng như khung xem trước (cùng trang, cùng CSP),
//   chụp từng slide / trang ở máy tính và điện thoại, đo lỗi hiển thị (chữ đè chữ, tràn khung, chữ bị cắt, ảnh không tải được, chữ quá nhỏ,
//   trang tràn ngang, lỗi script) rồi trả ảnh ghép + danh sách lỗi để model tự sửa trước khi báo xong. Script đo ở
//   rendercheck.ts; dựng một lần cho mỗi bản, dùng chung với các bước tự soát, ở rendercache.ts.
import "server-only";
import { isDeck } from "../shared/artdoc";
import type { Probe } from "../shared/designrefs";
import { getArtifactByIdent } from "./artifactstore";
import { splitArtifacts, type ArtType } from "../shared/artifacts";
import { runner } from "./coderun";
import { type Doc, renderedOf, renderOf, type Render, type Shot } from "./rendercache";
import { artState, cleanBase, type ArtVersion } from "../shared/vfs";
import { fitSummary, overflowing, TITLE_FLOOR, TYPE_RATIO } from "../shared/deckfit";
import { typeNote, viNum, weakType } from "../shared/deckfit";
import type { SlideFit } from "../shared/deckfit";
import { numberingIssues, type NumIssue } from "../shared/decknum";
import { hashOf } from "../shared/critic";
import { KEEP } from "../shared/turnfold";
import { withinAutoCheck } from "./checkbudget";

export const READ_ARTIFACT_TOOL = {
  name: "read_artifact",
  description: "Đọc bản hiện tại (mới nhất, đã áp mọi khối sửa khớp) của một artifact trong đoạn chat này, kèm số"
    + " dòng — kể cả artifact vừa viết trong lượt này hay đã bị lược khỏi lịch sử. Bản sửa mode=\"patch\" gần nhất"
    + " có khối không khớp thì kết quả có <patch_failed> nêu khối nào và chỗ gần giống nhất: chỉ gửi lại các khối"
    + " đó. Dùng trước khi sửa, khi người dùng báo lỗi, hoặc khi cần xem lại sản phẩm đã giao.",
  input_schema: {
    type: "object",
    properties: {
      identifier: { type: "string", description: "identifier của artifact (bỏ trống: artifact mới nhất)" },
      offset: { type: "number", description: "Dòng bắt đầu (từ 1), cho artifact rất dài" },
    },
  },
};

/** Số slide xem to mỗi lần gọi, và số lần xem to mỗi lượt (đủ xem hết một bộ 24 slide rồi còn dư). */
export const LOOK_SLIDES = 6;
const LOOKS = 6;
export const CHECK_ARTIFACT_TOOL = {
  name: "check_artifact",
  description: "Kiểm tra hiển thị thật của artifact (trang web, bản trình bày, ứng dụng React, SVG): Synchro dựng artifact trong Chromium đúng như khung xem trước, chụp từng slide / trang (máy tính và điện thoại) và đo lỗi: chữ đè chữ, phần tử tràn khỏi slide, thẻ hoặc màn hình, chữ bị cắt, ảnh không tải được, chữ quá nhỏ, tiêu đề rớt một chữ, tương phản thấp (WCAG), trang tràn ngang, lỗi JavaScript; với bản trình bày còn đo khung từng slide ở 1280×720 (slide nào cao / rộng hơn khung, thừa bao nhiêu px) và đánh số slide không nhất quán. Trả về ảnh ghép các slide / trang và danh sách lỗi theo vị trí. Gọi sau khi viết xong hoặc sửa artifact, sửa hết lỗi rồi kiểm tra lại trước khi báo xong.",
  input_schema: {
    type: "object",
    properties: {
      identifier: { type: "string", description: "identifier của artifact (bỏ trống: artifact mới nhất)" },
      slides: {
        type: "array", items: { type: "number" },
        description: `Xem to các slide này (đánh số từ 1, tối đa ${LOOK_SLIDES} slide mỗi lần) ở 1280×720. Bản đã kiểm`
          + " rồi thì có ngay, không dựng lại, không tính vòng. Bỏ trống: kiểm tra mọi slide, trả ảnh ghép. Ảnh ghép đã"
          + " có mọi slide: chỉ xem to slide nào còn nghi ngờ.",
      },
    },
  },
};

export const ARTCHECK_RULES = (check: boolean) => `<self_check>
Bạn chịu trách nhiệm về chất lượng sản phẩm mình giao, như một người làm nghề cẩn thận:
${check ? "- Sau khi viết hoặc sửa artifact dạng trang web, bản trình bày (slide), ứng dụng React hay SVG: gọi check_artifact, xem ảnh chụp và danh sách lỗi, sửa hết (chữ đè chữ, tràn khung, slide nào báo TRÀN trong dòng “Đo khung từng slide”, phần tử tràn khỏi slide, chữ bị cắt, ảnh hỏng, chữ quá nhỏ, tiêu đề rớt chữ, tương phản thấp, đánh số slide lệch nhau, lỗi script) rồi kiểm tra lại, tới khi sạch lỗi (tối đa 2 vòng kiểm tra - sửa) mới báo xong. Tự nhìn ảnh chụp: bố cục, căn lề, khoảng cách, độ tương phản phải chỉn chu như sản phẩm thật. check_artifact đã đo và chụp mọi slide; cần xem to thì gọi lại với slides. Không tự viết script mở trình duyệt để kiểm artifact."
    : "- Sau khi viết hoặc sửa artifact: đọc lại bằng read_artifact và tự rà bố cục (chữ đè chữ, tràn khung, chữ bị cắt, ảnh hỏng, đánh số slide báo trong <deck_numbering>) trước khi báo xong."}
- Bản sửa (mode="patch") thêm, bớt hay đổi chỗ slide: đánh số lại MỌI nhãn số (số mục "01 ·", chân trang "02 / 06", mục lục) cho cùng một dãy, không chỉ vài chỗ.
- Bố cục bền: dùng flex / grid và khoảng cách đều, không đặt chữ bằng position:absolute chồng lên nhau; slide 16:9 chừa lề, chữ dài thì giảm chữ hoặc chia slide thay vì để tràn; ảnh có kích thước và object-fit rõ ràng.
- Người dùng báo sản phẩm có lỗi: không đổ cho công cụ hay nói "không làm được". Đọc lại bằng read_artifact${check ? ", tái hiện bằng check_artifact" : ""}, tìm nguyên nhân, sửa, kiểm tra lại, rồi báo ngắn gọn đã sửa gì và đã kiểm tra thế nào.
- Không khẳng định đã xong hay đã sửa khi chưa kiểm tra. Còn điều chưa làm được thì nói rõ là gì, đã thử những cách nào, và giao bản tốt nhất có thể.
</self_check>`;

/** Slide tràn khung: chiều cao / rộng thật (scrollHeight/scrollWidth) vượt khung (clientHeight/clientWidth) quá dung sai px.
 *  Dùng chung quy tắc với PROBE (chạy trong Chromium, chỗ này để kiểm thử thuần). */
export function slideOverflows(m: { scrollH: number; clientH: number; scrollW: number; clientW: number }, tol = 4): boolean {
  return m.scrollH > m.clientH + tol || m.scrollW > m.clientW + tol;
}

type Msg = { role: string; content: unknown };
const textOf = (c: unknown) => typeof c === "string" ? c : Array.isArray(c) ? c.map((b) => (b && typeof b === "object" && "text" in b ? String((b as { text: unknown }).text ?? "") : "")).join("") : "";

/** Bản hiện tại của artifact: lịch sử đoạn chat + phần model đang viết trong lượt này; không có thì tìm trong kho artifact của tài khoản. */
export function findArtifact(o: { uid: string; conv?: string; messages: Msg[]; base?: unknown; live?: string }, ident?: string): ArtVersion | null {
  const texts = o.messages.filter((m) => m.role === "assistant" || m.role === "ai").map((m) => textOf(m.content));
  if (o.live) texts.push(o.live);
  const st = artState(texts, cleanBase(o.base));
  // Bỏ trống identifier: artifact được viết / sửa gần nhất.
  let want = (ident ?? "").trim().toLowerCase();
  if (!want) for (let i = texts.length - 1; i >= 0 && !want; i--) { const arts = splitArtifacts(texts[i]).filter((g) => g.kind === "art"); const g = arts[arts.length - 1]; if (g?.kind === "art") want = g.art.ident; }
  if (want && st.get(want)) return st.get(want)!;
  if (want && o.conv) {
    const row = getArtifactByIdent(o.uid, o.conv, want);
    const last = row?.versions[row.versions.length - 1];
    if (row && last) return { ident: row.ident, title: row.title, type: row.type, lang: row.lang, content: last.content, complete: true, v: row.versions.length };
  }
  return null;
}

const notFound = (ident?: string) => ({ content: ident ? `Không thấy artifact "${ident}" trong đoạn chat này. Kiểm tra lại identifier (đúng như thẻ <artifact identifier="…">).` : "Đoạn chat này chưa có artifact nào.", is_error: true });

export function readArtifact(a: ArtVersion | null, input: Record<string, unknown>) {
  if (!a) return notFound(typeof input.identifier === "string" ? input.identifier : undefined);
  const lines = a.content.split("\n");
  const from = Math.max(1, Math.floor(Number(input.offset) || 1));
  let out = "", n = from;
  for (; n <= lines.length && out.length < 60_000; n++) out += `${String(n).padStart(4)} | ${lines[n - 1]}\n`;
  const more = n <= lines.length ? `\n[Còn ${lines.length - n + 1} dòng: gọi lại với offset=${n}]` : "";
  // Bộ slide: báo luôn đánh số lệch nhau (đọc mã, không cần Chromium), để bản sửa mode="patch" đánh số lại một phần vẫn bị phát hiện
  // cả khi máy chủ không có check_artifact.
  const nums = a.complete && a.type === "html" && isDeck(a) ? numberingNote(numberingIssues(a.content)) : [];
  const numTag = nums.length ? `\n<deck_numbering>\nĐánh số slide không nhất quán, sửa cho cùng một dãy trước khi báo xong:\n${nums.join("\n")}\n</deck_numbering>` : "";
  // Thẻ artifact_source (không phải <artifact>): model trích lại kết quả này thì không bị hiểu nhầm thành artifact mới.
  return { content: `<artifact_source identifier="${a.ident}" type="${a.type}" title="${a.title}" version="${a.v}" lines="${lines.length}"${a.complete ? "" : ' complete="false"'}>\n${out}</artifact_source>${more}${numTag}`, is_error: false };
}

// W23-17 (Blueprint G4.5): "Kiểm tra hiển thị, sửa lỗi" tối đa 2 vòng cho mỗi artifact trong một lượt — đếm thật, không chỉ nhắc trong prompt.
// Một vòng = kiểm tra một bản mới của artifact; gọi lại trên cùng bản (vd. chụp to một slide) không tính thêm vòng.
export const MAX_CHECK_ROUNDS = 2;
const rounds = new WeakMap<object, Map<string, { n: number; last: string }>>();
const fingerprint = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return `${s.length}:${(h >>> 0).toString(36)}`; };
/** Ghi một vòng kiểm tra của artifact trong lượt `turn` (đối tượng ngữ cảnh của lượt). Trả null nếu còn được kiểm tra, hoặc lời báo đã đủ vòng. */
export function checkRoundGate(turn: object, a: ArtVersion): string | null {
  if (!a.complete) return null; // chưa viết xong: checkArtifact tự từ chối, không tính vòng
  let m = rounds.get(turn);
  if (!m) rounds.set(turn, (m = new Map()));
  const fp = fingerprint(a.content), r = m.get(a.ident);
  if (r && r.last === fp) return null;
  if (r && r.n >= MAX_CHECK_ROUNDS) return `Đã đủ ${MAX_CHECK_ROUNDS} vòng kiểm tra - sửa cho artifact "${a.ident}" trong lượt này nên không kiểm tra thêm. Báo xong cho người dùng; nếu lần kiểm tra trước còn lỗi chưa sửa được thì nói rõ là lỗi gì.`;
  m.set(a.ident, { n: (r?.n ?? 0) + 1, last: fp });
  return null;
}

// Số đo bố cục của từng bản bộ slide (theo mã băm nội dung), để hội đồng phản biện dùng lại số đo thật của check_artifact thay vì đoán từ mã nguồn.
// Trong bộ nhớ của tiến trình: mất khi khởi động lại thì phản biện tự đo lại (measureDeck).
export type DeckLayout = { at: number; fit: SlideFit[]; issues: { where: string; kind: string; detail: string }[] };
const layouts = new Map<string, DeckLayout>();
const LAYOUT_TTL = 2 * 3600_000, LAYOUT_MAX = 300;
export function rememberLayout(content: string, l: Omit<DeckLayout, "at">) {
  const k = hashOf(content) + ":" + content.length;
  layouts.delete(k); layouts.set(k, { at: Date.now(), ...l });
  for (const key of layouts.keys()) { if (layouts.size <= LAYOUT_MAX) break; layouts.delete(key); }
}
export function layoutOf(content: string): DeckLayout | null {
  const k = hashOf(content) + ":" + content.length, l = layouts.get(k);
  if (!l || Date.now() - l.at > LAYOUT_TTL) { layouts.delete(k); return null; }
  return l;
}
/** Lỗi đánh số slide dạng dòng cho model (rỗng nếu không có). */
export const numberingNote = (issues: NumIssue[]) => issues.map((x) => `- Slide ${x.slides.length > 1 ? x.slides.join(", ") : x.slides[0]}: đánh số slide không nhất quán — ${x.prompt}`);

/** Lần kiểm của model bị cắt giữa chừng (hết giờ tự kiểm): model chưa thấy kết quả nên bản này chưa tính là đã kiểm,
 *  cũng không tính một vòng; lần tự đo trước khi giao (autoDeckCheck) vẫn đo nó. */
export function forgetCheck(turn: object, a: ArtVersion) {
  const r = rounds.get(turn)?.get(a.ident);
  if (!r || r.last !== fingerprint(a.content)) return;
  r.n--;
  r.last = "";
}
/** Bản này của artifact đã được check_artifact kiểm tra trong lượt `turn` (model đã thấy kết quả). */
export function checkedInTurn(turn: object, a: ArtVersion): boolean {
  return rounds.get(turn)?.get(a.ident)?.last === fingerprint(a.content);
}

// Tự kiểm bộ slide lúc model định trả lời xong (W10 nhóm C, H1 T8): model không gọi check_artifact, hoặc gọi trên bản cũ rồi sửa tiếp,
// thì slide tràn khung 1280×720 và đánh số lệch sau bản sửa tới thẳng người dùng. Synchro tự đo bản cuối (đánh số: đọc mã, luôn có;
// khung từng slide: dựng trong Chromium khi máy chủ có workspace) và trả lời nhắc cho model sửa trước khi giao. null: không có gì phải sửa.
// Bản đã kiểm tra trong lượt thì bỏ qua (model đã thấy kết quả), không tính thêm vòng khi đã đủ MAX_CHECK_ROUNDS.
export async function autoDeckCheck(
  uid: string, turn: object, a: ArtVersion, origin: string, signal?: AbortSignal,
): Promise<string | null> {
  if (!a.complete || a.type !== "html" || !isDeck(a) || checkedInTurn(turn, a)) return null;
  const nums = numberingNote(numberingIssues(a.content));
  let fit: SlideFit[] = layoutOf(a.content)?.fit ?? [];
  // Không xét số vòng kiểm của model (checkRoundGate): đây là lần đo của Synchro, một lần mỗi lượt (deckGate), có
  // phần thời gian riêng. Model đã dùng đủ 2 vòng rồi sửa thêm thì bản sửa cuối càng cần được đo.
  if (!fit.length && runner() === "workspace") {
    // Phần ngân sách riêng (checkbudget.ts AUTO_CHECK_MS): model đã dùng hết 2 phút tự kiểm thì bản sửa cuối vẫn
    // được đo. checkArtifact tự đổi lỗi thành kết quả; lỗi ném ra chỉ làm thiếu số đo khung, phần đánh số (đọc mã)
    // vẫn báo được, và dòng log dưới đây cho biết bản giao chưa được đo.
    await withinAutoCheck(turn, signal, (s) => checkArtifact(uid, a, {}, origin, s)).catch((e) => {
      console.warn(`[artcheck] không đo được bộ slide trước khi giao: ${(e as Error).message}`);
    });
    fit = layoutOf(a.content)?.fit ?? [];
    if (!fit.length && !signal?.aborted) console.warn(`[artcheck] bộ slide "${a.ident}" v${a.v} chưa đo được khung`);
  }
  const bad = overflowing(fit), weak = weakType(fit);
  // Thứ bậc cỡ chữ yếu một mình không mở thêm lượt sửa: lượt đó là một lượt đầy đủ của cùng model, có khi trên khóa
  // API dùng chung của Synchro hay hạn mức nhỏ của tài khoản miễn phí, tốn cho việc người dùng không yêu cầu. Lỗi này
  // vẫn tới model qua check_artifact và tới người dùng qua mục phản biện, nhãn khung xem; có lượt sửa vì tràn hay
  // đánh số thì nhắc kèm.
  if (!bad.length && !nums.length) return null;
  const rows = [
    ...(bad.length ? [fitSummary(fit)] : []),
    ...(nums.length ? ["Đánh số slide không nhất quán:", ...nums] : []),
    ...(weak.length ? ["Tiêu đề không nổi hơn chữ thân:", ...typeNote(fit)] : []),
  ];
  return `Bộ slide "${a.title}" (identifier "${a.ident}", phiên bản ${a.v}):\n${rows.join("\n")}`;
}
const WEAK_FIX = "- Tiêu đề không nổi hơn chữ thân: tăng cỡ tiêu đề, rút chữ thân hoặc tách slide (bộ tự co không thu"
  + ` tiêu đề dưới ${TITLE_FLOOR}px và dưới ${viNum(TYPE_RATIO)} lần chữ thân).`;
/** Lời nhắc gửi model khi tự kiểm thấy lỗi (một lần mỗi lượt). */
export const AUTO_CHECK = (rows: string[]) => `<auto_check>
Synchro đã tự kiểm bản cuối của bộ slide trước khi giao cho người dùng và thấy lỗi:
${rows.join("\n\n")}
Người dùng không thấy tin nhắn này. Câu trả lời bạn vừa viết được giữ nguyên và giao cho họ; lần trả lời này chỉ để sửa bộ slide:
- Sửa được: trả về artifact cùng identifier, sửa đúng các slide nêu trên (bản sửa mode="patch" được; slide tràn thì rút chữ, giảm khoảng trống hoặc tách slide; đánh số thì đánh số lại MỌI nhãn số cho cùng một dãy), kèm nhiều nhất một câu cho người dùng nói đã chỉnh gì trong bộ slide. Không nhắc tới bước tự kiểm, lời nhắc này hay Synchro.
${WEAK_FIX}
- Cách hiện tại là cố ý (vd. bìa không đánh số mục): chỉ trả lời đúng ${KEEP}, không viết gì thêm.
</auto_check>`;

/** Đo bố cục bộ slide cho hội đồng phản biện: dùng số đo sẵn của check_artifact nếu có, chưa có thì dựng một lần (chỉ khi có Chromium). */
// signal: hủy cả lượt dựng (rời hàng chờ của workspace / dừng container) khi người gọi không chờ nữa.
export async function measureDeck(uid: string, a: { ident: string; title: string; content: string }, origin: string, signal?: AbortSignal): Promise<DeckLayout | null> {
  const have = layoutOf(a.content);
  if (have || runner() !== "workspace" || signal?.aborted) return have;
  const r = await checkArtifact(uid, { ident: a.ident, title: a.title, type: "html", lang: null, content: a.content, complete: true, v: 1 }, {}, origin, signal).catch(() => null);
  return r && !r.is_error ? layoutOf(a.content) : null;
}

/** Số đo thiết kế của khung đầu (artprobe.ts DESIGN_FACTS) và token đo được (TOKEN_PROBE, null khi bộ đo chưa có). */
export type DesignFacts = {
  fonts: { family: string; loaded: boolean; declared: boolean }[];
  hero: { marked: boolean; share: number; shader: boolean };
  media: number;
  content: number;
};
export type CheckResult = {
  content: string; is_error: boolean; image?: string;
  /** Slide xem to đi kèm (JPEG base64), sau ảnh chính. */
  more?: { data: string; mime: string }[];
  /** Ảnh khung đầu và khung sau đó (JPEG base64) cho bảng so với mẫu. */
  views?: string[];
  design?: { facts: DesignFacts | null; probe: Probe | null };
  issues?: { where: string; kind: string; detail: string }[];
};
const KINDS: ArtType[] = ["html", "react", "svg"];
/** Artifact dựng được trong Chromium và đã viết xong. */
export const canRender = (a: ArtVersion): a is ArtVersion & Doc => a.complete && KINDS.includes(a.type);

/** Slide model xin xem to: slides: [3, 7], hay slide: 3 như bản trước. */
export function slidesAsked(input: Record<string, unknown>): number[] {
  const xs = Array.isArray(input.slides) ? input.slides : [input.slide];
  const ns = xs.map((x) => Math.floor(Number(x))).filter((n) => n > 0);
  return [...new Set(ns)].slice(0, LOOK_SLIDES);
}
const large = (s: Shot) => ({ data: s.jpeg.toString("base64"), mime: "image/jpeg" });
const looks = new WeakMap<object, number>();
/** Xem to vài slide của bản đã dựng: lấy ngay từ bộ nhớ, không chạy gì, không tính vòng hay thời gian tự kiểm. null:
 *  bản này chưa dựng, phải kiểm như thường. */
export function lookAt(turn: object, uid: string, a: ArtVersion | null, ns: number[]): CheckResult | null {
  const r = ns.length && a && canRender(a) && isDeck(a) ? renderedOf(uid, a) : null;
  if (!r || !a) return null;
  const n = (looks.get(turn) ?? 0) + 1;
  looks.set(turn, n);
  if (n > LOOKS) {
    return { is_error: false, content: `Đã xem to ${LOOKS} lần trong lượt này. Ảnh ghép và danh sách lỗi của lần kiểm`
      + " trước vẫn đúng với bản này: sửa theo đó rồi báo xong." };
  }
  const shots = r.shots.filter((s) => ns.includes(s.slide)), names = shots.map((s) => s.slide).join(", ");
  if (!shots.length) return { is_error: true, content: `Bộ slide có ${r.slides} slide, không có slide ${ns.join(", ")}.` };
  const rows = shots.flatMap((s) => s.issues).map(issueRow);
  const fit = shots.flatMap((s) => s.fit ?? []);
  const content = `Slide ${names} của "${a.title}" (phiên bản ${a.v}) ở cỡ 1280×720, lấy từ lần kiểm trước.`
    + (fit.length ? `\n${fitSummary(fit)}` : "")
    + (rows.length ? `\nLỗi đã đo ở các slide này:\n${rows.join("\n")}` : "\nKhông đo thấy lỗi ở các slide này.");
  const [one, ...more] = shots.map(large);
  return { content, is_error: false, image: one.data, ...(more.length ? { more } : {}) };
}
const issueRow = (x: { where: string; kind: string; detail: string }) => `- ${x.where}: ${x.kind} — ${x.detail}`;

/** Dòng đầu của kết quả kiểm: đạt hay còn phải sửa mấy chỗ, ở slide nào. */
function verdict(n: number, slides: number[]): string {
  if (!n) return "ĐẠT: không đo thấy lỗi hiển thị.";
  const at = [...new Set(slides)].sort((x, y) => x - y);
  return `CẦN SỬA ${n} chỗ${at.length ? ` ở slide ${at.join(", ")}` : ""}.`;
}
export async function checkArtifact(
  uid: string, a: ArtVersion | null, input: Record<string, unknown>, origin: string, signal?: AbortSignal,
): Promise<CheckResult> {
  if (!a) return notFound(typeof input.identifier === "string" ? input.identifier : undefined);
  if (!KINDS.includes(a.type)) return { content: `Artifact "${a.ident}" là ${a.type}: check_artifact kiểm tra hiển thị trang web, bản trình bày, ứng dụng React và SVG. Với loại này, đọc lại bằng read_artifact.`, is_error: true };
  if (runner() !== "workspace") return { content: "Máy chủ này chưa có Chromium để kiểm tra hiển thị (cần dịch vụ workspace). Tự rà lại bằng read_artifact.", is_error: true };
  if (!canRender(a)) return { content: `Artifact "${a.ident}" chưa viết xong (thiếu thẻ đóng </artifact>): viết xong rồi kiểm tra.`, is_error: true };
  let r: Render;
  try {
    r = await renderOf(uid, a, { origin, signal });
  } catch (e) {
    return { content: `Chưa kiểm tra được hiển thị: ${(e as Error).message}`, is_error: true };
  }
  return { ...report(a, r, await sheetB64(r)), ...bigShots(r, slidesAsked(input)) };
}
const sheetB64 = async (r: Render) => (await r.sheet())?.toString("base64");
const bigShots = (r: Render, ns: number[]) => {
  const more = r.shots.filter((s) => ns.includes(s.slide)).map(large);
  return more.length ? { more } : {};
};
/** Kết quả kiểm dạng chữ cho model, kèm ảnh ghép. */
function report(a: ArtVersion, r: Render, image: string | undefined): CheckResult {
  const deck = isDeck(a), issues = r.shots.flatMap((s) => s.issues), fit = r.shots.flatMap((s) => s.fit ?? []);
  // Lưu số đo cho hội đồng phản biện của đúng bản này.
  if (deck) rememberLayout(a.content, { fit, issues });
  const nums = deck ? numberingIssues(a.content) : [], weak = deck ? weakType(fit) : [];
  const errors = [...new Set([...r.errors, ...r.shots.flatMap((s) => s.errors)])].slice(0, 12);
  const at = (x: { where: string }) => Number(/^Slide (\d+)/.exec(x.where)?.[1] ?? 0);
  // Slide tràn mà không đo được phần tử nào thò ra (bộ tự co báo không vừa) vẫn là một chỗ phải sửa.
  const over = overflowing(fit).map((f) => f.slide).filter((n) => !issues.some((x) => at(x) === n));
  const where = [...issues.map(at), ...over, ...nums.flatMap((x) => x.slides), ...weak.map((f) => f.slide)];
  const count = issues.length + over.length + nums.length + weak.length + errors.length;
  const head = deck ? `Bản trình bày "${a.title}" (phiên bản ${a.v}): ${r.slides} slide, dựng ở 1280×720.${fit.length ? `\n${fitSummary(fit)}` : ""}` : `"${a.title}" (phiên bản ${a.v}) dựng ở ${r.views.join(" và ")}.`;
  const all = [...issues.map(issueRow), ...numberingNote(nums), ...(deck ? typeNote(fit) : [])];
  const list = all.length ? `\nLỗi hiển thị cần sửa (${all.length}):\n${all.join("\n")}` : "\nKhông đo thấy lỗi (chữ đè, tràn, cắt, ảnh hỏng, chữ quá nhỏ, tiêu đề rớt chữ, tương phản, đánh số slide).";
  const errs = errors.length ? `\nLỗi khi chạy trang:\n${errors.map((e) => `- ${e}`).join("\n")}` : "";
  const late = r.missing.length ? "\nChưa tải kịp lúc kiểm (mạng chậm hoặc địa chỉ hỏng), xem lại địa chỉ:\n"
    + r.missing.slice(0, 8).map((x) => `- ${x.slice(0, 160)}`).join("\n") : "";
  const tail = "\nẢnh ghép đi kèm: tự xem thêm bố cục, căn lề, khoảng cách, độ tương phản và chỗ nào trông chưa chỉn chu."
    + (deck ? " Cần xem to thì gọi lại với slides, không tự viết script mở trình duyệt." : "");
  return {
    content: `${verdict(count, where.filter(Boolean))}\n${head}${list}${errs}${late}${tail}`, is_error: false, issues,
    ...(image ? { image } : {}), views: r.first.map((b) => b.toString("base64")), ...(r.design ? { design: r.design } : {}),
  };
}
