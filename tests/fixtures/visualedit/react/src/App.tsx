import { useState } from "react";
import styles from "./hero.module.css";
import { cn } from "./lib";
import { plans } from "./data";

type Props<T> = { items: Array<T>; onPick?: (x: T) => void };

export function Pick<T>({ items }: Props<T>) {
  return items.length < 3 && items.length > 0 ? null : <hr />;
}

export default function App() {
  const [n, setN] = useState<number>(0);
  const half = n / 2, ok = /<p>/.test("x") && n < 4;
  return (
    <main className="mx-auto max-w-4xl p-6">
      {/* <h1>nháp</h1> */}
      <section className={styles.hero}>
        <h1 className="text-4xl font-semibold text-slate-900">Đặt hàng trong một phút</h1>
        <p style={{ color: "#475569", marginTop: 12 }}>Không cần tải ứng dụng &amp; không cần thẻ.</p>
      </section>
      <button className={cn("rounded-lg bg-blue-600 px-4 py-2 text-white", ok && "opacity-50")} onClick={() => setN(n + 1)}>
        Thử ngay {half}
      </button>
      <ul className="mt-8 grid gap-4">
        {plans.map((p) => (
          <li key={p.id} className="rounded-xl border p-4">
            <h3 className="font-medium">{p.name}</h3>
            <span className="text-sm">Mỗi tháng</span>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <a className="underline" href="/a">Xem thêm</a>
        <a className="underline" href="/b">Xem thêm</a>
      </div>
      {n > 1 && <p className="note">Đã bấm {`nhiều`} lần</p>}
      <footer className="foot">Mộc<br />Hà Nội</footer>
      <footer className="twice">Giống nhau</footer>
      <footer className="twice">Giống nhau</footer>
    </main>
  );
}
