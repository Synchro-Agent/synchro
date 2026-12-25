// Có nên chia lượt này cho cả nhóm Orchestra không. Đây là hành vi mặc định của mọi lượt Tự động, nên quyết định phải
// rẻ: chỉ luật trên chữ và bộ định tuyến sẵn có (router.ts), không gọi model nào. Câu đơn giản ("2+2 bằng mấy", một câu
// dịch, câu trả lời ngắn) đi đúng đường cũ, không chậm thêm và không tốn thêm token. Chỉ chia khi việc tự nó có nhiều
// nhánh: tra cứu + viết, lấy số liệu + phân tích, nhiều phần việc liệt kê, so sánh nhiều đối tượng rồi viết kết luận,
// code nhiều phần, việc dài của Autopilot.
import "server-only";
import {
  difficulty, fold, isCrisis, isFollowUp, needsNoTools, splitAsk, taskOf, wantsImage, type RouteInput,
} from "../router";

// So khớp trên chữ đã bỏ dấu (fold) để người dùng gõ không dấu vẫn nhận ra. Vì vậy tránh từ mà khi bỏ dấu trùng với từ
// thông dụng khác ("dựng" thành "dung" như "dùng", "lập" thành "lap" như "lặp"): dùng cụm dài hơn.
const F = (s: string) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${s})(?![\\p{L}\\p{N}])`, "iu");
// Nhánh tìm hiểu / lấy dữ liệu: chỉ động từ tìm hiểu rõ ràng. Danh từ chung ("dữ liệu", "nguồn", "số liệu", "thị
// trường", "data", "API") có ở rất nhiều câu viết code hay viết bài một lần ("hàm đọc dữ liệu từ CSV"), coi là nhánh
// tìm hiểu thì lượt đơn giản cũng phải chờ trưởng nhóm lập kế hoạch.
const RESEARCH = F([
  "tim hieu|nghien cuu|khao sat|tra cuu|thu thap|tong hop thong tin|so sanh|doi chieu",
  "tim (?:kiem )?(?:so lieu|thong tin|nguon)",
  "research|investigate|look up|gather|compare|comparison|survey|benchmark|find (?:data|statistics|sources)",
].join("|"));
// Nhánh tạo ra sản phẩm.
const PRODUCE = F([
  "viet|soan|lap ke hoach|lap bang|xay dung|thiet ke|dung trang|bao cao|slide|thuyet trinh|ke hoach|de xuat|bai viet",
  "tai lieu|trang web",
  "write|draft|build|create|design|prepare|report|deck|presentation|plan|proposal|article|blog post|website|document",
].join("|"));
// Nhánh kiểm tra.
const CHECK = F("kiem tra|ra soat|kiem chung|soat loi|fact[ -]?check|verify|double[ -]?check|proofread|review lai");
// Nối các phần việc: "rồi", "sau đó", "kèm", "then"…
const JOIN = new RegExp(`(?<![\\p{L}\\p{N}])(?:${[
  "roi|sau do|tiep theo|cuoi cung|dong thoi|kem theo|ngoai ra",
  "then|after that|finally|and also|as well as|plus",
].join("|")})(?![\\p{L}\\p{N}])`, "giu");
const LIST = /^\s*(?:[-*•]|\d+[.)])\s+\S/gm;
// Code nhiều phần: nhiều tệp, frontend + backend, kèm kiểm thử / tài liệu.
const CODE_PARTS = F([
  "nhieu tep|nhieu file|frontend|backend|api|giao dien|database|co so du lieu|kiem thu|unit tests?|tests|tai lieu",
  "readme|migration|multi[- ]file",
].join("|"));
// Chỗ tách các đối tượng trong "so sánh A, B và C".
const ITEM_SEP = /,|;|(?<![\p{L}\p{N}])(?:va|voi|hoac|and|or|vs\.?|versus)(?![\p{L}\p{N}])/u;
const CODE_TASKS = new Set(["code", "build", "debug"]);
// Tín hiệu đủ mạnh để chia một mình. "research+produce" chỉ mạnh ở việc không phải code hay viết một lần (xem dưới).
const STRONG = new Set(["research+produce", "code-parts"]);

// "So sánh A, B và C": từ ba đối tượng trở lên.
const COMPARE = /(?<![\p{L}\p{N}])(?:so sanh|compare)(?![\p{L}\p{N}])([^.?!\n]{0,160})/iu;

// Sản phẩm về một chủ đề có thật ("làm slide về cuộc đời Marie Curie"): câu ngắn, một động từ, nhưng việc thật có ba
// phần chạy được cùng lúc: dữ kiện có nguồn, ảnh có giấy phép, và thiết kế + viết. Luật dưới đây chỉ nhận khi đủ cả ba
// dấu hiệu: xin làm sản phẩm, có chủ đề, chủ đề là thứ ngoài đời. Không chắc thì không chia.
const DECK = "slides?|bai thuyet trinh|bai trinh bay|powerpoint|pptx?|presentations?|(?:pitch |slide )?decks?";
const DOCUMENT = "bao cao|tai lieu|cam nang|reports?|documents?|white ?papers?|handbooks?";
const SITE = "trang web|website|web ?page|web ?site|trang gioi thieu|landing page|trang thong tin";
const PRODUCT = `(?:${DECK}|${DOCUMENT}|${SITE})`;
const MAKE = "lam|tao|viet|soan|thiet ke|dung|xay dung|chuan bi|lap|len|can|muon|make|create|build|write|design|prepare"
  + "|draft|generate|put together|produce|need|want|would like|d like|give me|get me|cho (?:minh|toi|em|anh|chi)";
const WORD = "(?![\\p{L}\\p{N}])", START = "(?<![\\p{L}\\p{N}])";
// Động từ rồi tới sản phẩm trong cùng một câu, hoặc sản phẩm đứng ngay đầu câu ("slide về…", "10 slide về…").
const MAKES = new RegExp(`${START}(?:${MAKE})${WORD}[^.?!\\n]{0,60}?${START}${PRODUCT}${WORD}`
  + `|^\\W*(?:(?:mot|bo|cai|a|an|the|\\d+)\\s+){0,3}${PRODUCT}${WORD}`, "iu");
// Chủ đề đứng sau sản phẩm: "… về X", "… giới thiệu X", "… chủ đề: X", "… on X".
const ABOUT = new RegExp(`${START}${PRODUCT}${WORD}[^.?!\\n]{0,60}?${START}(?:ve|gioi thieu|noi ve|trinh bay|phan tich`
  + `|chu de|de tai|about|on|covering|introducing|exploring|explaining|of|topic)(?:\\s*:)?\\s+(\\S[^\\n]{2,})`, "iu");
// Không có chữ nối: "bộ slide Marie Curie", "slide thuyết trình lịch sử Việt Nam".
const BARE = new RegExp(`${START}(?:${DECK})(?:\\s+(?:thuyet trinh|trinh bay|bai giang|\\d+\\s+(?:trang|slides?)))*`
  + "\\s+(\\S[^\\n]{3,})", "iu");
const TOPIC = F([
  "cuoc doi|tieu su|su nghiep|lich su|nguon goc|trieu dai|chien tranh|chien dich|cach mang|khang chien|di san|van hoa",
  "am thuc|le hoi|kien truc|hoi hoa|van hoc|am nhac|ton giao|du lich|danh lam|thang canh|pho co|vuon quoc gia",
  "bien doi khi hau|moi truong|nang luong|dien mat troi|dien gio|o nhiem|he sinh thai|dai duong|dong vat|loai vat",
  "vu tru|he mat troi|hanh tinh|mat trang|thien van|sinh hoc|vat ly|hoa hoc|y hoc|vac ?xin|vaccine|dich benh|benh",
  "thi truong|kinh te|nganh|cong nghiep|xuat khau|nhap khau|lam phat|dan so|do thi hoa|giao thong|nong nghiep|giao duc",
  "the chien|quang hop|the ky|thoi ky|giai doan|dan toc|tac gia|tac pham|danh nhan|nhan vat|bai giang",
  "hoc sinh|lop \\d+",
  // Gõ không dấu, không hoa thì tên nơi chốn không còn nhận ra là tên riêng.
  "viet nam|ha noi|sai gon|ho chi minh|bac ho|hue|da nang|hoi an|ha long|da lat|sa pa|phu quoc|nhat ban|han quoc",
  "trung quoc|thai lan|an do|chau (?:a|au|phi|my)|nuoc (?:my|anh|phap|duc|nga|uc)|singapore|japan|korea|vietnam",
  "tri tue nhan tao|chuyen doi so|ban dan|xe dien|xu huong|thuc trang|tinh hinh|tac dong|anh huong|nguyen nhan",
  "life|biography|history|origins?|dynasty|war|revolution|heritage|culture|cuisine|architecture|art|literature|music",
  "religion|tourism|climate|environment|energy|solar|pollution|ecosystems?|oceans?|animals?|species|wildlife|space",
  "planets?|astronomy|biology|physics|chemistry|medicine|vaccines?|diseases?|market|economy|industry|trade|inflation",
  "population|agriculture|education|artificial intelligence|semiconductors?|electric vehicles?|trends?|impact|causes?",
].join("|"));
// Hỏi cách làm, hay chỉ xin một mẩu nhỏ, một công cụ cho bộ slide: không phải làm ra sản phẩm.
const ASIDE = new RegExp("^\\W*(?:cach|lam (?:sao|the nao)|huong dan|how|what|why|which|tai sao|vi sao|co nen|mo lai)"
  + `${WORD}|${START}(?:viet|tao|lam|soan|dat|write|make|create|build)\\s+(?:(?:mot|a|an|the|cho)\\s+)?(?:caption`
  + "|tieu de|ten|loi (?:thoai|noi|dan|binh)|kich ban|ghi chu|bai dang|email|mail|thu|code|ham|script|app|ung dung"
  + "|tool|cong cu|speaker notes?|titles?|captions?|emails?|functions?|outlines?|dan y|doan|cau|phan"
  + "|introductions?|paragraphs?|ideas?|y tuong|anh|hinh|images?|pictures?|photos?|poster|logo|covers?|icon)"
  + `${WORD}|${START}(?:nen lam|(?:chu de|de tai) (?:gi|nao))${WORD}`, "iu");
// Sửa, dịch, tóm tắt, nhận xét thứ đã có: không phải việc làm mới.
const REWORK = new RegExp("^\\W*(?:(?:hay|giup|gium|ho|cho|minh|toi|em|ban|lam on|nho|vui long|please|can you|could you"
  + "|help me)[\\s,]+)*(?:sua|chinh|doi|them|xoa|bo(?! (?:\\d+ )?(?:slide|bai|power))|thay|cap nhat|rut gon|dich|tom tat|kiem tra|nhan xet|gop y|cham"
  + "|danh gia|chuyen|noi dung|translate|edit|fix|change|update|shorten|summari[sz]e|review|proofread|convert|remove"
  + `|add|replace|improve|polish|rewrite|restyle|explain|giai thich)${WORD}`, "iu");
// "Bộ slide" và "bỏ slide" chỉ khác nhau ở dấu.
const DROP = /^.{0,24}(?<!\p{L})bỏ (?:\d+ )?(?:slide|bài)/iu;
const POINTS = new RegExp([
  `${START}${PRODUCT}\\s+(?:nay|do|tren|vua roi|cu|truoc|so \\d+)${WORD}`,
  `${START}(?:this|that|these|those|my|our)\\s+(?:existing\\s+|current\\s+)?${PRODUCT}${WORD}`,
  // "slide 3" là chỉ một slide đã có; "slide 10 trang" là số trang của bộ slide mới.
  `${START}(?:slide|trang|page)\\s+\\d+${WORD}(?!\\s*(?:(?:-|den|toi|to)\\s*\\d+)?\\s*(?:trang|slides?|pages?)${WORD})`,
  `${START}(?:o tren|ben tren|hom qua|hom truoc|vua nay|luc nay|above|earlier|yesterday)${WORD}`,
].join("|"), "iu");
// Người dùng đưa sẵn nội dung: model chỉ trình bày lại, không cần ai đi tìm.
const GIVEN = F([
  "duoi day|sau day|noi dung (?:sau|nay|tren|kem)|dan y (?:sau|nay|kem)",
  "so lieu (?:sau|nay|kem)|du lieu (?:sau|nay|kem)",
  "van ban (?:sau|nay)|bai (?:sau|nay)|tep (?:nay|kem|dinh kem)|file (?:nay|kem|dinh kem)|dinh kem",
  "the following|below|attached|this (?:text|content|outline|data|file|article|document|pdf)|from my notes",
].join("|"));
// Chuyện của riêng người dùng, hay chủ đề bịa: không có gì để tra trên web.
const OWN = F([
  "(?:cong ty|cua hang|quan|tiem|shop|startup|nhom|doi|du an|san pham|phong ban|team|lop|truong|gia dinh)"
    + " (?:cua )?(?:toi|minh|em|chung toi|chung minh|chung em|tui|nha)",
  "cua (?:toi|minh|em|chung toi|chung minh|chung em|tui)|ban than|(?:cong viec|tien do|tong ket|ket qua) (?:tuan|thang"
    + "|quy|nam|ngay)|bao cao (?:tuan|thang|ngay|cong viec|tien do|thuc tap)|portfolio|ca nhan|dam cuoi|sinh nhat",
  "(?:my|our) (?:own )?(?:company|startup|business|shop|store|team|products?|projects?|restaurant|cafe|app|brand|class"
    + "|school|family|wedding|work|progress|week|month|quarter|self|services?|bakery|studio|agency)",
  "about (?:me|myself|us)|weekly report|monthly report|status report",
  "ke hoach|chien luoc|de xuat|y tuong|quy trinh|noi quy|dao tao noi bo|onboarding|roadmap|strategy|plans?|proposal",
].join("|"));
const MADE_UP = F([
  "hu cau|tuong tuong|gia tuong|gia lap|bia ra|tu bia|khong co that|du lieu mau|noi dung mau|vi du minh hoa|lorem",
  "bao cao mau|slide mau|website mau|trang web mau|mau (?:bao cao|slide|website|trang web|tai lieu)|demo",
  "fictional|fictitious|imaginary|made[- ]up|invented|fake|dummy|placeholder|sample|template|hypothetical",
].join("|"));
// Bỏ dấu thì trùng chữ thường gặp ("giả định" / "gia đình"): chỉ xét khi người dùng gõ có dấu.
const MADE_UP_VI = /giả định|(?<!\p{L})mẫu(?!\p{L})/iu;
// Trang web có chức năng là việc lập trình, không phải trang giới thiệu một chủ đề.
const APPLIKE = F([
  "ung dung|app|web ?app|dashboard|game|tro choi|may tinh|calculator|to-?do|cong cu|tool|script|api|backend|frontend",
  "component|react|vue|next|dang nhap|login|gio hang|ban hang|thanh toan|dat (?:ban|phong|lich|hang)|quan ly|chatbot",
  "extension|checkout|cart|e-?commerce|booking|crud|database|tracker|quiz",
].join("|"));
const SITE_RE = F(SITE), DECK_RE = F(DECK);
// "giới thiệu về X", "of 10 slides on X": chữ nối còn sót trước chủ đề.
const PAGES = /\s+(?:voi|gom|khoang|dai|co|with|in|of)\s+(?:khoang\s+|about\s+)?\d+\s*(?:trang|slides?|pages?).*$/;
const LEAD_IN = /^(?:(?:\d+\s+)?(?:slides?|pages?|trang)\s+)?(?:ve|about|on)\s+/;
/** Tên riêng trong phần chủ đề ("Marie Curie", "Hội An"), hoặc năm. */
const PROPER = /(?:^|\s)["“]?\p{Lu}[\p{L}\p{N}]+/u;
const YEAR = /(?<!\d)(?:1\d{3}|20\d{2})(?!\d)/;
// Dàn ý, ghi chú dài người dùng tự viết: phần nội dung đã có, thứ còn thiếu (nếu có) thì model tự tìm.
const GIVEN_MAX = 300, BRIEF_MAX = 1500;

/**
 * Bộ slide, báo cáo, trang web, tài liệu về một chủ đề có thật, cần dữ kiện hay ảnh từ bên ngoài. Chủ đề có thật nhận
 * qua tên riêng, năm, hay loại chủ đề (lịch sử, thị trường, khí hậu…), so trên chữ đã bỏ dấu nên gõ không dấu cũng
 * nhận.
 */
export const needsMaterial = (q: RouteInput) => !!subjectOf(q);
/** Chủ đề của sản phẩm (đúng chữ người dùng gõ); rỗng khi lượt không cần nhóm chuẩn bị chất liệu. */
export function subjectOf(q: RouteInput): string {
  if (q.docChars || q.files || q.images || q.attachments) return "";
  const a = splitAsk(q.text);
  if (a.content >= GIVEN_MAX || a.code || a.trace || a.ins.length > BRIEF_MAX) return "";
  const ins = fold(a.ins).toLowerCase();
  if (difficulty(q).score < 3 || !MAKES.test(ins)) return "";
  if ([ASIDE, REWORK, POINTS, GIVEN, OWN, MADE_UP].some((re) => re.test(ins)) || MADE_UP_VI.test(a.ins)
    || DROP.test(a.ins)) return "";
  if (SITE_RE.test(ins) && APPLIKE.test(ins)) return "";
  const about = ABOUT.exec(ins), subject = (about ?? BARE.exec(ins))?.[1].replace(LEAD_IN, "").replace(PAGES, "");
  if (!subject) return "";
  // Bỏ dấu không đổi số ký tự của chữ dựng sẵn (NFC): cắt đúng phần chủ đề ở bản còn dấu, còn chữ hoa.
  const said = a.ins.normalize("NFC").slice(ins.indexOf(subject), ins.indexOf(subject) + subject.length);
  // Bộ slide "về X" mà không phải chuyện riêng hay chủ đề bịa (đã loại ở trên) thì gần như luôn cần dữ kiện và ảnh:
  // không đòi X nằm trong danh sách ("cá voi xanh", "black holes"). Báo cáo, trang web thì vẫn đòi.
  const deck = !!about && DECK_RE.test(about[0].slice(0, -about[1].length)) && /\S\s+\S/.test(subject);
  if (!deck && !TOPIC.test(subject) && !YEAR.test(subject) && !PROPER.test(said)) return "";
  // Phần sau dấu phẩy, dấu chấm là yêu cầu về hình thức ("…, có ảnh các tác phẩm"), không thuộc chủ đề.
  return said.split(/[,.;:!?\n(]/)[0].trim().slice(0, 120) || said.trim().slice(0, 120);
}

/** Loại việc tự nó chỉ có một nhánh (trả lời một lần là xong). */
const ONE_SHOT = new Set(["chat", "qa", "language", "translate", "vision", "lookup", "summarize"]);

/** material: chia theo kế hoạch cố định của Synchro (material.ts), trưởng nhóm bắt đầu ngay, không chờ lập kế hoạch. */
export type Split = { split: boolean; branches: string[]; material?: boolean };
const NO: Split = { split: false, branches: [] };

/**
 * pool: số model dùng được (một model thì chia cũng không có ai khác nhận); autopilot: lượt của việc tự động chạy theo
 * lịch (không ai ngồi chờ, việc thường dài, nhiều bước). Lượt studio (thiết kế, slide, tài liệu) chia như mọi lượt:
 * thành viên chỉ chuẩn bị chất liệu, trưởng nhóm tạo sản phẩm (engine.ts STUDIO_PLAN). Lượt có ảnh chia như mọi
 * lượt khi chữ của yêu cầu tự có nhiều nhánh: chỉ trưởng nhóm thấy ảnh (nó phải đọc được ảnh, assign.ts pickTeam) và
 * làm phần cần ảnh lúc viết câu trả lời cuối; thành viên chỉ nhận các nhánh không cần ảnh (engine.ts IMAGE_PLAN).
 * material: nơi chạy cho phép nhóm chuẩn bị chất liệu chạy song song (khung chat có người chờ, được tìm web).
 */
export function shouldSplit(
  q: RouteInput, o: { pool: number; autopilot?: boolean; material?: boolean },
): Split {
  if (o.pool < 2 || q.answeredAsk) return NO;
  if (needsNoTools(q) || isFollowUp(q) || isCrisis(q.text)) return NO;
  // Xét trước mốc độ dài: "Làm slide về cuộc đời Marie Curie" chỉ 34 ký tự mà là việc dài nhất người dùng hay nhờ.
  if (o.material && !o.autopilot && needsMaterial(q)) return { split: true, branches: ["material"], material: true };
  // Sau luật trên: "tạo bài thuyết trình về lịch sử điện ảnh" có đủ chữ "tạo … ảnh" mà không phải xin vẽ ảnh.
  if (wantsImage(q.text)) return NO;
  const a = splitAsk(q.text);
  const ins = fold(a.ins).toLowerCase();
  if (ins.length < 40) return NO;
  const { score } = difficulty(q);
  const task = taskOf(q);
  const steps = (ins.match(JOIN)?.length ?? 0) + (a.ins.match(LIST)?.length ?? 0);
  if (score < 2 && !(o.autopilot && steps >= 1)) return NO;
  if (ONE_SHOT.has(task) && steps < 2) return NO;
  const why: string[] = [];
  const research = RESEARCH.test(ins), produce = PRODUCE.test(ins), check = CHECK.test(ins);
  // Code, viết một bài: tìm hiểu + viết thường vẫn là một việc một model làm xong ("tra cú pháp rồi viết hàm"), nên
  // chỉ là tín hiệu nhẹ. Việc viết có bước nối rõ ràng ("tìm hiểu… rồi viết báo cáo") thì mạnh; code luôn cần thêm
  // tín hiệu khác (nhiều phần code, nhiều bước, kiểm tra).
  // Lượt studio được bộ định tuyến xếp là "build" (dựng sản phẩm) dù không phải viết code: tìm hiểu + soạn ở đó là hai
  // nhánh thật như mọi việc viết.
  const coding = CODE_TASKS.has(task) && !q.studio;
  if (research && produce) {
    const light = coding || (task === "write" && steps < 1);
    why.push(light ? "research+produce:light" : "research+produce");
  }
  if (check && (produce || research)) why.push("check");
  if (steps >= 2) why.push(`steps:${steps}`);
  const cmp = COMPARE.exec(ins)?.[1] ?? "";
  const items = cmp ? cmp.split(ITEM_SEP).filter((x) => x.trim()).length : 0;
  if (items >= 3) why.push(`compare:${items}`);
  if (coding && score >= 4 && CODE_PARTS.test(ins)) why.push("code-parts");
  // Autopilot không tự là một tín hiệu: việc chạy theo lịch mỗi giờ / mỗi ngày mà chia thì mỗi lần chạy tốn lượt gói
  // và khóa chung gấp mấy lần, không ai ngồi chờ để thấy lợi. Nó chỉ nới ngưỡng độ khó ở trên; vẫn cần hai tín hiệu
  // độc lập như mọi lượt.
  // Một tín hiệu nhẹ thôi (chỉ có "kiểm tra", hay chỉ có hai bước nối) chưa đủ: cần hai tín hiệu, hoặc một tín hiệu
  // mạnh.
  const strong = steps >= 3 || why.some((w) => STRONG.has(w));
  return strong || why.length >= 2 ? { split: true, branches: why } : NO;
}

/**
 * Hạng trưởng nhóm cần cho lượt này (assign.ts pickTeam), quyết trước khi lập kế hoạch: trưởng nhóm viết cả kế hoạch
 * lẫn câu trả lời cuối nên phải biết ngay từ đầu, và hạng đó cũng là trần của cả nhóm. Việc khó (từ 3 điểm, đúng mốc
 * "khó" của bộ định tuyến) thì hạng mạnh nhất: trưởng nhóm chỉ tốn vài lời gọi, đáng hơn nhiều so với để model đó
 * làm nhân viên cho cả những việc nhỏ. Việc vừa thì hạng mạnh. Việc chạy theo lịch lặp lại nhiều lần, không ai chờ:
 * chỉ việc rất khó mới lấy hạn mức của hạng mạnh nhất.
 */
export const leadLevel = (q: RouteInput, autopilot = false): 2 | 3 =>
  (difficulty(q).score >= (autopilot ? 5 : 3) ? 3 : 2);

/**
 * Orchestra là cách Synchro trả lời ở mọi lượt có câu trả lời cho người dùng: mọi đoạn chat (thường, dự án, ẩn danh,
 * studio), Synchro Code không có workspace, cuộc gọi giọng nói, Autopilot, chọn tay model hay Tự động. Chỉ bỏ qua lời
 * gọi không phải câu trả lời: AI bên trong artifact (window.synchro.complete) và bàn trộn ngữ cảnh (chỉ ước lượng).
 * Có chia hay không vẫn do shouldSplit quyết: câu đơn giản chạy đúng một model như trước.
 */
export const orchOk = (body: Record<string, unknown>) => body.feature !== "artifact" && body.estimate !== true;
