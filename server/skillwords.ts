import "server-only";
// Bảng khái niệm thứ hai của việc tự chọn skill: việc thường ngày ở văn phòng, cửa hàng, trường học, ở nhà và khi viết
// mã. skillroute.ts dùng để gợi ý skill cho lượt chat, claudedir.ts dùng để tìm trong danh mục, nên hai nơi hiểu cùng
// một câu như nhau. Dạng mỗi dòng: [cụm người dùng hay viết, đã bỏ dấu] → [từ khóa trong tên và mô tả skill, từ đầu là
// nghĩa chính]; dấu true: khái niệm về hình thức, tính nhẹ khi câu đã nói rõ lĩnh vực.
// Bỏ dấu làm từ ngắn trùng nghĩa khác ("vay" là vậy, váy, vay): chỉ ghi cụm đủ dài, hoặc thêm từ đó vào AMBIGUOUS.
export type Concept = [string[], string[], true?];

const OFFICE: Concept[] = [
  [["tinh luong", "tien luong", "bang luong", "tra luong", "phieu luong", "luong nhan vien", "luong thang",
    "payroll", "payslip", "payslips"], ["payroll", "payslips", "salary", "compensation"]],
  [["cham cong", "bang cong", "gio lam", "ca lam", "chia ca", "xep ca", "timesheet", "attendance", "shift",
    "shifts"], ["timesheet", "schedule", "timesheets", "scheduling", "attendance", "shift"]],
  [["len lich", "dat lich", "lich hen", "lich hop", "lich lam viec", "sap lich", "xep lich", "lich dang",
    "nhac lich", "thoi khoa bieu", "thoi gian bieu", "calendar", "schedule", "scheduling", "reminder",
    "reminders"], ["schedule", "calendar", "scheduling", "scheduler", "planner"]],
  [["cuoc hop", "buoi hop", "bien ban hop", "hop nhom", "meeting", "meetings", "standup", "agenda"],
    ["meeting", "meetings", "notes", "recap", "minutes", "agenda"]],
  [["viet don", "soan don", "lam don", "don xin", "viet thu", "soan thu", "la thu", "buc thu", "thu cam on",
    "thu ngo", "thu gioi thieu", "letter", "letters"], ["letter", "letters", "email", "correspondence", "writing"]],
  [["thoi viec", "nghi viec", "xin nghi viec", "resign", "resignation"],
    ["resignation", "letter", "email", "career", "offboarding"]],
  [["nghi phep", "nghi hoc", "nghi thai san", "leave request", "day off"],
    ["leave", "email", "letter", "employee"]],
  [["viet mail", "soan mail", "viet email", "soan email", "tra loi email", "tra loi mail", "gui mail", "email",
    "mail", "cold email"], ["email", "emails", "inbox", "outreach"]],
  [["thiep moi", "thiep cuoi", "thiep chuc", "thiep sinh nhat", "tam thiep", "lam thiep", "thu moi", "giay moi",
    "loi moi", "invitation", "invitations", "invite", "greeting card", "birthday card"],
    ["invitation", "invite", "event", "card", "design"]],
  [["loi chuc", "chuc mung", "bai phat bieu", "phat bieu", "greeting", "greetings", "toast", "wedding speech"],
    ["greeting", "speech", "message", "writing", "copywriting"]],
  [["phien am", "ghi am", "go bang", "boc bang", "thanh van ban", "chep loi", "transcribe", "transcription",
    "transcript", "recording", "speech to text"],
    ["transcribe", "transcription", "transcript", "transcripts", "audio"]],
  [["chinh ta", "ngu phap", "soat loi", "sua cau", "sua van", "hieu dinh", "doc soat", "proofread",
    "proofreading", "grammar", "spelling", "typo", "typos"],
    ["proofread", "grammar", "proofreading", "copyediting", "editing", "edit"]],
  [["tom tat", "tong ket", "tong hop", "tom luoc", "rut gon", "y chinh", "summarize", "summarise", "summary",
    "tldr", "key points"], ["summarize", "summary", "summarizing", "summarizer", "recap"], true],
  [["pdf", "gop pdf", "tach pdf", "nen pdf"], ["pdf", "document", "documents"]],
  [["file word", "tep word", "docx", "word document"], ["docx", "word", "document", "documents"]],
  [["excel", "xlsx", "google sheet", "google sheets", "csv", "bang tinh", "bang theo doi", "bang so lieu",
    "spreadsheet", "spreadsheets"], ["spreadsheet", "excel", "xlsx", "csv", "sheets"]],
  [["quet hoa don", "chup hoa don", "bien lai", "chung tu", "nhan dang chu", "scan", "ocr", "receipt", "receipts"],
    ["receipts", "receipt", "ocr", "extract", "invoice"]],
  [["khao sat", "bieu mau", "bang hoi", "phieu hoi", "mau dang ky", "thu thap y kien", "survey", "surveys",
    "questionnaire", "form", "forms"], ["survey", "form", "forms", "questionnaire", "surveys", "feedback"]],
  [["so do", "luu do", "so do tu duy", "mindmap", "mind map", "diagram", "diagrams", "flowchart", "flow chart",
    "org chart"], ["diagram", "flowchart", "diagrams", "mermaid", "flow"]],
  [["ke hoach", "len ke hoach", "lap ke hoach"], ["plan", "planning", "roadmap"], true],
  [["quy trinh", "cac buoc lam", "danh sach kiem tra", "danh sach viec", "sop", "runbook", "procedure",
    "checklist"], ["sop", "process", "runbook", "checklist", "procedure", "workflow"], true],
  [["y tuong", "dong nao", "brainstorm", "brainstorming", "ideas", "ideate"],
    ["brainstorm", "brainstorming", "ideas", "ideation"]],
  [["so sanh", "doi chieu", "uu nhuoc diem", "nen chon", "quyet dinh", "can nhac", "compare", "comparison",
    "versus", "pros and cons"], ["compare", "comparison", "comparing", "evaluation", "decision"], true],
  [["dich", "ban dich", "dich thuat", "phien dich", "sang tieng", "translate", "translation", "localize",
    "localization"], ["translate", "translation", "translating", "translator", "localization", "multilingual"]],
  [["quan ly thoi gian", "thoi quen", "viec can lam", "to do list", "todo", "productivity", "habit", "habits"],
    ["productivity", "todo", "tasks", "planner", "daily", "habit"]],
  [["danh gia nhan vien", "danh gia hieu suat", "kpi", "performance review", "one on one"],
    ["performance", "review", "employee", "feedback", "kpi"]],
  [["tra loi thu", "thu tra loi", "cau tra loi cho", "hoi am", "reply to", "draft a reply", "respond to"],
    ["reply", "response", "email", "draft"]],
  [["tien do", "ben lien quan", "cap nhat tinh hinh", "bao cao tuan", "bao cao thang", "bao cao khach hang",
    "status update", "status report", "weekly report", "stakeholder", "stakeholders", "client report"],
    ["status", "update", "report", "stakeholder", "progress", "weekly"]],
  [["bang dieu khien", "theo doi du an", "tien do du an", "quan ly du an", "ke hoach du an", "project plan",
    "timeline", "milestones"], ["project", "tracker", "planning", "status", "roadmap"]],
  [["nhan vien moi", "tiep nhan", "khach hang moi", "onboard", "onboarding"], ["onboarding", "onboard", "welcome"]],
];

const BUSINESS: Concept[] = [
  [["ke hoach kinh doanh", "mo hinh kinh doanh", "khoi nghiep", "startup", "business plan", "business model",
    "swot", "okr", "okrs"], ["business", "strategy", "startup", "okrs", "canvas"]],
  [["dat ten", "ten thuong hieu", "ten cua hang", "ten mien", "khau hieu", "slogan", "tagline", "naming",
    "brand name", "domain name"], ["naming", "name", "brand", "domain", "tagline"]],
  [["mo ta san pham", "gian hang", "dang ban", "lazada", "tiki", "product description", "product listing",
    "listing", "listings"], ["listing", "product", "listings", "catalog", "copywriting", "ecommerce"]],
  [["bai dang", "dang bai", "caption", "facebook", "instagram", "linkedin", "zalo", "threads", "social post",
    "hashtag", "hashtags"], ["social", "post", "content", "posts", "caption"]],
  [["viet blog", "bai viet", "viet bai", "blog", "article", "blog post"],
    ["blog", "article", "writing", "content"], true],
  [["tu khoa", "cum tu khoa", "keyword", "keywords"], ["keyword", "keywords", "seo", "clustering"]],
  [["chien luoc", "strategy"], ["strategy", "strategist", "planning"], true],
  [["thong cao", "bao chi", "press release", "media kit"], ["press", "release", "announcement", "media"]],
  [["tra loi danh gia", "phan hoi danh gia", "danh gia xau", "danh gia cua khach", "danh gia tren google",
    "google maps", "google business", "bad review", "negative review", "customer reviews"],
    ["review", "reputation", "response", "reply", "reviews"]],
  [["khach phan nan", "khach gian", "khach khieu nai", "tra loi khach", "tra loi tin nhan khach",
    "angry customer", "unhappy customer", "complaint", "complaints"],
    ["support", "customer", "response", "reply", "tickets"]],
  [["doi tra", "hoan tien", "bao hanh", "refund", "refunds", "return policy", "returns"],
    ["refunds", "returns", "refund", "return", "policy"]],
  [["tim khach", "nguon khach", "tim khach hang", "lead generation", "prospects"],
    ["prospecting", "leads", "lead", "outreach", "prospect"]],
  [["de xuat", "ho so nang luc", "proposal"], ["proposal", "proposals", "business", "pitch"]],
  [["bao gia", "quote", "quotation"], ["quote", "proposal", "pricing", "quotation"]],
  [["bang gia", "gia ban", "dinh gia san pham", "pricing", "price list"], ["pricing", "price", "margin"]],
  [["ton kho", "kiem ke", "hang ton", "xuat nhap kho", "nhap kho", "nhap hang", "inventory", "warehouse",
    "stock count"], ["inventory", "stock", "warehouse", "replenishment"]],
  [["du bao", "du doan", "forecast", "forecasting", "predict", "projection"],
    ["forecast", "forecasting", "prediction", "projection"]],
  [["doanh thu", "doanh so", "loi nhuan", "revenue", "profit", "profitability"],
    ["revenue", "sales", "profit", "margin"]],
  [["cong no", "doi soat", "reconcile", "reconciliation", "accounts receivable"],
    ["reconciliation", "reconcile", "receivable", "accounting"]],
  [["nha cung cap", "dau thau", "mua hang", "procurement", "vendor", "vendors", "supplier", "suppliers", "rfp"],
    ["vendor", "procurement", "supplier", "rfp", "sourcing"]],
  [["rui ro", "risk", "risks", "premortem", "pre mortem"], ["risk", "premortem", "assessment", "compliance"]],
  [["dinh vi", "thong diep", "positioning", "value proposition"], ["positioning", "messaging", "brand"]],
  [["thong tin cong ty", "tim hieu cong ty", "ve cong ty", "ho so cong ty", "company profile", "company brief",
    "account research"], ["company", "account", "enrich", "brief", "profile"]],
  [["danh muc dau tu", "portfolio"], ["portfolio", "monitoring", "investment"]],
  [["cung nganh", "dinh gia cong ty", "dinh gia doanh nghiep", "comparable companies", "valuation"],
    ["comps", "valuation", "benchmark", "analysis"]],
  [["goi dang ky", "gia han", "huy goi", "khach roi bo", "subscription", "subscriptions", "churn", "renewal"],
    ["subscription", "renewal", "churn", "billing", "retention"]],
  [["quyen rieng tu", "du lieu ca nhan", "bao ve du lieu", "privacy", "privacy policy", "gdpr", "personal data"],
    ["privacy", "gdpr", "dpia", "data", "compliance"]],
  [["dam phan", "thuong luong", "negotiate", "negotiation"], ["negotiation", "negotiate", "deal"]],
];

const LIFE: Concept[] = [
  [["chi tieu", "chi phi", "thu chi", "khoan chi", "chia tien", "expense", "expenses", "spending",
    "split the bill"], ["expense", "expenses", "spending", "budget", "tracker"]],
  [["vay mua", "vay tien", "vay von", "vay ngan hang", "goi vay", "khoan vay", "tra gop", "the chap", "lai vay",
    "lai suat", "gui tiet kiem", "loan", "loans", "mortgage", "interest rate", "interest rates"],
    ["loan", "mortgage", "interest", "savings", "finance", "financial"]],
  [["bao hiem", "insurance"], ["insurance", "claims", "benefits"]],
  [["cong cu tinh", "calculator", "calculate"], ["calculator", "calculate"]],
  [["ve may bay", "chuyen bay", "san bay", "flight", "flights", "plane ticket", "plane tickets"],
    ["flights", "flight", "airline", "travel"]],
  [["ky nghi", "di choi", "di phuot", "lich trinh", "trip", "vacation", "road trip", "itinerary"],
    ["trip", "itinerary", "travel", "trips"]],
  [["an kieng", "tieu duong", "giam mo", "che do an", "bua an", "calo", "calories", "diet", "meal plan"],
    ["nutrition", "meal", "diet", "recipe", "health"]],
  [["giam ky", "tap ta", "chay bo", "the hinh", "yoga", "marathon", "lose weight", "weight loss"],
    ["fitness", "workout", "training", "health", "nutrition"]],
  [["trieu chung", "kham benh", "bac si", "benh nhan", "symptom", "symptoms", "patient", "patients"],
    ["medical", "health", "clinical", "patient"]],
  [["trang tri", "sua chua nha", "phong khach", "don nha", "home improvement", "decorate"],
    ["home", "interior", "house", "decor"]],
  [["o to", "xe hoi", "xe may", "car", "cars", "vehicle"], ["vehicle", "car", "cars", "automotive"]],
  [["nen mua", "mua xe", "mua dien thoai", "mua laptop", "cheapest", "best price"],
    ["shopping", "price", "product", "deals"]],
  [["ban do", "chi duong", "map", "maps", "gis"], ["map", "maps", "gis", "geospatial"]],
];

const STUDY: Concept[] = [
  [["de thi", "trac nghiem", "cau hoi on tap", "bai kiem tra", "de cuong", "on tap", "bai tap", "quiz",
    "quizzes", "exam", "exams", "worksheet", "homework", "test questions"],
    ["quiz", "exam", "study", "worksheet", "questions", "flashcards"]],
  [["lop hoc", "bai hoc", "day tre", "day hoc", "lesson plan", "classroom", "curriculum", "teach"],
    ["lesson", "teaching", "curriculum", "classroom", "education"]],
  [["bai luan", "tieu luan", "khoa luan", "luan an", "do an", "essay", "essays", "dissertation", "term paper"],
    ["essay", "academic", "thesis", "paper", "writing"]],
  [["dao van", "trich dan", "tai lieu tham khao", "plagiarism", "citation", "citations", "bibliography"],
    ["citation", "citations", "plagiarism", "academic", "references"]],
  [["hoc tieng", "tu vung", "luyen noi", "luyen nghe", "ielts", "toeic", "vocabulary", "pronunciation",
    "english lesson", "spanish", "french", "german", "japanese", "korean", "chinese"],
    ["language", "vocabulary", "learning", "tutor"]],
  [["tim viec", "viec lam", "ung tuyen", "job search", "job application"],
    ["jobs", "job", "career", "apply", "resume"]],
  [["phong van", "interview", "interviews", "mock interview"],
    ["interview", "interviews", "candidate", "questions"]],
];

const MEDIA: Concept[] = [
  [["tach nen", "xoa nen", "sua anh", "chinh anh", "cat anh", "ghep anh", "anh mo", "lam net", "phuc che anh",
    "anh the", "anh san pham", "buc anh", "photo", "photos", "picture", "pictures", "image", "images",
    "remove background"], ["image", "photo", "photos", "images", "background", "editing"]],
  [["tao anh", "ve anh", "sinh anh", "anh minh hoa", "anh bia", "thumbnail", "thumbnails", "cover image"],
    ["image", "thumbnail", "images", "cover", "illustration", "generate"]],
  [["qr", "ma qr", "ma vach", "barcode", "barcodes"], ["qrcode", "barcode", "qr", "barcodes"]],
  [["mo hinh 3d", "in 3d", "3d", "cad", "blender"], ["3d", "cad", "blender", "modeling"]],
  [["kich ban", "tieu pham", "vo kich", "truyen ngan", "cot truyen", "screenplay", "short story", "storytelling",
    "storyboard"], ["story", "script", "storytelling", "scripting", "screenplay"]],
  [["loi bai hat", "sang tac", "bai tho", "lam tho", "lyrics", "poem", "poetry", "songwriting"],
    ["song", "lyrics", "songwriting", "poem", "creative"]],
  [["giay khen", "bang khen", "chung chi", "chung nhan", "certificate", "certificates", "diploma"],
    ["certificate", "design", "document", "template"]],
  [["giong noi", "doc thanh tieng", "text to speech", "voice over"], ["speech", "voice", "tts", "audio"]],
  [["colors", "colours", "color palette", "palette", "colour"], ["color", "palette", "colors", "theme"]],
  [["graph", "plot", "visualize", "do thi"], ["chart", "visualization", "charts", "graph", "data"]],
];

const CODE: Concept[] = [
  [["unit test", "unit tests", "viet test", "tdd", "integration test", "integration tests", "test coverage"],
    ["testing", "test", "tests", "tdd", "coverage"]],
  [["sua code", "loi code", "bao loi", "bi crash", "debug", "debugging", "stack trace", "exception", "crash",
    "fix bug", "this error", "this bug"], ["debug", "debugging", "fix", "troubleshoot", "error"]],
  [["no ky thuat", "tech debt", "technical debt"], ["debt", "tech", "refactor", "cleanup"]],
  [["chia viec", "chia nho", "tach viec", "tao ticket", "tickets", "break down", "work items"],
    ["tickets", "breakdown", "issues", "tasks", "stories"]],
  [["dac ta", "tai lieu yeu cau", "spec", "specs", "specification", "requirements"],
    ["spec", "requirements", "specification", "prd"]],
  [["tai cau truc", "don code", "doan ma", "ma nguon", "source code", "refactor", "refactoring", "clean code"],
    ["refactor", "refactoring", "code", "quality"]],
  [["cau truc du an", "kien truc phan mem", "kien truc he thong", "chon kien truc", "kien truc cho",
    "khung du an", "scaffold", "boilerplate", "architecture"],
    ["architecture", "scaffold", "structure", "project"]],
  [["python", "golang", "rust", "java", "nodejs", "node js", "php", "laravel", "django", "typescript", "kotlin",
    "swift", "lap trinh", "viet code", "viet ma"], ["development", "coding", "code", "programming"], true],
  [["flutter", "react native", "lam app", "viet app", "ung dung dien thoai", "mobile app"],
    ["mobile", "app", "flutter", "ios", "android"]],
  [["tien ich trinh duyet", "tien ich chrome", "browser extension", "chrome extension"],
    ["extension", "chrome", "browser", "extensions"]],
  [["khiem thi", "nguoi khuyet tat", "screen reader", "wcag"], ["accessibility", "a11y", "wcag"]],
  [["goi phu thuoc", "thu vien phu thuoc"], ["dependencies", "dependency", "packages", "audit"]],
  [["hanh vi nguoi dung", "theo doi nguoi dung", "product analytics", "analytics"],
    ["analytics", "tracking", "product", "events"]],
  [["sao luu", "khoi phuc du lieu", "backup", "backups", "disaster recovery"],
    ["backup", "backups", "recovery", "restore", "snapshot"]],
  [["viet api", "goi api", "rest api", "graphql", "webhook", "webhooks", "endpoint"],
    ["api", "rest", "graphql", "webhooks", "endpoint"]],
  [["cao du lieu", "lay du lieu tu web", "crawl", "scrape", "scraping", "scraper"],
    ["scrape", "scraper", "scraping", "crawl", "extract"]],
  [["lam sach du lieu", "loc trung", "xoa trung", "trung lap", "clean data", "duplicates", "dedupe",
    "deduplicate"], ["duplicate", "duplicates", "clean", "cleanup", "quality"]],
  [["ghi chu phat hanh", "nhat ky thay doi", "changelog", "release notes"], ["release", "changelog", "notes"]],
  [["tai lieu api", "tai lieu ky thuat", "tai lieu huong dan", "viet huong dan", "huong dan su dung",
    "user guide", "readme", "documentation"], ["documentation", "docs", "guide", "technical", "readme"]],
  [["di tru", "chuyen he thong", "migrate", "migration"], ["migration", "migrate"]],
];

export const EVERYDAY: Concept[] = [...OFFICE, ...BUSINESS, ...LIFE, ...STUDY, ...MEDIA, ...CODE];

// Nhờ làm phần mềm ("làm app quản lý chi tiêu", "build a todo app"): việc là làm phần mềm, còn "chi tiêu", "todo" chỉ
// là chủ đề của nó. Chỉ giữ các khái niệm về cách làm phần mềm; giữ cả khái niệm chủ đề thì ra skill soát chi tiêu,
// viết tài liệu. Tiếng Anh: giữa động từ và "app" không được có giới từ ("write a post for my app" là viết bài).
const MAKE_VI = new RegExp("(?:^|[^a-z0-9])(?:lam|tao|viet|xay dung|xay|lap trinh|code|phat trien|dung|thiet ke)"
  + "(?: (?:cho|giup|toi|minh|em|anh|chi|mot|1|cai|con))* (?:app|ung dung|phan mem|website|trang web|web|game|tro choi"
  + "|cong cu|bot)(?![a-z0-9])");
const MAKE_EN = new RegExp("\\b(?:build|make|create|write|code|develop|design) (?:me |us )?(?:an?|the|my|our) "
  + "(?:(?!(?:for|about|of|to|from|on|with|that|in|and) )[\\w-]+ ){0,4}"
  + "(?:app|application|website|webapp|site|tool|game|bot)\\b");
/** Câu đã bỏ dấu, chữ thường, có nhờ làm một phần mềm không. */
export const makesSoftware = (t: string) => MAKE_VI.test(t) || MAKE_EN.test(t);
const CRAFT = new Set("design aesthetic color brand animation react performance test deploy app system mcp game"
  .split(" "));
/** Khái niệm nói về cách làm phần mềm (giao diện, kiểm thử, di động), không phải chủ đề của phần mềm. */
export const isCraft = (c: Concept) => CODE.includes(c) || CRAFT.has(c[1][0]);
/** Tên gọi chung của phần mềm: skill có chữ "app" trong tên chưa chắc là skill làm ứng dụng. */
export const SOFTWARE_NOUN = new Set("app application tool bot".split(" "));

// Câu nhờ bằng tiếng Anh mở đầu bằng động từ ("proofread my essay"): đúng là một việc, dù chữ không có trong bảng. Động từ
// và từ chung ở mọi việc (EN_WEAK) khớp tên skill nào cũng được nên chỉ tính nhẹ.
export const EN_POLITE = new RegExp("^(?:(?:please|hey|hi|hello|can you|could you|would you|will you|help me(?: to)?"
  + "|i (?:want|need)(?: you)? to|i'd like(?: you)? to|let's|kindly|just|now)[\\s,]+)+");
export const EN_VERB = new Set(("write draft make create build design draw generate prepare plan set turn convert summarize"
  + " summarise proofread translate transcribe explain compare choose pick find search look research analyze analyse"
  + " review check audit fix debug add remove delete clean organize organise sort merge split combine crop resize edit"
  + " rewrite improve optimize speed reply respond answer practice practise teach learn schedule book calculate compute"
  + " estimate forecast track monitor test deploy migrate refactor install configure extract scrape import export format"
  + " publish post send record brainstorm suggest recommend name list outline invent compose illustrate render animate"
  + " simulate model map measure evaluate score rank negotiate collect onboard hire interview train host launch update"
  + " upgrade document run break separate assess define enrich").split(" "));
export const EN_WEAK = new Set(("write draft make prepare plan set turn choose pick find look add give show help get put cut"
  + " run update list send start need want please could would should what how who why which when where there here than then"
  + " them they our we me my his her out off one two three new more some every each per own very best good year years month"
  + " months week weeks day days minute minutes hour hours morning today tomorrow tonight people under among about small"
  + " big").split(" "));
