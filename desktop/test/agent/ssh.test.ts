// SSH: đọc tên máy trong ~/.ssh/config, phân loại lệnh trên máy chủ, và menu SSH của khung Terminal với shell thật (ssh
// ở đây là một hàm trong .zshrc của thư mục nhà thử, in lại đúng tham số nhận được).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { chromium } from "playwright-core";
import { classifyCommand, commandTaints } from "../../src/agent/shell/classify";
import { PtyClient } from "../../src/agent/shell/ptyclient";
import { openSsh, sshHosts, sshTarget } from "../../src/agent/shell/ssh";
import { CHROME, noChrome, PanelRig } from "../panelrig";
import { forkPty, SCRIPTS, tmpDir } from "./helpers";

function home(config: string, extra: Record<string, string> = {}) {
  const h = tmpDir("ssh");
  for (const [f, s] of Object.entries({ config, ...extra })) {
    const p = path.join(h, ".ssh", f);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, s);
  }
  return h;
}

test("~/.ssh/config: tên máy, Include, bỏ mẫu, giá trị gặp trước thắng", () => {
  const h = home(`# ghi chú
Include conf.d/*.conf khong-co
Host web may-chu-2 *.noibo !cu
  HostName = web.example.com
  User "trien-khai"
  Port 2222
Host web
  User khac
Match host db exec "rm x"
  User khong-lay
Host -oProxyCommand=x a;b
Host *
  User moi-nguoi
`, { "conf.d/a.conf": "Host db\n\tHostname 10.0.0.5\nInclude a.conf\n", "conf.d/bo-qua.txt": "Host an\n" });
  assert.deepEqual(sshHosts(h), [
    { name: "db", host: "10.0.0.5", user: "", port: "" },
    { name: "web", host: "web.example.com", user: "trien-khai", port: "2222" },
    { name: "may-chu-2", host: "web.example.com", user: "trien-khai", port: "2222" },
  ]);
  assert.deepEqual(sshHosts(tmpDir("trống")), []);
});

test("địa chỉ gõ tay: chỉ tên máy, không thành tùy chọn hay lệnh", () => {
  assert.deepEqual(sshTarget(" an@may-chu.com:22 "), { host: "an@may-chu.com", port: "22" });
  assert.deepEqual(sshTarget("web"), { host: "web", port: "" });
  for (const s of ["-oProxyCommand=x", "a;b", "a b", "a$(x)", "a@-x", "a:0", "a:70000", "a\nb", ""])
    assert.equal(sshTarget(s), null, s);
});

const root = tmpDir("lam-viec");
const c = { cwd: root, roots: [{ root, mode: "rw" as const }], chat: "c1", deny: [] };
const one = (cmd: string) => {
  const s = classifyCommand(cmd, c);
  return s.find((x) => x.cls !== "exec") ?? s[0];
};

test("ssh: lệnh xem nhớ theo từng máy chủ, lệnh thay đổi hỏi mỗi lần", () => {
  for (const cmd of [
    "ssh web",
    "ssh web uptime",
    "ssh -o BatchMode=yes -o ConnectTimeout=5 web 'df -h && free -m'",
    "ssh web 'cd /srv/app && git log -3 | head'",
    "ssh web -- systemctl status nginx",
    "ssh web 'journalctl -u app -n 200 --no-pager | grep -i loi'",
    "ssh web 'docker ps && docker logs --tail 50 app'",
  ]) {
    const s = one(cmd);
    assert.deepEqual([s.cls, s.key, s.always], ["exec", "exec:ssh web", true], cmd);
    assert.ok(commandTaints(cmd, c), "đầu ra của máy chủ là nội dung bên ngoài");
  }
  assert.equal(one("ssh -p2222 -l an web uptime").key, "exec:ssh web -p 2222 -l an", "máy khác thì khóa khác");
  for (const cmd of [
    "ssh web 'systemctl restart nginx'",
    "ssh web 'docker logs app; reboot'",
    "ssh web 'echo x > /etc/motd'",
    "ssh web 'cat /etc/hosts | sh'",
    "ssh web 'sudo cat /etc/hosts'",
    "ssh web 'cat ~/.ssh/id_rsa'",
    "ssh web npm run deploy",
    "ssh web 'journalctl --vacuum-size=1M'",
    "ssh web -o ProxyCommand='touch x' uptime",
    "ssh -o StrictHostKeyChecking=no web uptime",
    "ssh -TA web uptime",
    "ssh -L 8080:localhost:80 web",
    "ssh -F ./la.conf web uptime",
    "ssh $MAY uptime",
    "ssh web $(cat lenh)",
    "echo 'rm -rf x' | ssh web",
    "ssh web < lenh.sh",
    "sshpass -p x ssh web uptime",
  ]) {
    const s = one(cmd);
    assert.deepEqual([s.cls, s.session, s.always], ["exec-danger", false, false], cmd);
  }
  const gone = one("ssh web 'cd /srv && rm -rf data' > ~/ra.txt");
  assert.equal(gone.irreversible, true);
  assert.match(gone.detail, /máy chủ web/);
});

test("khung Terminal: chọn máy chủ hay gõ địa chỉ thì ssh chạy trong tab mới", { skip: noChrome }, async () => {
  const h = home("Host web\n  HostName web.example.com\n  User trien-khai\nHost kho-du-lieu\n  HostName 10.0.0.5\n");
  fs.writeFileSync(path.join(h, ".zshrc"), "PROMPT='may %% '\nssh() { echo \"DA GOI [$*]\"; }\n");
  const pty = new PtyClient(forkPty());
  const base = { cwd: h, scripts: SCRIPTS(), env: { HOME: h, PATH: "/usr/bin:/bin", LANG: "en_US.UTF-8", USER: "thu",
    SHELL: "/bin/zsh" } };
  const rig = new PanelRig("terminal", "code-1");
  const str = (p: unknown, k: string) => String((p as Record<string, unknown>)[k] ?? "");
  let hosts = sshHosts(h);
  rig.handlers.set("terminal:tabs", () => pty.call({ op: "tabs" }));
  rig.handlers.set("terminal:folder", () => h);
  rig.handlers.set("terminal:open", () => pty.open({ ...base, title: "Terminal", chat: null }));
  rig.handlers.set("terminal:hosts", () => hosts);
  rig.handlers.set("terminal:ssh", (p) => {
    const t = sshTarget(str(p, "target"));
    if (!t) throw new Error("Địa chỉ không hợp lệ. Ví dụ: ten@may-chu.com:22");
    return openSsh(pty, base, t);
  });
  rig.handlers.set("terminal:resize", () => null);
  rig.handlers.set("terminal:input", (p) => pty.call({ op: "input", tab: str(p, "tab"), data: str(p, "data") }));
  rig.handlers.set("terminal:scrollback", (p) => pty.call({ op: "scrollback", tab: str(p, "tab") }));
  pty.on((e) => {
    // Như app: chữ của Terminal tới đúng lúc trang đang tải lại thì rơi, trang mới tự đọc lại từ đầu.
    if (e.ev === "data") rig.ipc().send("terminal", "pty:data", { tab: e.tab, data: e.data });
    else if (e.ev === "tabs") rig.ipc().send("terminal", "pty:tabs", e.list);
  });
  await rig.serve();
  const chrome = await chromium.launch({ executablePath: CHROME, headless: true });
  const shots = process.env.SSH_SHOTS;
  try {
    const p = await rig.open(chrome, "vi", "light", 420);
    rig.pages.push(p);
    const has = (s: string) => p.waitForFunction((x) => (document.querySelector(".xterm-rows") as HTMLElement | null)
      ?.innerText.replace(/\u00a0/g, " ").includes(x), s, { timeout: 15_000 });
    await has("may %");
    const btn = p.getByRole("button", { name: "SSH" });
    await btn.click();
    await p.getByRole("button", { name: /web trien-khai@web\.example\.com/ }).click();
    await has("DA GOI [web]");
    assert.equal(await p.locator(".tm-pop").count(), 0, "chọn xong thì menu đóng");
    assert.equal(await p.locator(".tm-tab.on").innerText(), "web");
    await btn.click();
    await p.keyboard.type("an@moi.example.com:2200");
    await p.keyboard.press("Enter");
    await has("DA GOI [-p 2200 an@moi.example.com]");
    await btn.click();
    await p.keyboard.type("-oProxyCommand=x");
    await p.keyboard.press("Enter");
    const err = () => p.evaluate(() => document.getElementById("err")!.textContent);
    await p.waitForFunction(() => document.getElementById("err")!.textContent);
    assert.equal(await err(), "Địa chỉ không hợp lệ. Ví dụ: ten@may-chu.com:22", "chỉ có lời của mình");
    await btn.click();
    assert.equal(await err(), "", "mở lại menu thì lỗi cũ hết");
    await p.keyboard.press("Escape");
    assert.equal(await p.locator(".tm-pop").count(), 0, "Escape đóng menu");
    for (let i = 0; i < 3; i++) {
      const n = await p.locator(".tm-tab").count();
      await p.getByRole("button", { name: "Tab mới" }).click();
      await p.waitForFunction((x) => document.querySelectorAll(".tm-tab").length > x, n);
    }
    const seen = await p.evaluate(() => {
      const r = document.querySelector(".tm-add")!.getBoundingClientRect();
      return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest(".tm-add") !== null
        && r.right <= innerWidth && getComputedStyle(document.body).fontFamily.startsWith("\"Google Sans Flex\"");
    });
    assert.ok(seen, "nhiều tab thì nút Tab mới vẫn bấm được; chữ dùng phông của sản phẩm");
    if (shots) await p.screenshot({ path: path.join(shots, "ssh-tab.png") });
    const tabs = await p.locator(".tm-tab").count();
    await Promise.all([p.waitForURL(/lang=en/), rig.push("shell:look", "en").catch(() => {})]);
    await p.getByRole("button", { name: "New tab" }).waitFor();
    await has("may %");
    assert.equal(await p.locator(".tm-tab").count(), tabs, "đổi ngôn ngữ không mở thêm shell");
    for (const [lang, theme, w] of [["vi", "light", 420], ["en", "dark", 320], ["en", "light", 760]] as const) {
      const q = await rig.open(chrome, lang, theme, w);
      await q.getByRole("button", { name: "SSH" }).click();
      await q.locator(".tm-hosts button").first().waitFor();
      const over = await q.evaluate(() => {
        const r = document.querySelector(".tm-pop")!.getBoundingClientRect();
        return document.documentElement.scrollWidth > innerWidth || r.left < 0 || r.right > innerWidth;
      });
      assert.equal(over, false, `${lang} ${w}: menu nằm trong khung`);
      if (shots) await q.screenshot({ path: path.join(shots, `ssh-${lang}-${theme}-${w}.png`) });
    }
    hosts = [];
    const q = await rig.open(chrome, "en", "dark", 420);
    await q.getByRole("button", { name: "SSH" }).click();
    await q.getByText("No servers in ~/.ssh/config yet.").waitFor();
    if (shots) await q.screenshot({ path: path.join(shots, "ssh-empty.png") });
  } finally {
    await chrome.close();
    rig.close();
    pty.close();
  }
});
