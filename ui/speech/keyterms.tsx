"use client";
// Từ hay sai: tên riêng, thuật ngữ gửi kèm để chép đúng. Bản chép từ tệp và chép trực tiếp dùng chung một danh sách.
import { useState } from "react";
import { usePref } from "../store";
import { tf, trc } from "../i18n";
import { PhIcon } from "../phicon";
import { Field, Pills, Row } from "./controls";

export const useKeyTerms = () => usePref<string[]>("spKeyTerms", []);
export function KeyTermsRow({ max }: { max: number }) {
  const [list, setList] = useKeyTerms(), [text, setText] = useState("");
  const add = () => {
    // Dán cả một dãy cách nhau bằng dấu phẩy hay xuống dòng cũng được.
    const more = text.split(/[,\n]/).map((x) => x.trim()).filter((x) => x && !list.includes(x));
    if (more.length) setList([...list, ...new Set(more)].slice(0, max));
    setText("");
  };
  return (
    <Row id="keys" label="Từ hay sai"
      value={list.length ? tf("{n} từ", { n: list.length }) : trc("Không có", "Speech")}>
      {!!list.length && <Pills>{list.map((k) => (
        <button key={k} type="button" className="sx-pill on" aria-label={tf("Bỏ {name}", { name: k })}
          onClick={() => setList(list.filter((x) => x !== k))}><span data-notr>{k}</span>
          <PhIcon ph="x" size={12} /></button>))}</Pills>}
      <Field label="Thêm tên riêng, thuật ngữ" value={text} maxLength={400} onEnter={add}
        onChange={(v) => (v.endsWith(",") ? add() : setText(v))} />
    </Row>
  );
}
