"use client";
// Tên hiển thị của các ứng dụng Composio, Zapier trong thẻ duyệt. Bảng tên dài nên tải khi có thẻ cần tới (cxcard.tsx).
import { appName } from "../shared/cxactions";

export const AppNames = ({ slugs }: { slugs: string[] }) => <>{slugs.map(appName).join(", ")}</>;
