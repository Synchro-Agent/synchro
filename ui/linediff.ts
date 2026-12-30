// Khác biệt theo dòng (dãy con chung dài nhất). Mã dài quá thì so theo khối đầu / cuối giống nhau rồi coi phần giữa là thay hết.
export type DiffLine = { k: " " | "+" | "-"; t: string };
export function lineDiff(a: string, b: string): DiffLine[] {
  const A = a.split("\n"), B = b.split("\n");
  let s = 0; while (s < A.length && s < B.length && A[s] === B[s]) s++;
  let e = 0; while (e < A.length - s && e < B.length - s && A[A.length - 1 - e] === B[B.length - 1 - e]) e++;
  const a2 = A.slice(s, A.length - e), b2 = B.slice(s, B.length - e);
  const head: DiffLine[] = A.slice(0, s).map((t) => ({ k: " ", t })), tail: DiffLine[] = A.slice(A.length - e).map((t) => ({ k: " ", t }));
  if (a2.length * b2.length > 4_000_000) return [...head, ...a2.map((t) => ({ k: "-" as const, t })), ...b2.map((t) => ({ k: "+" as const, t })), ...tail];
  const n = a2.length, m = b2.length, L = new Int32Array((n + 1) * (m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i * (m + 1) + j] = a2[i] === b2[j] ? L[(i + 1) * (m + 1) + j + 1] + 1 : Math.max(L[(i + 1) * (m + 1) + j], L[i * (m + 1) + j + 1]);
  const mid: DiffLine[] = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a2[i] === b2[j]) { mid.push({ k: " ", t: a2[i] }); i++; j++; }
    else if (L[(i + 1) * (m + 1) + j] >= L[i * (m + 1) + j + 1]) mid.push({ k: "-", t: a2[i++] });
    else mid.push({ k: "+", t: b2[j++] });
  }
  while (i < n) mid.push({ k: "-", t: a2[i++] });
  while (j < m) mid.push({ k: "+", t: b2[j++] });
  return [...head, ...mid, ...tail];
}
