// Kho skill giả có cỡ và hình dạng như máy chủ thật, dựng thẳng vào cơ sở dữ liệu cho bài thử tốc độ và bài so lời nhắc:
// thư viện của danh mục (catalog/claude-directory.json, tên và mục ngành nghề thật, mô tả dựng từ tên), thư viện gắn
// studio, thư viện cả tổ chức không gắn studio, thư viện riêng và skill riêng của một người. Không gọi mạng.
import crypto from "node:crypto";
import fs from "node:fs";

const FILL = ("Use when the user asks for help with this kind of work, wants a repeatable process, or needs a checked"
  + " result. Covers planning, drafting, review and delivery with examples and common mistakes.").split(" ");
const num = (s) => Number.parseInt(crypto.createHash("sha1").update(s).digest("hex").slice(0, 8), 16);
/** Mô tả ổn định theo tên: cùng tên là cùng mô tả ở mọi lần chạy, độ dài khác nhau như kho thật. */
const say = (lib, name) => {
  const n = num(`${lib.name}/${name}`), words = name.split(/[-:]/).join(" ");
  return `${words[0].toUpperCase()}${words.slice(1)}. ${lib.summary.slice(0, 60 + (n % 120))} `
    + FILL.slice(n % 7, 12 + (n % FILL.length)).join(" ");
};
const REPORT = (name, description) => JSON.stringify({
  name, description, dir: `skills/${name}`, repo: "kho/mau", files: 3, size: 9000, scripts: [], license: "MIT",
  licenseKind: "open", risk: "none", flags: [],
});

/** every: lấy một trong bao nhiêu thư viện của danh mục; body: số ký tự nội dung mỗi skill (kho thật khoảng 8.000). */
export function seedSkills(d, { every = 1, body = 200, uid = null } = {}) {
  const dir = JSON.parse(fs.readFileSync("catalog/claude-directory.json", "utf8")).plugins.filter((p) => !p.closed);
  const P = d.prepare(`INSERT INTO plugins (id, owner, slug, catalog_id, name, description, sources, studio, everywhere,
    created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, ?)`);
  const K = d.prepare(`INSERT INTO plugin_skills (id, plugin_id, name, description, body, storage_path, files, report)
    VALUES (?, ?, ?, ?, ?, '', '[]', ?)`);
  const T = d.prepare("INSERT INTO skill_studios (key, studios, src, sig, at) VALUES (?, ?, 'rules', '', 0)");
  const text = "x".repeat(body);
  let at = 0, n = 0;
  const lib = (o) => {
    P.run(o.id, o.owner ?? "org", o.slug, o.cat ?? null, o.name, o.summary, o.studio ?? null, o.every ? 1 : 0, ++at, at);
    for (const name of new Set(o.skills)) {
      const desc = o.vi?.[name] ?? say(o, name);
      K.run(`${o.id}:${name}`, o.id, name, desc, text, REPORT(name, desc));
      n++;
      const tag = num(`${o.id}#${name}`) % 9;
      if (!o.studio && tag < 3) T.run(`p:${o.id}:${name}`, JSON.stringify([["design", "slides", "docs"][tag]]));
    }
  };
  const summary = (s) => `Curated ${s} library with proven patterns.`;
  d.transaction(() => {
    const st = {
      design: ["frontend-design", "theme-factory", "logo-mark", "ui-ux-pro", "motion-kit", "poster-layout", "icon-set"],
      slides: ["pitch-deck", "theme-factory", "slide-story", "data-slides", "keynote-style"],
      docs: ["proposal-writer", "report-builder", "meeting-minutes", "contract-draft", "launch-plan"],
    };
    for (const [s, names] of Object.entries(st)) {
      const more = Array.from({ length: s === "docs" ? 6 : 30 }, (_, i) => `${s}-pattern-${i}`);
      lib({ id: `pl_${s}`, slug: s, name: `Studio ${s}`, summary: summary(s), studio: s, skills: [...names, ...more] });
    }
    lib({ id: "pl_seo", slug: "seo-kit", name: "SEO Kit", summary: summary("seo"),
      skills: ["seo-audit", "keyword-map", "backlink-check", "seo-content"] });
    lib({ id: "pl_two", slug: "tiny", name: "Tiny", summary: summary("tiny"), skills: ["csv-clean", "unit-convert"] });
    lib({ id: "pl_any", slug: "anywhere", name: "Anywhere", summary: summary("house"), every: true,
      skills: ["house-style"] });
    for (let i = 0; i < dir.length; i += every) {
      const p = dir[i];
      lib({ id: `pl_c${i}`, slug: p.slug, cat: `cd:${p.id}`, name: p.name, summary: p.summary || p.name, skills: p.skills });
    }
    if (uid) lib({ id: "pl_mine", owner: uid, slug: "rieng", name: "Thư viện riêng", summary: summary("private"),
      skills: ["brand-voice", "invoice-check", "client-brief"] });
  })();
  return n;
}
/** Skill người dùng tự viết (bảng skills), mục tự chọn ở Artifacts khi có studio. */
export function seedOwn(d, uid, list) {
  const S = d.prepare(`INSERT INTO skills (id, user_id, name, description, body, storage_path, enabled, version, versions,
    warnings, created_at, updated_at) VALUES (?, ?, ?, ?, ?, '', ?, 1, '[1]', '[]', 1, 1)`);
  for (const s of list) {
    S.run(`${uid}:${s.name}`, uid, s.name, s.description, s.body ?? "x", s.enabled === false ? 0 : 1);
    if (s.studio) d.prepare("INSERT INTO skill_studios (key, studios, src, sig, at) VALUES (?, ?, 'manual', '', 0)")
      .run(`u:${uid}:${s.name}`, JSON.stringify([s.studio]));
  }
}
