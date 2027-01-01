// Bản dịch cho Kho kỹ năng, Connectors, Composio, Zapier và GitHub: chữ trên màn hình và mọi câu lỗi máy chủ trả về ở
// phần này (tests/api/connect-errors-i18n.test.mjs kiểm từng câu).
export const CONN_VI2EN: Record<string, string> = {
  // Cài đặt → Sức khỏe hệ thống: cách Synchro tự chọn skill
  "Tự chọn skill": "Automatic skill choice",
  "Theo từ khóa ‹chọn skill›": "By keywords",
  "Theo nghĩa ‹chọn skill›": "By meaning",
  "Chưa có khóa embedding nên Synchro chọn skill theo bảng từ khóa, dễ sót cách diễn đạt lạ.":
    "There is no embedding key, so Synchro picks skills from a keyword table and may miss unusual wording.",
  "Thêm khóa OpenAI hoặc Gemini ở Cài đặt → Providers để chọn theo nghĩa.":
    "Add an OpenAI or Gemini key in Settings → Providers to pick by meaning.",
  "Synchro so nghĩa của yêu cầu với {n} skill đã lập chỉ mục.":
    "Synchro compares the meaning of a request with {n} indexed skills.",
  "Có khóa embedding nhưng chưa skill nào được lập chỉ mục, nên đang chọn theo bảng từ khóa.":
    "There is an embedding key but no skill is indexed yet, so skills are chosen by keyword.",
  "{n} ô ảnh": "{n} thumbnails",
  // Kho kỹ năng
  "Đang thêm {n} skill…": "Adding {n} skills…",
  "Không có skill hay thư viện nào của bạn khớp “{q}”.": "None of your skills or libraries match “{q}”.",
  "Tìm ở Khám phá": "Search Discover",
  // Bước công cụ không chạy vì chưa được phép (server/chat/approvals.ts)
  "Bạn đã từ chối": "You declined", "Công cụ chưa chạy": "The tool did not run",
  "Bạn chưa cho phép": "You haven't allowed this", "Đã đưa vào mục Cần duyệt": "Waiting for your approval",
  // Gói skill (server/skillstore.ts)
  "SKILL.md phải bắt đầu bằng phần frontmatter YAML (--- ... ---) chứa name và description":
    "SKILL.md must start with YAML frontmatter (--- ... ---) that has a name and a description",
  "Frontmatter của SKILL.md đang trống": "The SKILL.md frontmatter is empty",
  "Thiếu trường name trong SKILL.md": "SKILL.md has no name field",
  "Thiếu trường description trong SKILL.md": "SKILL.md has no description field",
  "Không tìm thấy SKILL.md": "No SKILL.md found",
  "Chỉ nhận file .zip (thư mục skill) hoặc một file SKILL.md":
    "Only a .zip file (a skill folder) or a single SKILL.md file is accepted",
  "SKILL.md quá lớn (tối đa 1MB)": "SKILL.md is too large (1MB at most)",
  "Không đọc được file zip (file bị hỏng hoặc không phải zip)":
    "Couldn't read the zip file (it is damaged or isn't a zip)",
  "Danh sách skill cần thêm không hợp lệ": "The list of skills to add isn't valid",
  "Đường dẫn không an toàn": "Unsafe path",
  "Phiên bản này có tên skill khác, không khôi phục được":
    "This version has a different skill name, so it can't be restored",
  "Link không hợp lệ. Hãy dán link GitHub dạng https://github.com/<chủ>/<repo>/tree/<nhánh>/<thư mục>":
    "This link isn't valid. Paste a GitHub link like https://github.com/<owner>/<repo>/tree/<branch>/<folder>",
  "Link raw GitHub không hợp lệ": "This raw GitHub link isn't valid",
  "Hãy dán link tới repo hoặc một thư mục trong repo (dạng /tree/<nhánh>/...)":
    "Paste a link to a repository or to a folder in it (like /tree/<branch>/...)",
  "Phần nội dung SKILL.md đang trống: model sẽ không có hướng dẫn nào để làm theo":
    "The body of SKILL.md is empty, so the model has no instructions to follow",
  "Gói có script. Máy chủ chưa có nơi chạy code nên model chỉ đọc script như tài liệu, không chạy":
    "This package has scripts. The server can't run code yet, so the model only reads them as documents",
  // Cài thư viện (server/plugins.ts)
  "Hãy dán link repo GitHub dạng https://github.com/<chủ>/<repo> (có thể kèm /tree/<nhánh>/<thư mục>).":
    "Paste a GitHub repository link like https://github.com/<owner>/<repo> (/tree/<branch>/<folder> is optional).",
  "Link GitHub không hợp lệ.": "This GitHub link isn't valid.",
  "Tên plugin không hợp lệ.": "This library name isn't valid.",
  "Không tìm thấy SKILL.md nào trong gói này.": "No SKILL.md found in this package.",
  "Đường dẫn không an toàn trong gói.": "The package contains an unsafe path.",
  "File zip quá lớn.": "The zip file is too large.",
  "Không đọc được file zip.": "Couldn't read the zip file.",
  "Không tìm thấy SKILL.md trong file zip.": "No SKILL.md found in the zip file.",
  "Giấy phép độc quyền: tác giả không cho sao chép skill này ra ngoài dịch vụ của họ.":
    "Proprietary license: the author doesn't allow copying this skill outside their own service.",
  "Đây là mẫu trống để tạo skill, không phải skill dùng được.":
    "This is an empty template for making skills, not a usable skill.",
  "đã bỏ chọn hoặc đã xóa hết.": "all of them were unselected or deleted.",
  // Trang sau khi kết nối GitHub (api/github/done)
  "Đã kết nối GitHub. Quay lại ứng dụng Synchro để tiếp tục, bạn có thể đóng trang này.":
    "GitHub is connected. Go back to the Synchro app to continue. You can close this page.",
  "Đã kết nối GitHub. Bạn có thể đóng cửa sổ này.": "GitHub is connected. You can close this window.",
  "Không kết nối được GitHub:": "Couldn't connect GitHub:",
};

type Rule = [RegExp, (m: RegExpMatchArray) => string];
const own = (o: string) => (o === "Thư viện chung của tổ chức" ? "The shared library" : "Your account");
// Lý do ghép nhiều câu ("Giấy phép độc quyền: … trùng pdf"): dịch từng câu.
const reasons = (s: string) => s.split(/(?<=\.)\s+(?=\p{Lu})/u).map((x) => {
  for (const [re, f] of CONN_RULES_EN) { const m = x.match(re); if (m) return f(m); }
  return CONN_VI2EN[x] ?? x;
}).join(" ");
export const CONN_RULES_EN: Rule[] = [
  [/^Frontmatter của SKILL\.md chưa đúng cú pháp YAML .*: Synchro đã tự sửa, nội dung giữ nguyên$/,
    () => "The SKILL.md frontmatter wasn't valid YAML (for example quotes inside a sentence, or a \":\" without "
      + "quotes). Synchro fixed it and kept the content"],
  [/^Đường dẫn không an toàn trong file nén: ([\s\S]*) \(chứa "\.\." hoặc bắt đầu bằng "\/"\)$/,
    (m) => `Unsafe path in the archive: ${m[1]} (it contains ".." or starts with "/")`],
  [/^Frontmatter YAML không hợp lệ: ([\s\S]*)$/, (m) => `Invalid YAML frontmatter: ${m[1]}`],
  [/^(name|description) quá dài \((\d+) ký tự, tối đa (\d+)\)$/,
    (m) => `${m[1]} is too long (${m[2]} characters, ${m[3]} at most)`],
  [/^name (".*") không hợp lệ: chỉ dùng chữ thường, số và dấu gạch ngang \(ví dụ: brand-style\)$/,
    (m) => `name ${m[1]} isn't valid: use only lowercase letters, digits and hyphens (for example: brand-style)`],
  [/^Quá nhiều file \((\d+), tối đa (\d+)\)(\.?)$/, (m) => `Too many files (${m[1]}, ${m[2]} at most)${m[3]}`],
  [/^File zip quá lớn \(([\d.,]+)MB, tối đa ([\d.,]+)MB\)$/,
    (m) => `The zip file is too large (${m[1]}MB, ${m[2]}MB at most)`],
  [/^Không có skill nào ở thư mục "(.*)" trong gói$/,
    (m) => `There is no skill in the folder "${m[1] === "(gốc)" ? "(root)" : m[1]}" of this package`],
  [/^Dung lượng sau khi giải nén quá lớn \(>(\d+)MB\)$/, (m) => `Too large after unpacking (over ${m[1]}MB)`],
  [/^Tải lên quá nhiều lần, thử lại sau \(tối đa (\d+) lần\/giờ\)$/,
    (m) => `Too many uploads. Try again later (${m[1]} an hour at most)`],
  [/^Đã đạt giới hạn (\d+) skill cho mỗi tài khoản$/, (m) => `You've reached the limit of ${m[1]} skills per account`],
  [/^Đã hết dung lượng skill của tài khoản \((\d+)MB\)\. Hãy xóa bớt skill cũ$/,
    (m) => `Your account's skill storage (${m[1]}MB) is full. Delete some old skills`],
  [/^Không có skill "(.+)"$/, (m) => `There is no skill "${m[1]}"`],
  [/^Skill "(.+)" không có phiên bản v(.+)$/, (m) => `Skill "${m[1]}" has no version v${m[2]}`],
  [/^Không còn file của phiên bản v(.+) trên máy chủ$/,
    (m) => `The files of version v${m[1]} are no longer on the server`],
  [/^File "(.+)" không thuộc skill "([^"]+)"\. Các file có sẵn: (.*?)(?: … và (\d+) tệp nữa)?$/,
    (m) => `File "${m[1]}" isn't part of skill "${m[2]}". Available files: ${m[3] === "(không có)" ? "(none)" : m[3]}`
      + (m[4] ? ` … and ${m[4]} more` : "")],
  [/^File "(.+)" không thuộc skill "([^"]+)"$/, (m) => `File "${m[1]}" isn't part of skill "${m[2]}"`],
  [/^GitHub trả lỗi (\d+)$/, (m) => `GitHub returned error ${m[1]}`],
  [/^SKILL\.md nhắc tới "(.+)" nhưng gói không có file này$/,
    (m) => `SKILL.md mentions "${m[1]}" but the package doesn't include it`],
  [/^Bỏ qua (\d+) file nằm ngoài thư mục skill$/,
    (m) => `Skipped ${m[1]} ${m[1] === "1" ? "file" : "files"} outside the skill folder`],
  [/^description dài (\d+) ký tự \(nên ≤ (\d+)\): mô tả nằm trong prompt của mọi đoạn chat .*$/,
    (m) => `The description has ${m[1]} characters (${m[2]} or fewer is better): it is sent with every chat, so a `
      + "shorter one saves tokens"],
  [/^SKILL\.md khá dài \(~(\d+) token, nên ≤ (\d+)\)\. Hãy tách bớt sang thư mục references\/$/,
    (m) => `SKILL.md is quite long (~${m[1]} tokens, ${m[2]} or fewer is better). Move parts of it `
      + "to a references/ folder"],
  // Cài thư viện
  [/^Không tìm thấy repo hoặc nhánh (.+) \(chỉ hỗ trợ repo công khai\)\.$/,
    (m) => `Repository or branch ${m[1]} not found (public repositories only).`],
  [/^Không tải được (.+) từ GitHub\.$/, (m) => `Couldn't download ${m[1]} from GitHub.`],
  [/^Mạng tới GitHub lỗi khi tải (.+?): ([\s\S]*)$/,
    (m) => `The connection to GitHub failed while downloading ${m[1]}: `
      + (m[2] === "không rõ" ? "unknown reason" : m[2])],
  [/^(Thư viện chung của tổ chức|Tài khoản của bạn) đã có (\d+) plugin, mức tối đa là (\d+)\. Gỡ bớt .*$/,
    (m) => `${own(m[1])} already has ${m[2]} libraries, the most allowed is ${m[3]}. Uninstall some you don't use `
      + "in the Skill Hub (⋯ › Uninstall), then try again."],
  [/^(Thư viện chung của tổ chức|Tài khoản của bạn) đã dùng ([\d.,]+)GB cho plugin, .*\(([\d.,]+)MB\).* mức ([\d.,]+)GB\. /,
    (m) => `${own(m[1])} already uses ${m[2]}GB for libraries. Adding this one (${m[3]}MB) would go over the ${m[4]}GB `
      + "limit. Uninstall some you don't use in the Skill Hub (⋯ › Uninstall), then try again."],
  [/^Không có skill nào cài được trong gói này: ([\s\S]+)$/,
    (m) => `No skill in this package can be installed: ${reasons(m[1])}`],
  [/^trùng ([\w.-]+)$/, (m) => `duplicate of ${m[1]}`],
  [/^(Plugin|Skill) quá lớn \(([\d.,]+)MB, tối đa ([\d.,]+)MB\)\.( Hãy bỏ bớt skill\.)?$/,
    (m) => `This ${m[1] === "Skill" ? "skill" : "library"} is too large (${m[2]}MB, ${m[3]}MB at most).`
      + (m[4] ? " Select fewer skills." : "")],
  [/^Phản hồi vượt quá (\d+)MB\.$/, (m) => `The response is larger than ${m[1]}MB.`],
];
