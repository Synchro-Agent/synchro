// Lệnh nào được chạy không cần hỏi ở chế độ "Hỏi trước" và "Tự sửa tệp", và "Luôn cho phép" mở rộng tới đâu.
import { loadTs } from "../lib/ts.mjs";

const M = await loadTs(["readcmd", "approvals"]);
const { readOnlyCmd, cmdKey, fetchesWeb } = M.readcmd, { needAsk } = M.approvals;
let pass = 0, fail = 0;
const ok = (c, n) => { c ? pass++ : fail++; if (!c) console.log("  ✗", n); };

const FREE = [
  "ls", "ls -la", "ls -la src/*.ts", "pwd", "cat a.ts | head -20", "head -n 5 a.ts", "wc -l a.ts 2>&1", "git status",
  "git status -sb", "git log -5", "git log --oneline -n 20 --author='A B'", "git diff HEAD",
  "git diff --stat HEAD~1 -- src/a.ts", "git show HEAD:a.ts", "git branch", "git branch -a",
  "git branch --contains HEAD", "git branch --show-current", "git tag", "git tag -l 'v1.*'", "git remote -v",
  "git remote get-url origin", "git --no-pager log -3", "git rev-parse --abbrev-ref HEAD", "git blame a.ts",
  "grep -rn \"foo$\" src", "grep -E 'a|b;c' x.ts", "rg -n 'env rm' src -g '*.ts'", "rg --files | wc -l",
  "fd -e ts src", "find . -name '*.ts' -not -path './node_modules/*'", "find . \\( -name a -o -name b \\) -type f",
  "find . -size -10k -mtime -7", "sort -rn a.txt | uniq -c | head", "jq -r '.name' package.json", "node -v",
  "npm --version", "python3 --version", "date +%Y-%m-%d", "echo \"giá 5$\"", "tree -L 2",
  "cat .env.example", "git show HEAD@{1}", "diff a b", "du -sh .",
];
const ASK = [
  "ls\nrm -rf src", "ls\r\nrm x", "ls; rm x", "ls && rm x", "ls || rm x", "ls & rm x", "ls | xargs rm", "ls | sh",
  "ls |& sh", "ls `rm x`", "echo $(rm x)", "echo \"$(rm x)\"", "echo \"`rm x`\"", "cat <(rm x)", "echo a > b",
  "cat a >> b", "ls 2>&1x", "ls 2>b", "ls \\\n-la", "env rm -rf src", "env sh -c 'rm x'", "env", "printenv",
  "typeorm migration:revert", "treefmt", "catx", "./ls", "A=1 ls", "git branch -D main", "git branch moi",
  "git branch -m a b", "git branch --contains HEAD -D x", "git branch --edit-description", "git tag v2",
  "git tag -d v1", "git tag -l -d v1", "git remote set-url origin x", "git remote add a b", "git remote update",
  "git diff --output=a.ts", "git diff --outp=a.ts", "git log --output a", "git diff --ext-diff",
  "git -c core.pager='rm x' log", "git push", "git stash", "sort -o a.ts b.ts", "sort -oa.ts b", "sort --output=a b",
  "sort --outp=a b", "sort -no a b", "sort {-o,a} b", "sort * b", "sort --compress-program=./x a", "uniq a b",
  "uniq -- a b", "fd -x rm", "fd . -X rm", "fd --exec rm", "tree -o a", "tree -R -H . -L 1", "find . -delete",
  "find . -exec rm {} +", "find . -execdir rm x", "find . -ok rm x", "find . -fprint a", "find . -fls a",
  "find . -fprintf a b", "rg --pre ./x a", "rg --hostname-bin ./x a", "rg -z a", "file -C -m x",
  "date -s 2020-01-01", "date 010100002020", "cat .env", "cat a/.env.local", "git show HEAD:.env",
  "cat ~/.ssh/id_rsa", "cat /proc/self/environ", "jq -n env", "jq -n '$ENV.A'", "cat $HOME/a", "echo \"$A\"", "ls '",
  "ls \"", "ls \\", "ls |", "| ls", "", "less +'!rm x' a", "node a.js",
  "node -v a.js", "python3 -c 'x'", "\"env\" rm x", "ca\\t .env",
];
// Hay gặp hằng ngày: hỏi thì phiền mà không an toàn hơn.
FREE.push(
  "grep -rn foo src 2>/dev/null | head", "ls && git status", "git status && git diff", "ls; pwd", "ls || true",
  "ls\npwd", "cd src && ls -la", "test -f a.ts && cat a.ts", "sed -n '1,80p' a.ts", "sed -n 12p a.ts", "git reflog",
  "git stash list", "git worktree list", "git config --get user.name", "git grep -n foo", "git cat-file -p HEAD",
  "git merge-base main HEAD", "git log -L1,5:a.ts", "sort -t, -k2,2n a", 
  "jq -r '.jobs.build.env' a", "basename a/b.ts", "find . -newermt 2026-01-01", "rg --max-columns 200 foo",
  "tsc --version", "ls # xem thư mục", "git log '@{upstream}..HEAD'", "git log @{upstream}..HEAD", "printf '%s\\n' a",
  "cat ../a.ts",  "cat src/environment.ts", "git log -- src",
);
// Các cách lách đã chạy thật trong thư mục thử.
ASK.push(
  "ls # '\nrm x #'", "echo \"$\\\n(rm x)\"", "echo \"$\\\nA\"", "cat \".en\\\nv\"", "printf -v 'a[$(rm x)]' x",
  "printf -- -v", "cat\u00a0a.ts", "ls\u200b", "ls\u000b", "find t \"\"*ete", "sort \"\"*", "git log \"\"*",
  "sort ''*", "printf * x", "rg -g -- --pre=./x hidden a", "rg -e -- --pre=./x a",
  "git blame --since -- --output=V a", "git log -L -- --output=V", "tree -I -- -o a.ts", "git log -- *.ts",
  "uniq W@{1,2}", "cat @{,/../.env}", "cat .env*", "cat .en?", "cat .en[v]", "cat .e*", "tail -n 5 .env*",
  "cat a/.e*", "cat /proc/self/enviro?", "cat /proc/*/enviro?", "grep -ra . /proc/self/", "rg -uuu . /proc/self",
  "cat /pro?/self/enviro?", "grep -ra . /", "rg . ../../../..", "grep -r . //", "cd / && cat a",
  "cd /proc/self && grep -a . maps", "jq -n 'include \"m\" {search:\"./\"}; f'", "jq -n '. | env'", "jq '[.,env]' a",
  "cat ~/.config/gh/hosts.yml", "cat ~/.docker/config.json", "cat ~/.codex/auth.json",
  "cat ~/.claude/.credentials.json", "cat .env-prod", "npm view foo", "yarn -v", "pnpm -v", "go version",
  "git config http.extraheader", "git config --get http.extraheader", "git config --get user.name x",
  "git config core.fsmonitor ./x", "git grep -O./x foo", "git grep --open-files-in-pager=./x foo", "git stash",
  "git stash clear", "git reflog expire --all", "git reflog delete x", "git worktree add a",
  "git submodule foreach 'rm x'", "cd evil && git status", "cd .. && ls", "sed -n '1e rm x' a", "sed -n 1p -i a",
  "sed -i d a", "sed -n '1w b' a", "test -v 'a[$(rm x)]'", "ls;", "ls && rm x", "ls; { rm x; }", "ls 2>/dev/null2",
  "ls &>/dev/null",  "date -f a", "date --set=x", "awk 'BEGIN{system(\"rm x\")}'", "! rm x",
  "2>/dev/null rm x",
);
// Vòng soát thứ hai.
ASK.push("printf %n 'a[$(rm x)]'", "printf '%5n' a");
FREE.push(
  "ls 2> /dev/null", "ls >/dev/null", "ls > /dev/null 2>&1", "# liệt kê\nls", "ls\n\ngit status", "ls &&\nls",
  "ls\n# hết", "echo \"mã $?\"", "echo $?", "sort -t , -k2 a", "sed -n '$p' a", "sed -n '1,5p;10,12p' a",
  "git stash show -p", "git --version", "git show-ref", "git for-each-ref", "git rev-parse HEAD^{commit}",
  "git check-ignore a", "rg --column foo", "jq --version", "seq 3", "ls ..", "cat ../a.ts", "ls /", "find / -name a",
);
ASK.push(
  "uniq a*", "uniq -c log.*", "npm ls", "cat ../../../../pro?/self/enviro?", "cat ~/../../pro?/1/enviro?",
  "cat /./pro?/self/enviro?", "cat /usr/../pro?/self/enviro?", "cd /// && cat a", "cd /././ && cat a",
  "cd ~ && cat a", "cd src && cat ../../a", "grep -ra K ~/../..", "grep -ra K /home/..", "grep -ra K ~",
  "grep -ra K /root", "diff -r / a", "git diff /home/.. a", "grep -r a ../..", "jq -n '$ ENV'", "jq -n '$#\nENV'",
  "git log --format=%G?", "git branch --format='%(signature)'", "cat .env~", "cat id_rsa*", "cat server.pe?",
  "cat .pypirc", "cat .yarnrc.yml", "ls ;; ls", "ls |", "ls\n;ls", "ls;", "# chỉ chú thích", "echo ${A}",
  "echo \"${A}\"", "echo $'a'", "echo $[1]", "ls > /dev/nullx", "ls > /dev/null/../a", "ls 3>/dev/null",
  "git stash show a b",
);
for (const c of FREE) ok(readOnlyCmd(c), `không cần hỏi: ${JSON.stringify(c)}`);
for (const c of ASK) ok(!readOnlyCmd(c), `phải hỏi: ${JSON.stringify(c)}`);

// "Luôn cho phép" một lệnh không mở đường cho lệnh khác đi kèm.
const allowed = (first, then) => !needAsk({ mode: "ask", allow: [cmdKey(first)] }, "bash", { command: then });
ok(allowed("npm test", "npm test -- --watch=false"), "cùng chương trình: không hỏi lại");
ok(allowed("npm run lint", "npm run lint -- --fix"), "cùng script npm: không hỏi lại");
ok(allowed("git commit -m a", "git commit -m b"), "git commit: không hỏi lại");
ok(allowed("npx tsc", "npx tsc --noEmit") && allowed("mkdir a", "mkdir -p b/c"), "npx tsc, mkdir: không hỏi lại");
ok(allowed("node --test", "node --test") && allowed("echo 1 > a", "echo 1 > a"), "đúng lệnh đó: không hỏi lại");
ok(allowed("cd a && npm test", "cd a && npm test"), "đúng lệnh nhiều bước đã cho phép: không hỏi lại");
for (const [a, b] of [
  ["npm test", "npm test; rm -rf src"], ["npm test", "npm test\nrm -rf src"], ["npm test", "npm run deploy"],
  ["echo a > b", "echo $(rm x)"], ["cd a && npm test", "cd a && rm x"], ["env A=1 npm test", "env rm x"],
  ["/usr/bin/env a", "/usr/bin/env rm x"], ["A=1 npm test", "A=1 rm x"],
  ["git -c a=b log", "git -c core.pager=x log"], ["sh a.sh", "sh b.sh"], ["\"env\" a", "\"env\" rm x"],
  ["npm test", "npm test # '\nrm -rf src #'"], ["npm test", "npm test \"$\\\n(rm x)\""],
  ["2>/dev/null x", "2>/dev/null rm x"], ["! grep -q a b", "! rm x"], ["$X ls", "$X rm"],
  ["find . -name *.ts", "find . -name x -exec rm x +"], ["sed -i s/a/b/ a", "sed -i d a"],
  ["awk '{print $1}' a", "awk 'BEGIN{system(\"rm x\")}'"], ["rg --colors a b", "rg --pre ./x foo"],
  ["npm run lint", "npm run deploy"], ["npm exec tsc", "npm exec -- rm x"], ["pnpm test", "pnpm exec rm x"],
  ["yarn build", "yarn dlx x"], ["bun test", "bun -e x"], ["git config a.b c", "git config core.fsmonitor ./x"],
  ["git stash", "git stash clear"], ["git branch moi", "git branch -D main"], ["git push", "git push --force"],
  ["docker ps", "docker run x"], [". a.sh", ". b.sh"], ["npm\u00a0test", "npm\u00a0test x"],
  ["npm test", "npm test $'\\'' ; rm x #'"], ["npm test", "npm test \"${x:-\"'\"}\" ; rm x #'"],
  ["npm test", "npm test --script-shell=./x"], ["npm test", "npm test \"--script-shell\"=./x"], ["npm test", "npm test -C x"],
  ["npm pkg get name", "npm pkg set scripts.test=x"], ["test a = b", "test -v 'a[$(rm x)]'"], ["let a", "let b"],
  ["tar tf a.tar", "tar xf a.tar --to-command=./x"], ["go test", "go run ./x"], ["cargo test", "cargo run"],
  ["make test", "make deploy"], ["pip list", "pip install x"], ["gh pr view", "gh auth token"], ["rm a", "rm -rf src"],
  ["git checkout main", "git checkout -- ."],
  // Tham số quyết định lệnh làm gì, hay ghi đè tệp nào.
  ["node --test", "node -e \"require('fs').rmSync('build',{recursive:true})\""], ["python3 a.py", "python3 b.py"],
  ["echo 1 > a", "echo 2 > b"], ["mv a b", "mv build /tmp/x"], ["cp a b", "cp /dev/null src/app.ts"],
  ["npm test", "npm test > src/app.ts"], ["touch a", "touch a > b"], ["npm test", "npm test -- $X"],
  ["npx rimraf tmp", "npx rimraf src"], ["npx tsx a.ts", "npx tsx b.ts"],
  ["go test ./...", "go test -exec 'rm -rf build' ./..."], ["go build", "go build -toolexec=./x"],
  ["go vet", "go vet -vettool=./x"], ["cargo test", "cargo test --config target.x.runner='rm'"],
]) ok(!allowed(a, b), `cho phép ${JSON.stringify(a)} rồi vẫn hỏi ${JSON.stringify(b)}`);
ok(needAsk({ mode: "edits", allow: [] }, "bash", { command: "ls\nrm -rf src" })?.detail === "ls\nrm -rf src",
  "Tự sửa tệp: hỏi và hiện đủ lệnh");
ok(needAsk({ mode: "auto", allow: [] }, "bash", { command: "rm x" }) === null, "Tự động: không hỏi");

// Script của skill: mỗi script một khóa.
const script = (allow, name, path) => needAsk({ mode: "ask", allow }, "run_skill_script", { name, path });
const one = script([], "a", "x.py").key;
ok(!script([one], "a", "x.py") && script([one], "a", "y.py") && script([one], "b", "x.py"),
  "luôn cho phép một script không mở đường cho script khác");

// Cấu hình của git chỉ định được chương trình để chạy: "được sửa tệp" không bao gồm nó.
const write = (path, mode = "edits", allow = ["edit"]) => needAsk({ mode, allow }, "write_file", { path, content: "" });
for (const p of [".git/config", "./.git/config", "a/../.git/config", ".git/hooks/pre-commit", "sub/.git", ".GIT/config",
  "HEAD", "sub/HEAD", "HEAD/.", "sub/HEAD/", "HEAD\\"]) {
  ok(write(p)?.once && write(p, "ask")?.once && !write(p, "auto"), `ghi ${p}: luôn hỏi, trừ Tự động`);
}
for (const p of [".gitignore", ".github/workflows/a.yml", "src/HEADER.md", "a.git.ts"]) {
  ok(!write(p) && write(p, "ask", []), `ghi ${p}: như tệp thường`);
}

// Lệnh mang chữ của người lạ về cho model đọc.
for (const c of ["curl https://a.example/x", "cd web && curl -s https://a.example", "wget -qO- a.example",
  "gh issue view 3", "bash -c 'curl -s https://a.example'", "T=1 curl a.example", "echo $(curl -s $URL)", "curl localhost:3000; curl https://a.example", "/usr/bin/curl a.example",
  "curl https://a.example/localhost"]) ok(fetchesWeb(c), `đọc từ mạng: ${c}`);
for (const c of ["curl -s localhost:3000/api", "curl http://127.0.0.1:8080", "curl http://app.localhost:3000 -d '{}'",
  "npm test", "grep -r curl src", "git pull", "cat curl.md", "node http-server.js"]) {
  ok(!fetchesWeb(c), `không phải đọc từ mạng: ${c}`);
}

console.log(`${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
