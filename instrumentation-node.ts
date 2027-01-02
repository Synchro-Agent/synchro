// Chạy một lần khi máy chủ Next khởi động: chạy lại các lượt trả lời bị gián đoạn khi máy chủ tắt,
// bật bộ hẹn giờ tác vụ nền, và cài sẵn các plugin studio cho cả tổ chức nếu chưa từng cài.
// Deploy xanh/lam (docs/van-hanh.md): việc nền chỉ chạy ở tiến trình primary (server/role.ts). Một tiến trình (SYNCHRO_ROLE trống) là primary ngay;
// bản mới (SYNCHRO_ROLE=secondary) chỉ phục vụ yêu cầu tới khi nginx đã chuyển sang nó và bản cũ đã thoát, rồi mới chạy các việc dưới đây đúng một lần.
// Chỉ chạy ở runtime Node: instrumentation.ts nạp tệp này sau khi đã kiểm NEXT_RUNTIME.
export async function registerNode() {
  // Lỗi máy chủ hiện ở Cài đặt → Sức khỏe hệ thống; bật sớm nhất để không sót lỗi lúc khởi động.
  const ops = await import("./server/ops");
  ops.captureConsole();
  // Độ trễ vòng lặp sự kiện: dòng [timing] loop mỗi 60 giây, số mới nhất ở Cài đặt → Sức khỏe hệ thống (server/loopdelay.ts).
  (await import("./server/loopdelay")).startLoopMonitor(Number(process.env.SYNCHRO_LOOP_LOG_MS) || 60_000);
  // Tắt êm (NEXT_MANUAL_SIG_HANDLE, ecosystem.config.cjs): SIGTERM → lượt mới nhận 503 + Retry-After, chờ tối đa 25
  // giây cho lượt đang chạy, dừng litestream, nhường vai cho bản mới, chờ nốt yêu cầu dài, thoát.
  const { installShutdown, longJobs, onDrain } = await import("./server/drain");
  const { releasePrimary, startRole, takenOver } = await import("./server/role");
  // Lượt chat và lượt Code đang chạy (RunService, server/runs/): một bản đồ lượt sống dùng chung qua globalThis giữa các gói route.
  let busy = () => 0, describe = () => "0 lượt", handOver = async () => {};
  void import("./server/runs/service").then(({ RunService: rs }) => {
    busy = rs.busy;
    handOver = () => rs.handOver();
    describe = rs.describe;
  }).catch((e) => console.error("[deploy]", e));
  installShutdown({
    busy: () => busy(),
    describe: () => describe() + (longJobs() ? `, ${longJobs()} yêu cầu dài` : ""),
    timeoutMs: Number(process.env.SYNCHRO_DRAIN_MS) || undefined,
    takenOver,
    stop: async () => {
      const { stopLitestream } = await import("./server/litestream");
      try { await Promise.all([handOver(), stopLitestream()]); } finally { releasePrimary(); }
    },
  });
  // Ở mọi tiến trình (kể cả secondary): bảng chat sẵn sàng cho yêu cầu đầu tiên.
  setTimeout(async () => {
    try {
      await import("./server/chatengine");
      // Bảng + chỉ mục phủ của đoạn chat: dựng sẵn ở đây để lần /api/chats đầu sau deploy không dựng chỉ mục đồng bộ giữa lúc có tải (A2).
      (await import("./server/chatstore")).ensureStore();
      // Cô lập engine (bwrap) trên production: mặc định chỉ cảnh báo, chỉ chặn khởi động khi SYNCHRO_REQUIRE_BWRAP=1.
      // Ở mọi tiến trình: secondary cũng chạy CLI cho lượt của người dùng ngay khi nginx chuyển sang nó.
      (await import("./server/ai/cli_runtime")).assertSandboxReady();
      // Kho skill, đăng nhập gói của người có lượt đang dở: xong trước khi chạy lại lượt của họ (primaryDuties), và ở
      // deploy xanh/lam là trước khi nginx chuyển sang bản này.
      await (await import("./server/bootready")).bootReady();
    } catch (e) { console.error("[runs]", e); }
    // Kiểm tra sẵn trạng thái đăng nhập gói (Claude, ChatGPT, Gemini, Grok) của mọi người, ai dùng gần đây trước: người
    // mở trang đầu tiên sau deploy không phải chờ CLI mới thấy danh sách model. Chỉ đọc, chạy ở mọi tiến trình.
    try {
      const { recentUsers } = await import("./server/bootready");
      await (await import("./server/ai/cli_auth")).warmStatuses(recentUsers());
    } catch (e) { console.error("[engines]", e); }
  }, 1500);
  startRole(() => primaryDuties(ops.noteBoot, onDrain));
}

/** Mọi việc chỉ được chạy ở một tiến trình: gọi đúng một lần, lúc khởi động (một tiến trình) hoặc khi secondary nhận vai primary. */
function primaryDuties(noteBoot: (detail?: string) => void, onDrain: (f: () => void) => void) {
  noteBoot(process.env.SYNCHRO_COLOR ?? "");
  // Sao lưu liên tục lên Cloudflare R2 (Cài đặt → Sức khỏe hệ thống): chỉ chạy khi quản trị viên đã bật và máy có litestream.
  setTimeout(() => { import("./server/litestream").then((m) => m.startOnBoot()).catch((e) => console.error("[backup]", e)); }, 3000);
  setTimeout(async () => {
    try {
      await import("./server/chatengine");
      // F4: SYNCHRO_REQUIRE_BWRAP=1 mà máy chưa có bwrap thì không mở việc nền nào chạy CLI (chạy lại lượt, bộ hẹn giờ, PR watch, cập nhật CLI).
      (await import("./server/ai/cli_runtime")).assertSandboxReady();
      // CLI mồ côi của máy chủ trước phải dừng trước khi chạy lại lượt của nó, không để hai lần chạy cùng tiêu hạn mức.
      const orphans = (await import("./server/ai/cli_runtime")).sweepOrphanClis();
      if (orphans) console.log(`[cli] đã dừng ${orphans} CLI mồ côi`);
      const { resumeInterrupted } = await import("./server/runs");
      const ready = (await import("./server/bootready")).bootReady();
      const n = resumeInterrupted(ready);
      if (n) console.log(`[runs] chạy lại ${n} lượt bị gián đoạn`);
      // Bộ hẹn giờ tác vụ nền (mỗi 30 giây xem tác vụ nào đến hạn). Tắt êm thì dừng ngay: không mở việc tự động mới trong lúc chờ.
      const tasks = await import("./server/tasks");
      // Việc đến hạn đúng lúc khởi động cũng chờ máy nóng.
      const { isStopping } = await import("./server/drain");
      void ready.then(() => {
        if (!isStopping()) tasks.startScheduler(Number(process.env.SYNCHRO_TASK_TICK_MS) || 30_000);
      });
      onDrain(tasks.stopScheduler);
      // Bộ não tổng hợp: chưng cất đoạn chat theo nhịp của bộ hẹn giờ.
      await import("./server/brain");
      // Connector: kiểm tra lại ở nền theo nhịp của bộ hẹn giờ (công cụ mới, token bị thu hồi, giữ refresh token còn sống).
      const { onTick } = tasks;
      const { recheckConnectors } = await import("./server/connectors");
      // Vấn đề nghiêm trọng (đĩa, thư, sao lưu, nhiều người mất đăng nhập gói): báo quản trị viên, kiểm tra mỗi giờ.
      let opsAt = 0;
      onTick("ops", (now) => { if (now - opsAt < 3_600_000) return; opsAt = now; void import("./server/ops").then((m) => m.opsWatch()).catch((e) => console.error("[ops]", e)); });
      // Dọn mỗi ngày những gì đã hứa giữ có hạn: tệp do code tạo, lượt chạy, kết quả công cụ. Máy chủ có thể chạy hàng tháng không khởi động lại.
      let sweptAt = Date.now();
      onTick("sweep", (now) => {
        if (now - sweptAt < 86_400_000) return;
        sweptAt = now;
        void Promise.all([import("./server/outputs"), import("./server/runs"), import("./server/refs")]).then(([o, r, f]) => { o.sweepOutputs(); r.sweepRuns(); f.sweepRefs(); }).catch((e) => console.error("[sweep]", e));
        void import("./server/appfiles").then((m) => m.sweepSites()).catch((e) => console.error("[sweep]", e));
        void import("./server/sharestore").then((m) => m.sweepShares()).catch((e) => console.error("[sweep]", e));
        // Dọn phiên đã hết hạn còn đọng lại (phiên trượt phần lớn tự hết, nhưng phiên bỏ không thì không).
        void import("./server/authstore").then((a) => { const n = a.sweepSessions(); if (n) console.log(`[sweep] đã xóa ${n} phiên hết hạn`); }).catch((e) => console.error("[sweep]", e));
      });
      // Giọng của tài khoản đã xóa mà lần xóa trên ElevenLabs bị lỗi: thử lại mỗi giờ.
      let voicePurgeAt = 0;
      onTick("voice-purge", (now) => { if (now - voicePurgeAt < 3_600_000) return; voicePurgeAt = now; void import("./server/speechapi").then((m) => m.retryVoicePurges()).catch((e) => console.error("[speech]", e));
        void import("./server/speechdict").then((m) => m.retryDictPurges()).catch((e) => console.error("[speech]", e)); });
      // Bộ nhớ của máy chủ: một dòng [timing] mem mỗi 30 phút (cả lần đầu ngay khi khởi động) để thấy nó có lớn dần không.
      const { sampleMem } = await import("./server/memstat");
      let memAt = 0;
      onTick("mem", (now) => { if (now - memAt < 30 * 60_000) return; memAt = now; sampleMem(); });
      onTick("connectors", (now) => { void recheckConnectors(now).catch((e) => console.error("[connectors]", e)); });
      // Model mới của các hãng: dò lúc khởi động (sau 1-3 phút) và mỗi 6 giờ, thử tự động rồi mới cho dùng (server/modelreg.ts).
      (await import("./server/modelreg")).scheduleDiscovery(onTick);
      // Speech tự theo ElevenLabs: model, giọng, tham số và công cụ mới (server/speechfollow.ts).
      (await import("./server/speechfollow")).scheduleSpeechFollow(onTick);
      (await import("./server/speechmore")).scheduleMore(onTick);
      // CLI của các gói: cập nhật hằng tuần lúc 04:00, kiểm tra trước khi dùng, tự trả về bản trước nếu lượt thật đầu tiên lỗi (server/ai/cliupdate.ts).
      (await import("./server/ai/cliupdate")).startCliUpdates();
      // Giữ kết nối GitHub luôn dùng được: làm mới token có hạn, dùng token định kỳ (mỗi 30 phút xem một lượt).
      const { keepLinksAlive } = await import("./server/github");
      const keep = () => keepLinksAlive().catch((e) => console.error("[github]", e));
      setTimeout(keep, 20_000);
      const keepTimer = setInterval(keep, 30 * 60_000);
      onDrain(() => clearInterval(keepTimer));
      // Pull request của Synchro Code: tự sửa CI lỗi / góp ý mới và tự lưu trữ phiên khi PR xong (theo cài đặt của từng người).
      (await import("./server/prwatch")).startPrWatch(Number(process.env.SYNCHRO_PR_TICK_MS) || 90_000);
    } catch (e) { console.error("[runs]", e); }
  }, 1500);
  // Tệp tạm của các lượt bị dừng đột ngột: dọn sau khi khởi động và mỗi ngày.
  const sweep = () => { import("./server/ai/cli_runtime").then((m) => m.sweepEngineTemp()).catch((e) => console.error("[engines]", e)); };
  setTimeout(sweep, 60_000); setInterval(sweep, 24 * 3600_000).unref?.();
  // Skill và plugin có từ trước khi có tính năng tự xếp mục: xếp vào Tài liệu / Trình bày / Thiết kế bằng bộ luật (model xếp lại khi
  // người dùng mở Kho kỹ năng hoặc lưu skill).
  // Lúc khởi động litestream (giây thứ 3) đang ghi bảng riêng của nó: SQLITE_BUSY / BUSY_SNAPSHOT (busy_timeout không chờ hộ) thì thử lại sau, tối đa 4 lần.
  const tagStudios = async (attempt: number) => {
    try { await (await import("./server/plugins")).ensurePluginTags(); (await import("./server/skillstore")).ensureAllStudioTags(); }
    catch (e) {
      const code = String((e as { code?: string })?.code ?? "");
      if (code.startsWith("SQLITE_BUSY") && attempt < 4) { setTimeout(() => void tagStudios(attempt + 1), 15_000 * attempt).unref?.(); return; }
      console.error("[skill-studio]", e);
    }
  };
  setTimeout(() => void tagStudios(1), 4000);
  // Cài sẵn 3 studio (tắt bằng SYNCHRO_DEFAULT_PLUGINS=0), rồi cập nhật studio đã cài theo danh mục mới (luôn chạy: chỉ đụng tới studio đã cài).
  setTimeout(() => {
    import("./server/plugins").then((m) => (process.env.SYNCHRO_DEFAULT_PLUGINS === "0" ? m.syncStudioCatalog : m.ensureDefaultPlugins)()).catch((e) => console.error("[plugins]", e));
  }, 5000);
  // Đang cài hàng loạt từ danh mục skill của Claude thì máy chủ khởi động lại: chạy tiếp phần còn lại.
  // Toàn bộ danh mục skill của Claude là skill mặc định: lần đầu và mỗi khi danh mục cập nhật, cài phần còn thiếu ở nền.
  setTimeout(() => { import("./server/plugjob").then((m) => { m.resumeJob(); m.ensureCatalogDefaults(); }).catch((e) => console.error("[plugins]", e)); }, 8000);
}
