// Ô sửa mã của khung Tệp: Monaco (chỉ phần gõ, chọn, tô màu chữ), thanh tìm của mình. Không gồm gợi ý, menu chuột phải
// hay bảng lệnh của Monaco, vì chúng chỉ có tiếng Anh và biểu tượng khác bộ của app.
import * as monaco from "monaco-editor/editor/editor.api";
import "monaco-editor/features/bracketMatching/register";
import "monaco-editor/features/caretOperations/register";
import "monaco-editor/features/clipboard/register";
import "monaco-editor/features/comment/register";
import "monaco-editor/features/cursorUndo/register";
import "monaco-editor/features/indentation/register";
import "monaco-editor/features/lineSelection/register";
import "monaco-editor/features/linesOperations/register";
import "monaco-editor/features/multicursor/register";
import "monaco-editor/features/smartSelect/register";
import "monaco-editor/features/wordOperations/register";
import "monaco-editor/languages/definitions/register.all";
import { h, icon, t } from "../../approval/local";

// Bộ tô màu sẵn không có JSON (nó đi kèm dịch vụ ngôn ngữ, cần thêm worker).
monaco.languages.register({ id: "json", extensions: [".json", ".jsonc", ".webmanifest"], filenames: [".prettierrc"] });
monaco.languages.setLanguageConfiguration("json", { comments: { lineComment: "//" }, brackets: [["{", "}"], ["[", "]"]],
  autoClosingPairs: [{ open: "{", close: "}" }, { open: "[", close: "]" }, { open: '"', close: '"' }] });
monaco.languages.setMonarchTokensProvider("json", { tokenizer: { root: [
  [/"(?:[^"\\]|\\.)*"(?=\s*:)/, "type"], [/"(?:[^"\\]|\\.)*"/, "string"],
  [/-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?/, "number"],
  [/\b(?:true|false|null)\b/, "keyword"], [/\/\/.*$/, "comment"], [/[{}[\],:]/, "delimiter"]] } });

export type Model = monaco.editor.ITextModel;
export const makeModel = (path: string, text: string): Model => {
  const uri = monaco.Uri.file(path);
  monaco.editor.getModel(uri)?.dispose();
  return monaco.editor.createModel(text, undefined, uri);
};
/** Chữ để ghi ra tệp: đúng kiểu xuống dòng và dấu đầu tệp (BOM) của tệp gốc. */
export const textOf = (m: Model) => m.getValue(undefined, true);
/** Thay cả nội dung mà vẫn hoàn tác được, con trỏ ở gần chỗ cũ. */
export const replaceText = (m: Model, text: string) => {
  m.pushStackElement();
  m.pushEditOperations([], [{ range: m.getFullModelRange(), text: text.replace(/^\uFEFF/, "") }], () => null);
  m.pushStackElement();
};

/** Monaco chỉ nhận màu dạng #rrggbbaa: vẽ thử một điểm để đổi màu của app (kể cả rgba) sang dạng đó. */
function hex(name: string): string {
  const c = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  c.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(name);
  c.fillRect(0, 0, 1, 1);
  return `#${[...c.getImageData(0, 0, 1, 1).data].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
}
export function paint() {
  const dark = parseInt(hex("--bg").slice(1, 3), 16) < 128;
  const [bg, text, dim, line, hover] = ["--bg", "--text", "--text-3", "--border", "--hover"].map(hex);
  monaco.editor.defineTheme("synchro", { base: dark ? "vs-dark" : "vs", inherit: true, rules: [], colors: {
    "editor.background": bg, "editor.foreground": text, "editorCursor.foreground": text,
    "editorLineNumber.foreground": dim, "editorLineNumber.activeForeground": text,
    "editor.lineHighlightBackground": hover, "editor.lineHighlightBorder": "#00000000",
    "editorIndentGuide.background1": line, "editorWidget.background": bg, "editorWidget.border": line,
    "scrollbar.shadow": "#00000000", focusBorder: "#00000000" } });
  monaco.editor.setTheme("synchro");
}

export class Editor {
  readonly box = h("div", { class: "fp-code" });
  readonly find = h("div", { class: "fp-find", hidden: true });
  private ed: monaco.editor.IStandaloneCodeEditor;
  private views = new WeakMap<Model, monaco.editor.ICodeEditorViewState | null>();
  private hits: monaco.editor.FindMatch[] = [];
  private at = 0;
  private marks: monaco.editor.IEditorDecorationsCollection;
  private q = h("input", { type: "text", spellcheck: "false", placeholder: t("Tìm trong tệp"),
    "aria-label": t("Tìm trong tệp") });
  private n = h("span", { class: "fp-n", role: "status" });

  constructor(save: () => void) {
    paint();
    this.ed = monaco.editor.create(this.box, { model: null, theme: "synchro", automaticLayout: true, fontSize: 12,
      lineHeight: 19, fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", minimap: { enabled: false },
      folding: false, scrollBeyondLastLine: false, renderLineHighlight: "line", lineNumbersMinChars: 4,
      padding: { top: 8, bottom: 24 }, overviewRulerLanes: 0, contextmenu: false, stickyScroll: { enabled: false },
      wordBasedSuggestions: "off", scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10 },
      ariaLabel: t("Nội dung tệp"), bracketPairColorization: { enabled: false } });
    this.marks = this.ed.createDecorationsCollection();
    const { KeyMod: M, KeyCode: K } = monaco;
    this.ed.addCommand(M.CtrlCmd | K.KeyS, save);
    this.ed.addCommand(M.CtrlCmd | K.KeyF, () => this.openFind());
    this.ed.addCommand(M.CtrlCmd | M.Alt | K.KeyF, () => this.openFind());
    this.ed.addCommand(M.CtrlCmd | K.KeyG, () => this.step(1));
    this.ed.addCommand(M.CtrlCmd | M.Shift | K.KeyG, () => this.step(-1));
    this.q.addEventListener("input", () => this.search());
    this.find.addEventListener("keydown", (e) => {
      if (e.key === "Escape") this.closeFind();
      else if (e.key === "Enter" && e.target === this.q) this.step(e.shiftKey ? -1 : 1);
      else return;
      e.preventDefault();
    });
    const ib = (name: string, label: string, f: () => void) =>
      h("button", { class: "fp-ib", type: "button", title: label, "aria-label": label, onclick: f }, icon(name, 14));
    this.find.append(icon("Search", 14), this.q, this.n, ib("Chevron", t("Kết quả trước"), () => this.step(-1)),
      ib("Chevron", t("Kết quả sau"), () => this.step(1)), ib("X", t("Đóng"), () => this.closeFind()));
  }
  show(m: Model | null, readOnly: boolean) {
    const old = this.ed.getModel();
    if (old === m) return void this.ed.updateOptions({ readOnly });
    if (old && !old.isDisposed()) this.views.set(old, this.ed.saveViewState());
    this.ed.setModel(m);
    this.ed.updateOptions({ readOnly, domReadOnly: readOnly });
    const v = m && this.views.get(m);
    if (v) this.ed.restoreViewState(v);
    this.closeFind(false);
  }
  focus() {
    this.ed.focus();
  }
  openFind() {
    const m = this.ed.getModel();
    if (!m) return;
    const sel = this.ed.getSelection();
    const word = sel && sel.startLineNumber === sel.endLineNumber ? m.getValueInRange(sel) : "";
    if (word) this.q.value = word;
    this.find.hidden = false;
    this.q.select();
    this.q.focus();
    this.search();
  }
  private closeFind(focus = true) {
    if (this.find.hidden) return;
    this.find.hidden = true;
    this.hits = [];
    this.marks.clear();
    if (focus) this.focus();
  }
  private search() {
    const m = this.ed.getModel();
    this.hits = m && this.q.value ? m.findMatches(this.q.value, false, false, false, null, false) : [];
    const from = this.ed.getSelection()?.getStartPosition();
    const i = this.hits.findIndex((x) => from && !x.range.getStartPosition().isBefore(from));
    this.at = Math.max(0, i);
    this.mark();
  }
  private step(by: number) {
    if (this.find.hidden) return this.openFind();
    // Chữ có thể vừa đổi trong lúc thanh tìm đang mở: đếm lại rồi mới đi tiếp.
    const m = this.ed.getModel();
    this.hits = m && this.q.value ? m.findMatches(this.q.value, false, false, false, null, false) : [];
    if (this.hits.length) this.at = (this.at + by + this.hits.length) % this.hits.length;
    this.mark();
  }
  private mark() {
    const hit = this.hits[this.at];
    this.n.textContent = !this.q.value ? "" : hit ? `${this.at + 1}/${this.hits.length}` : t("Không thấy");
    this.marks.set(this.hits.map((x, i) => ({ range: x.range,
      options: { className: i === this.at ? "fp-hit on" : "fp-hit" } })));
    if (!hit) return;
    this.ed.setSelection(hit.range);
    this.ed.revealRangeInCenterIfOutsideViewport(hit.range);
  }
}
