// Tệp này nhập những tệp nào: đọc bằng cây cú pháp của TypeScript (import, export from, import(), require(), kiểu
// import("…"), new URL("…", import.meta.url)) và @import / url() của CSS. Dùng chung cho bản xuất
// (HOST_INTERFACES.md) và bài kiểm ranh giới.
import path from "node:path";
import ts from "typescript";

const EXTS = ["", ".ts", ".tsx", ".mjs", ".cjs", ".js", ".css", ".json", "/index.ts", "/index.tsx"];

/** [{ spec, names }]: chuỗi trong lệnh nhập và các tên được nhập. */
export function importsOf(file, text) {
  if (file.endsWith(".css")) {
    return [...text.matchAll(/@import\s+(?:url\()?\s*["']?([^"')\s;]+)|url\(\s*["']?([^"')\s]+)/g)]
      .map((m) => ({ spec: m[1] ?? m[2], names: ["(stylesheet)"] }));
  }
  const src = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const out = [];
  const add = (n, names) => { if (n && ts.isStringLiteralLike(n)) out.push({ spec: n.text, names }); };
  const visit = (n) => {
    if (ts.isImportDeclaration(n)) {
      const c = n.importClause, b = c?.namedBindings;
      add(n.moduleSpecifier, c ? [...(c.name ? [`default as ${c.name.text}`] : []),
        ...(b ? (ts.isNamespaceImport(b) ? ["*"] : b.elements.map((e) => (e.propertyName ?? e.name).text)) : [])]
        : ["(side effect)"]);
    } else if (ts.isExportDeclaration(n)) {
      add(n.moduleSpecifier, n.exportClause && ts.isNamedExports(n.exportClause)
        ? n.exportClause.elements.map((e) => (e.propertyName ?? e.name).text) : ["*"]);
    } else if (ts.isImportTypeNode(n)) {
      add(ts.isLiteralTypeNode(n.argument) ? n.argument.literal : null, [n.qualifier?.getText(src) ?? "*"]);
    } else if (ts.isCallExpression(n) && (n.expression.kind === ts.SyntaxKind.ImportKeyword
      || (ts.isIdentifier(n.expression) && n.expression.text === "require"))) add(n.arguments[0], ["(on demand)"]);
    else if (ts.isNewExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === "URL"
      && n.arguments?.[1]?.getText(src) === "import.meta.url") add(n.arguments[0], ["(file)"]);
    ts.forEachChild(n, visit);
  };
  visit(src);
  return out;
}

/** Tệp trong dự án mà `spec` trỏ tới, hoặc null (gói npm, địa chỉ mạng, tệp không có). */
export function resolveIn(file, spec, has) {
  const s = spec.split("?")[0];
  const at = s.startsWith("@/") ? s.slice(2)
    : s.startsWith(".") ? path.posix.normalize(path.posix.join(path.posix.dirname(file), s)) : null;
  if (at === null) return null;
  // TypeScript cho viết "./a.js" khi tệp thật là a.ts.
  for (const b of [at, at.replace(/\.(m|c)?js$/, "")]) for (const e of EXTS) if (has(b + e)) return b + e;
  return null;
}
