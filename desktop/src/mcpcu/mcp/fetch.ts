// Tải gói .mcpb từ liên kết synchro://mcpb: chỉ https ở mọi bước, kể cả sau chuyển hướng (fetch tự theo chuyển hướng
// thì một máy chủ https có thể đẩy sang http và người ở giữa thay được gói).

/** Tải theo chuyển hướng bằng tay (tối đa 5 lần), từ chối ngay bước nào rời https. */
export async function fetchHttps(start: URL, fetcher: typeof fetch = fetch): Promise<Response> {
  let url = start;
  for (let hop = 0; hop <= 5; hop++) {
    if (url.protocol !== "https:") throw new Error(`Chuyển hướng sang ${url.protocol} bị từ chối; chỉ nhận https`);
    const res = await fetcher(url, { redirect: "manual", signal: AbortSignal.timeout(120_000) });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) throw new Error(`HTTP ${res.status} không có địa chỉ chuyển hướng`);
      await res.body?.cancel();
      url = new URL(loc, url);
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res;
  }
  throw new Error("Chuyển hướng quá nhiều lần");
}
