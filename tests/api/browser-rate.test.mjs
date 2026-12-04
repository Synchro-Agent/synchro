// Nhịp gửi hình video của trình duyệt Synchro theo mạng của người xem (workspace/browser-rate.mjs): đo băng thông từ
// khung đã được báo nhận, cổng gửi (80 ms trên đường đi, tối đa 2 khung), đứng đường, bậc chất lượng, thăm dò lên và
// trần VBV. Không cần máy chủ.
import { TIERS, createRate, tierFor, vbvFor } from "../../workspace/browser-rate.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x).slice(0, 400));
};
// Đồng hồ giả: mỗi bài tự đẩy thời gian.
const clock = () => { let t = 1_000_000; return { now: () => t, go: (ms) => { t += ms; } }; };
// Đường truyền giả bps byte / giây, trễ cố định rtt: gửi một khung, trả về lúc khung tới nơi (các khung nối đuôi nhau
// trên đường).
const link = (bps, rtt) => {
  let free = 0;
  return (at, bytes) => { free = Math.max(free, at) + (bytes / bps) * 1000; return free + rtt; };
};

console.log("1. Đo băng thông từ khung đã được báo nhận");
{
  const k = clock(), r = createRate({ now: k.now }), net = link(250_000, 40);
  // Hai khung 60 KB liền nhau (khung thứ hai xếp hàng sau khung đầu): mẫu vẫn ra gần đúng băng thông thật, không thấp
  // một nửa.
  const t0 = k.now();
  r.sent(1, 60_000); r.sent(2, 60_000);
  const a1 = net(t0, 60_000), a2 = net(t0, 60_000);
  k.go(a1 - t0); r.ack(1);
  k.go(a2 - a1); r.ack(2);
  ok(r.g > 180_000 && r.g <= 250_000, "2 Mbit/s: G ≈ 180–250 KB/s", r.g);
  ok(r.inflight === 0 && r.bytesInFlight === 0, "báo nhận hết: không còn gì trên đường", [r.inflight, r.bytesInFlight]);
}
{
  const k = clock(), r = createRate({ now: k.now });
  for (let i = 1; i <= 20; i++) { r.sent(i, 800); k.go(30); r.ack(i); k.go(100); }
  ok(r.g === 0, "khung nhỏ (gõ phím) không cho mẫu băng thông (chỉ nói về độ trễ)", r.g);
}

console.log("2. Cổng gửi: phần đang trên đường đi tới nơi trong 80 ms, tối đa 2 khung");
{
  const k = clock(), r = createRate({ now: k.now, initialG: 250_000 });
  ok(r.open(), "đường trống: gửi được");
  r.sent(1, 30_000);
  ok(!r.open(), "30 KB trên đường 250 KB/s (120 ms) > 80 ms: chờ", r.bytesInFlight);
  k.go(100); r.ack(1);
  r.sent(2, 10_000);
  ok(r.open(), "10 KB (40 ms): thêm được một khung");
  r.sent(3, 1000);
  ok(!r.open(), "đã 2 khung trên đường: chờ", r.inflight);
  const fast = createRate({ now: k.now, initialG: 50_000_000 });
  fast.sent(1, 300_000);
  ok(fast.open(), "mạng nhanh: khung khóa 300 KB không chặn khung kế");
}

console.log("3. Đứng đường: khung cũ nhất chưa được báo nhận quá 1 giây thì ngừng gửi");
{
  const k = clock(), r = createRate({ now: k.now, initialG: 50_000_000 });
  r.sent(1, 2000);
  k.go(900);
  ok(!r.stalled() && r.open(), "0,9 giây: chưa coi là đứng");
  k.go(200);
  ok(r.stalled() && !r.open(), "1,1 giây: đứng đường, không gửi thêm", r.oldest());
  r.ack(1);
  ok(!r.stalled() && r.open(), "thông lại: gửi tiếp");
  r.sent(2, 2000); k.go(12_000); r.forget(10_000);
  ok(r.inflight === 0, "khung không bao giờ được báo nhận (người xem đã đi) bị bỏ sau 10 giây", r.inflight);
}

console.log("4. Bậc chất lượng: hạ khi 2 lần đo cùng nói thấp (ngay nếu dưới nửa ngưỡng), nâng lại sau 2 giây");
{
  const tiers = [0, 10_000_000, 500_000, 200_000, 75_000].map(tierFor);
  ok(tiers.join() === "0,0,1,2,3", "bậc theo băng thông",
    tiers);
  ok(createRate({ initialG: 75_000 }).tier === 3, "kết nối mới bắt đầu ở bậc của lần xem trước");
  {
    const k0 = clock(), r0 = createRate({ now: k0.now, initialG: 5_000_000 });
    r0.sent(1, 150_000); k0.go(2000); r0.ack(1);
    ok(r0.tick() === null && r0.tier === 0, "một khung lớn tới muộn (một lần đo): chưa hạ", { tier: r0.tier, g: r0.g });
    r0.sent(2, 150_000); k0.go(2000); r0.ack(2);
    ok(r0.tick() === 3 && r0.tier === 3, "lần đo thứ hai cũng thấp (dưới nửa ngưỡng): hạ ngay, không chờ 2 giây",
      { tier: r0.tier, g: r0.g });
  }
  {
    // Mạng chậm vừa phải (500 KB/s, trên nửa ngưỡng T0): chờ 2 giây mới hạ.
    const k1 = clock(), r1 = createRate({ now: k1.now }), net1 = link(500_000, 20);
    let n1 = 0;
    const step = () => {
      const t = k1.now();
      r1.sent(++n1, 40_000); k1.go(net1(t, 40_000) - t); r1.ack(n1); k1.go(150);
      return r1.tick();
    };
    step(); step();
    ok(r1.tier === 0, "mạng chậm vừa (4 Mbit/s): chưa hạ ngay", { tier: r1.tier, g: r1.g });
    for (let i = 0; i < 12; i++) step();
    ok(r1.tier === 1, "4 Mbit/s kéo dài > 2 giây: xuống T1", { tier: r1.tier, g: r1.g });
  }
  const k = clock(), r = createRate({ now: k.now }), net = link(200_000, 40);
  let sq = 0;
  const big = (n) => {
    for (let i = 0; i < n; i++) { const t = k.now(); r.sent(++sq, 40_000); k.go(net(t, 40_000) - t); r.ack(sq); }
  };
  big(3); r.tick();
  ok(r.tier === 2, "2 Mbit/s ngay sau mạng nhanh (dưới nửa ngưỡng T0): xuống T2 ngay", { tier: r.tier, g: r.g });
  const fastNet = link(5_000_000, 10);
  const run = (ms) => {
    const end = k.now() + ms;
    while (k.now() < end) {
      const t = k.now();
      r.sent(++sq, 60_000); k.go(fastNet(t, 60_000) - t); r.ack(sq); k.go(200); r.tick();
    }
  };
  run(1000);
  ok(r.tier === 2, "mạng nhanh lại 1 giây: chưa nâng", r.tier);
  run(2000);
  ok(r.tier === 0, "nhanh lại 2 giây (đo được bằng khung lớn): lên thẳng T0", { tier: r.tier, g: r.g });
}

console.log("4b. Một lần chậm không làm mờ hình: khung tới muộn, mạng đứng 3 giây, máy người xem bận");
{
  const k = clock(), r = createRate({ now: k.now }), fast = link(6_000_000, 10);
  let sq = 0;
  const frame = (bytes, extra = 0, clientMs = 0) => {
    const t = k.now(); r.sent(++sq, bytes); k.go(fast(t, bytes) - t + extra); r.ack(sq, clientMs); r.tick();
  };
  for (let i = 0; i < 10; i++) { frame(60_000); k.go(100); }
  ok(r.tier === 0 && r.g > 2_000_000, "mạng nhanh: T0", { tier: r.tier, g: r.g });
  frame(60_000, 300); k.go(100);
  ok(r.tier === 0 && r.g > 2_000_000, "một khung 60 KB tới muộn 300 ms: vẫn T0, G không tụt", { tier: r.tier, g: r.g });
  for (let i = 0; i < 5; i++) { frame(60_000); k.go(100); }
  // Mạng đứng 3 giây với 2 khung trên đường: cả hai được báo nhận cùng lúc khi thông lại — một lần, không phải hai.
  const t0 = k.now();
  r.sent(++sq, 60_000); k.go(40); r.sent(++sq, 60_000);
  k.go(3000 - (k.now() - t0)); r.ack(sq - 1); k.go(5); r.ack(sq);
  for (let i = 0; i < 6; i++) { k.go(500); r.tick(); }
  ok(r.tier === 0, "mạng đứng 3 giây rồi thông: vẫn T0", { tier: r.tier, g: r.g });
  // Máy người xem bận 0,6 giây (khung nằm chờ giải mã): người xem báo thời gian chờ, không tính vào mạng.
  frame(60_000, 600, 600); k.go(100); frame(60_000, 600, 600);
  ok(r.tier === 0 && r.g > 2_000_000, "máy người xem bận (báo d = 600 ms) hai lần: vẫn T0", { tier: r.tier, g: r.g });
  // Hai lần chậm thật liền nhau (mạng chập chờn) thì được hạ, nhưng mạng nhanh lại là lên lại ngay.
  frame(60_000, 2000); k.go(300); frame(60_000, 2000); k.go(100);
  const low = r.tier;
  const tb = k.now();
  for (let i = 0; i < 40 && r.tier; i++) { frame(30_000); k.go(100); }
  const back = k.now() - tb;
  ok(low > 0 && r.tier === 0 && back <= 3000, "hai lần chậm thật: hạ; nhanh lại: về T0 trong 3 giây", { low, back });
  // Không còn khung lớn nào (chỉ gõ phím): G không kẹt ở số thấp cũ — mẫu nhỏ nâng được G.
  const r2 = createRate({ now: k.now, initialG: 200_000 });
  for (let i = 0; i < 40; i++) { r2.sent(i, 8000); k.go(5); r2.ack(i); k.go(120); r2.tick(); }
  ok(r2.tier === 0, "khung nhỏ tới nhanh (8 KB / 5 ms) sau khi G thấp: lên lại T0", { tier: r2.tier, g: r2.g });
}

console.log("4c. Thăm dò lên ở bậc thấp; thử hỏng thì lần sau chờ lâu hơn");
{
  // Mạng nhanh nhưng xa (khứ hồi 40 ms): khung nhỏ chỉ cho G ≈ 200 KB/s, thăm dò đưa lên lại T0.
  const k = clock(), r = createRate({ now: k.now, initialG: 75_000 });
  let sq = 0;
  for (let i = 0; i < 150 && r.tier > 0; i++) { r.sent(++sq, 8000); k.go(40); r.ack(sq); k.go(80); r.tick(); }
  ok(r.tier === 0, "chỉ có khung nhỏ, mọi khung tới nhanh: thăm dò lên tới T0 trong 18 giây", { tier: r.tier, g: r.g });
  // Mạng 1 Mbit/s thật: khung nhỏ tới nhanh nhưng khung lớn của bậc trên thì không — không nhảy lên xuống mãi.
  const k2 = clock(), r2 = createRate({ now: k2.now, initialG: 120_000 }), slow = link(125_000, 30);
  let n = 0, sw = 0;
  for (let i = 0; i < 600; i++) {
    const t = k2.now(), bytes = r2.tier <= 1 ? 40_000 : 8000;
    r2.sent(++n, bytes); k2.go(slow(t, bytes) - t); r2.ack(n); k2.go(60);
    if (r2.tick() != null) sw++;
  }
  ok(sw <= 10 && r2.tier === 2, "1 Mbit/s trong ~1 phút: đứng ở T2, ít lần đổi bậc", { sw, tier: r2.tier });
}

console.log("4d. Mạng nhanh nhưng xa (20 Mbit/s, khứ hồi 200 ms): không tụt bậc vì khứ hồi");
{
  const k = clock(), r = createRate({ now: k.now }), wan = link(2_500_000, 200);
  let sq = 0;
  // Khung nhỏ (làm nét, gõ phím) gửi khi đường trống cho biết khứ hồi nền.
  for (let i = 0; i < 5; i++) {
    const t = k.now(); r.sent(++sq, 18_000); k.go(wan(t, 18_000) - t); r.ack(sq); k.go(50);
  }
  for (let i = 0; i < 40; i++) {
    const t = k.now(); r.sent(++sq, 110_000); k.go(wan(t, 110_000) - t); r.ack(sq); r.tick(); k.go(30); r.tick();
  }
  ok(r.tier === 0 && r.g > 1_000_000, "khung cuộn 110 KB: vẫn T0, G > 1 MB/s", { tier: r.tier, g: r.g });
  // Mạng chậm thật nhưng xa (2 Mbit/s, khứ hồi 200 ms) vẫn đo ra chậm.
  const k2 = clock(), r2 = createRate({ now: k2.now }), slow = link(250_000, 200);
  for (let i = 0; i < 5; i++) {
    const t = k2.now(); r2.sent(++sq, 1500); k2.go(slow(t, 1500) - t); r2.ack(sq); k2.go(50);
  }
  for (let i = 0; i < 10; i++) {
    const t = k2.now(); r2.sent(++sq, 60_000); k2.go(slow(t, 60_000) - t); r2.ack(sq); r2.tick();
  }
  ok(r2.tier >= 1 && r2.g > 200_000 && r2.g < 300_000, "2 Mbit/s xa: G ≈ 250 KB/s (đo đúng, không thổi phồng)",
    { tier: r2.tier, g: r2.g });
}

console.log("5. Trần VBV theo bậc");
{
  ok(vbvFor(0, 50_000_000) === null, "T0 không giới hạn cỡ khung");
  const t2 = vbvFor(2, 200_000), t3 = vbvFor(3, 75_000);
  ok(t2 && t2.maxrate === 960 && t2.bufsize === 192 && t2.qpmax === 44,
    "T2 ở 200 KB/s: 960 kbit/s, bộ đệm 0,2 giây, QP tối đa 44 (không nhòe)", t2);
  ok(t3 && t3.bufsize * 1000 / 8 <= 12_000, "T3 ở 600 kbit/s: khung tối đa ~10 KB (tới nơi trong ~130 ms)", t3);
  ok(TIERS[2].dpr === 1.5 && TIERS[3].dpr === 1 && TIERS[2].fps === 12 && TIERS[3].fps === 8,
    "T2 12 khung / giây ở 1,5x, T3 8 khung / giây ở 1x");
}

console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
