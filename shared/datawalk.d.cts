// Kiểu của shared/datawalk.cjs (mã chạy nơi dự án nằm: workspace trên đám mây, máy Mac).
import type { DataConn, DataSources } from "./datagrid/types";
export type OpenConn = Omit<DataConn, "place"> & { pass: string; ssl: boolean };
export function sources(root: string): DataSources;
export function connOf(root: string, id: string): OpenConn | null;
export function isSqlite(file: string): boolean;
