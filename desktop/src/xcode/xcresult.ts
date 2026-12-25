// Đọc kết quả dựng và kiểm thử từ gói .xcresult (xcresulttool) thành danh sách lỗi có tệp và dòng. Nhật ký chữ chỉ là
// đường dự phòng khi gói không đọc được.
import { fileURLToPath } from "node:url";

export type Problem = {
  kind: "error" | "warning" | "test";
  message: string;
  file?: string;
  line?: number;
  col?: number;
  /** Tên kiểm thử (kind = test) hoặc target của lỗi. */
  where?: string;
};
export type BuildOut = { ok: boolean; started: boolean; problems: Problem[] };
export type TestOut = { ok: boolean; passed: number; failed: number; skipped: number; problems: Problem[] };

type Issue = { message?: string; sourceURL?: string; targetName?: string };
const num = (q: URLSearchParams, k: string) => {
  const n = Number(q.get(k));
  return q.has(k) && Number.isFinite(n) ? n : undefined;
};
/** Vị trí trong sourceURL đếm từ 0; người và trình soạn thảo đếm từ 1. */
export function locate(url: string | undefined): Pick<Problem, "file" | "line" | "col"> {
  if (!url?.startsWith("file:")) return {};
  const [base, frag = ""] = url.split("#");
  let file: string;
  try {
    file = fileURLToPath(base);
  } catch (e) {
    console.warn("[xcode] vị trí lỗi không đọc được:", (e as Error).message);
    return {};
  }
  const q = new URLSearchParams(frag);
  const line = num(q, "StartingLineNumber");
  const col = num(q, "StartingColumnNumber");
  return { file, ...(line === undefined ? {} : { line: line + 1 }), ...(col === undefined ? {} : { col: col + 1 }) };
}
const uniq = (list: Problem[]) => {
  const seen = new Set<string>();
  return list.filter((p) => {
    const k = [p.kind, p.file, p.line, p.col, p.message].join("|");
    return !seen.has(k) && !!seen.add(k);
  });
};

export function parseBuild(json: string): BuildOut {
  const j = JSON.parse(json) as { status?: string; errors?: Issue[]; warnings?: Issue[] };
  const of = (kind: Problem["kind"], l: Issue[] = []): Problem[] => l.map((i) => ({
    kind, message: String(i.message ?? "").trim(), ...locate(i.sourceURL),
    ...(i.targetName ? { where: i.targetName } : {}) }));
  return {
    ok: j.status === "succeeded",
    started: j.status !== "notRequested",
    problems: uniq([...of("error", j.errors), ...of("warning", j.warnings)]),
  };
}

type Node = {
  nodeType?: string; name?: string; result?: string; nodeIdentifier?: string; children?: Node[];
  sourceLocation?: { filePath?: string; lineNumber?: number };
};
/** Bước đi tới một kiểm thử; dòng của sourceLocation đã đếm từ 1. */
export function parseTests(json: string): TestOut {
  const j = JSON.parse(json) as { testNodes?: Node[] };
  const out: TestOut = { ok: true, passed: 0, failed: 0, skipped: 0, problems: [] };
  const walk = (n: Node, test: string) => {
    let name = test;
    if (n.nodeType === "Test Case") {
      name = n.nodeIdentifier ?? n.name ?? "";
      if (n.result === "Passed" || n.result === "Expected Failure") out.passed++;
      else if (n.result === "Skipped") out.skipped++;
      else out.failed++;
    }
    if (n.nodeType === "Failure Message") {
      const at = failureAt(n);
      out.problems.push({ kind: "test", where: name, ...at });
    }
    for (const c of n.children ?? []) walk(c, name);
  };
  for (const n of j.testNodes ?? []) walk(n, "");
  out.problems = uniq(out.problems);
  out.ok = out.failed === 0 && out.passed + out.skipped > 0;
  return out;
}
function failureAt(n: Node): Pick<Problem, "message" | "file" | "line"> {
  const s = n.sourceLocation;
  const text = n.name ?? "";
  // Bản Xcode cũ hơn không có sourceLocation mà ghép "Tệp.swift:12: " vào đầu câu.
  const m = /^([^:/\n]+\.\w+):(\d+): ([\s\S]+)$/.exec(text);
  if (s?.filePath) return { message: m?.[3] ?? text, file: s.filePath, line: s.lineNumber };
  return m ? { message: `${m[1]}:${m[2]} ${m[3]}` } : { message: text };
}

/** Dự phòng: "đường dẫn:dòng:cột: error: …" trong nhật ký, và các dòng "error:" không có vị trí. */
export function problemsFromLog(log: string): Problem[] {
  const out: Problem[] = [];
  for (const l of log.split("\n")) {
    const m = /^(\/[^:]+):(\d+):(?:(\d+):)? (?:fatal )?(error|warning): (.+)$/.exec(l.trim());
    if (m) {
      out.push({ kind: m[4] as "error" | "warning", message: m[5], file: m[1], line: Number(m[2]),
        ...(m[3] ? { col: Number(m[3]) } : {}) });
      continue;
    }
    const e = /^(?:[\w.-]+: )?error: (.+)$/i.exec(l.trim());
    if (e) out.push({ kind: "error", message: e[1] });
  }
  return uniq(out);
}
