"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Khung Dữ liệu của phiên trên đám mây: gắn trình xem dùng chung (shared/datagrid) với API của trang.
import { useEffect, useRef } from "react";
import { DATA_ICONS, DataExplorer, type DataApi, type DataSource } from "../../../shared/datagrid/explorer";
import "../../../shared/datagrid/datagrid.css";
import { DataFail } from "../../../shared/datagrid/types";
import * as I from "../../icons";
import { locale, tf, tr, useLangVer } from "../../i18n";
import { ls } from "../../userscope";
import { json } from "../../wsclient";
import type { PaneProps } from "../frame/panes";
import { postJson } from "./shareapi";

const apiOf = (sid: number): DataApi => {
  const ask = async <T,>(op: string, s?: DataSource, more?: object) => {
    const r = await postJson("/api/codedata", { op, sid, ...s, ...more });
    if (r.status === 422) {
      const { data } = await r.json() as { data?: { code: string; detail: string } };
      if (data) throw new DataFail(data.code, data.detail);
    }
    return json<T>(r);
  };
  return {
    sources: () => ask("sources"),
    tables: (s) => ask("tables", s),
    rows: (s, a) => ask("rows", s, a),
    query: (s, sql, offset) => ask("query", s, { sql, offset }),
    csv: async (s, a, name) => {
      const r = await ask<{ text: string; rows: number; cut: boolean }>("csv", s, a);
      const url = URL.createObjectURL(new Blob([r.text], { type: "text/csv;charset=utf-8" }));
      const link = Object.assign(document.createElement("a"), { href: url, download: name });
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      return r;
    },
  };
};
const past = (sid: number) => ({
  get: (): string[] => {
    try {
      const l: unknown = JSON.parse(ls.get(`codeSql:${sid}`) ?? "[]");
      return Array.isArray(l) ? l.filter((x) => typeof x === "string") : [];
    } catch (e) {
      console.warn("[data] danh sách câu đã chạy hỏng", e);
      return [];
    }
  },
  set: (l: string[]) => ls.set(`codeSql:${sid}`, JSON.stringify(l)),
});

export function DataPane({ sid, say, c }: PaneProps) {
  const box = useRef<HTMLDivElement>(null), icons = useRef<HTMLSpanElement>(null);
  // Trang đổi hàm này ở mỗi lần vẽ; trình xem chỉ dựng một lần cho mỗi phiên và ngôn ngữ.
  const host = useRef({ say, seed: c.seed });
  useEffect(() => { host.current = { say, seed: c.seed }; });
  const lang = useLangVer();
  useEffect(() => {
    if (!sid || !box.current) return;
    const x = new DataExplorer({
      api: apiOf(sid), t: (s, v) => (v ? tf(s, v) : tr(s)), cloud: true, history: past(sid),
      icon: (n) => icons.current?.querySelector(`[data-n="${n}"] svg`)?.cloneNode(true) ?? document.createTextNode(""),
      say: (m) => host.current.say(m), seed: (m) => host.current.seed(m), number: (n) => n.toLocaleString(locale()),
    });
    box.current.append(x.el);
    return () => x.destroy();
  }, [sid, lang]);
  return (
    <>
      <span ref={icons} hidden>{DATA_ICONS.map((n) => <span key={n} data-n={n}><I.Icon name={n} size={15} /></span>)}
      </span>
      <div ref={box} className="cs-data" data-notr data-testid="cs-data" />
    </>
  );
}
