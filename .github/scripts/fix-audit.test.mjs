// 実行: node --test .github/scripts/fix-audit.test.mjs
// pnpm と gh は偽物に差し替え、ネットワークには出ない

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { explainFailure, overrideTarget, parseAdvisories, renderBody, setOverride } from "./fix-audit.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));

const WORKSPACE = `packages:
  - web
overrides:
  # 既存のコメント
  "qs@<6.16.1": "^6.16.1"

minimumReleaseAge: 1440
`;

const advisory = (name, ghsa, patched) => ({
  module_name: name,
  github_advisory_id: ghsa,
  severity: "high",
  title: `${name} is broken @someone`,
  patched_versions: patched,
});
const MATURE = advisory("mature", "GHSA-aaaa-aaaa-aaaa", ">=2.0.0");
const FRESH = advisory("fresh", "GHSA-bbbb-bbbb-bbbb", ">=1.0.1");
const UNPATCHED = advisory("unpatched", "GHSA-cccc-cccc-cccc", null);

function executable(path, source) {
  writeFileSync(path, source);
  chmodSync(path, 0o755);
}

/** advisoriesを抱えたリポジトリと、偽のpnpmを用意して fix-audit.mjs を実行する */
function runFix(advisories, { registryDown = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "fix-audit-"));
  const bin = join(dir, "bin");
  const repo = join(dir, "repo");
  mkdirSync(bin);
  mkdirSync(repo);
  writeFileSync(join(repo, "pnpm-workspace.yaml"), WORKSPACE);
  writeFileSync(join(repo, "pnpm-lock.yaml"), "packages:\n\n  mature@1.0.0:\n\n  fresh@1.0.0:\n");
  executable(
    join(bin, "pnpm"),
    `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
const read = () => fs.readFileSync("pnpm-workspace.yaml", "utf8");
if (args.includes("--json")) {
  if (${registryDown}) { console.log("ERR_PNPM_AUDIT_BAD_RESPONSE"); process.exit(1); }
  const left = ${JSON.stringify(advisories)}.filter((a) => a.module_name !== "mature" || !read().includes("mature@"));
  console.log(JSON.stringify({ advisories: Object.fromEntries(left.map((a, i) => [i, a])) }));
  process.exit(left.length > 0 ? 1 : 0);
}
if (args.includes("--fix=override")) {
  const added = "\\n  mature@<2.0.0: ^2.0.0\\n  fresh@<1.0.1: ^1.0.1\\n";
  fs.writeFileSync("pnpm-workspace.yaml", read().replace("\\n\\nminimum", added + "\\nminimum") + "minimumReleaseAgeExclude:\\n  - fresh@1.0.1\\n");
}
if (args[0] === "install") {
  if (read().includes("fresh@")) { console.error("Error: ERR_PNPM_NO_MATURE_MATCHING_VERSION"); process.exit(1); }
  fs.writeFileSync("pnpm-lock.yaml", "packages:\\n\\n  mature@2.0.0:\\n\\n  fresh@1.0.0:\\n");
}
`,
  );
  const output = join(dir, "output");
  const run = spawnSync(process.execPath, [join(HERE, "fix-audit.mjs"), join(dir, "out")], {
    cwd: repo,
    encoding: "utf8",
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, GITHUB_OUTPUT: output },
  });
  const read = (path) => (existsSync(path) ? readFileSync(path, "utf8") : "");
  return {
    status: run.status,
    output: read(output),
    body: read(join(dir, "out", "body.md")),
    workspace: read(join(repo, "pnpm-workspace.yaml")),
    lockfile: read(join(repo, "pnpm-lock.yaml")),
  };
}

test("直せるものだけを直し、直せないものは理由と一緒に残す", () => {
  const r = runFix([MATURE, FRESH, UNPATCHED]);
  assert.equal(r.status, 0);
  assert.equal(r.output, "result=fixed\n");
  assert.equal(
    r.workspace,
    WORKSPACE.replace(
      "\n\nminimum",
      "\n  # GHSA-aaaa-aaaa-aaaa (mature)\n  \"mature@<2.0.0\": \"^2.0.0\"\n\nminimum",
    ),
  );
  assert.match(r.body, /\*\*mature\*\*: 1\.0\.0 → 2\.0\.0 ⚠️ メジャー更新/);
  assert.match(r.body, /\*\*fresh\*\*.*\n {2}- 理由: .*minimumReleaseAge/);
  assert.match(r.body, /\*\*unpatched\*\*.*\n {2}- 理由: 修正版がまだない/);
});

test("1件も直せなければ、ファイルを変えない", () => {
  const r = runFix([FRESH, UNPATCHED]);
  assert.equal(r.output, "result=unfixable\n");
  assert.equal(r.workspace, WORKSPACE);
  assert.match(r.lockfile, /mature@1\.0\.0/);
});

test("脆弱性がなければ何もしない", () => {
  const r = runFix([]);
  assert.equal(r.output, "result=clean\n");
  assert.equal(r.workspace, WORKSPACE);
});

test("レジストリの障害を「脆弱性なし」と扱わない", () => {
  const r = runFix([MATURE], { registryDown: true });
  assert.notEqual(r.status, 0);
  assert.equal(r.output, "");
});

test("既存のoverrideは値だけを置き換え、おかしな形式は拒む", () => {
  const updated = setOverride(WORKSPACE, "qs@<6.16.1", "^6.17.0", "unused");
  assert.equal(updated, WORKSPACE.replace("^6.16.1", "^6.17.0"));
  assert.throws(() => setOverride(WORKSPACE, "a\nallowBuilds", "^1.0.0", ""));
  assert.throws(() => setOverride(WORKSPACE, "a", "^1.0.0\nx: y", ""));
});

test("overrideのキーからパッケージ名を取り出す", () => {
  assert.equal(overrideTarget("domutils@>=1.3.0 <=4.0.2"), "domutils");
  assert.equal(overrideTarget("@scope/name@<1.0.0"), "@scope/name");
  assert.equal(overrideTarget("parent@1>child@<2.0.0"), "child");
  assert.equal(overrideTarget("plain"), "plain");
});

test("レジストリから来た名前やタイトルを、そのまま解釈しない", () => {
  const report = (a) => JSON.stringify({ advisories: { 1: a } });
  assert.throws(() => parseAdvisories(report({ ...MATURE, module_name: "--config.x=y" })));
  const [a] = parseAdvisories(report({ ...MATURE, title: "`x` @everyone\n# heading" }));
  const body = renderBody({ fixed: [], unfixed: [{ ...a, reason: "r" }], versions: {}, runUrl: "" });
  assert.match(body, /`x\s+@everyone # heading`/);
  assert.match(explainFailure("ERR_PNPM_TRUST_DOWNGRADE"), /trustPolicy/);
});

/** ローカルのbareリポジトリと偽のghで publish-audit-fix.sh を実行する */
function publisher() {
  const dir = mkdtempSync(join(tmpdir(), "publish-audit-"));
  const bin = join(dir, "bin");
  const repo = join(dir, "repo");
  const remote = join(dir, "o", "r.git");
  mkdirSync(bin);
  const git = (...args) =>
    execFileSync("git", ["-c", "user.name=human", "-c", "user.email=h@example.com", ...args], {
      cwd: repo,
      encoding: "utf8",
    }).trim();
  execFileSync("git", ["init", "-q", "--bare", remote]);
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  for (const f of ["pnpm-lock.yaml", "pnpm-workspace.yaml", "other"]) writeFileSync(join(repo, f), "old\n");
  git("add", "-A");
  git("commit", "-qm", "init");
  const log = join(dir, "gh.log");
  // 一覧の取得には $EXISTING を返し、書き込みは引数を記録する
  executable(
    join(bin, "gh"),
    `#!/usr/bin/env bash
case "$2" in *state=open*) printf '%s' "$EXISTING"; exit 0 ;; esac
echo "$*" >> ${log}
exit "\${GH_EXIT:-0}"
`,
  );
  const body = join(dir, "body.md");
  writeFileSync(body, "body\n");
  const run = (result, env = {}) => {
    writeFileSync(log, "");
    const r = spawnSync(join(HERE, "publish-audit-fix.sh"), [result, body], {
      cwd: repo,
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        EXISTING: "",
        GITHUB_REPOSITORY: "o/r",
        GITHUB_SERVER_URL: `file://${dir}`,
        ...env,
      },
    });
    return { status: r.status, stdout: r.stdout, stderr: r.stderr, calls: readFileSync(log, "utf8") };
  };
  const tip = () => execFileSync("git", ["-C", remote, "rev-parse", "bot/fix-audit"], { encoding: "utf8" }).trim();
  const edit = (text) => {
    git("switch", "-q", "main");
    writeFileSync(join(repo, "pnpm-lock.yaml"), text);
  };
  return { run, tip, edit, git, repo, remote };
}

test("PRを作り、次からは同じPRを更新する", () => {
  const p = publisher();
  p.edit("fixed\n");
  writeFileSync(join(p.repo, "other"), "変えてはいけないファイル\n");
  const first = p.run("fixed");
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.calls, /repos\/o\/r\/pulls -f title=.* -f head=bot\/fix-audit -f base=main/);
  const tip = p.tip();
  assert.equal(p.git("show", "--name-only", "--format=%an", tip), "github-actions[bot]\n\npnpm-lock.yaml");

  // 中身が同じなら、pushせずに本文だけを更新する
  p.git("checkout", "-q", "--", "other");
  p.edit("fixed\n");
  const same = p.run("fixed", { EXISTING: "7" });
  assert.equal(same.status, 0, same.stderr);
  assert.match(same.calls, /-X PATCH repos\/o\/r\/pulls\/7/);
  assert.equal(p.tip(), tip);

  // 中身が変われば、同じブランチを更新する
  p.git("checkout", "-q", "--", ".");
  p.edit("fixed again\n");
  assert.equal(p.run("fixed", { EXISTING: "7" }).status, 0);
  assert.notEqual(p.tip(), tip);
});

test("人のコミットがあるブランチは上書きしない", () => {
  const p = publisher();
  p.git("switch", "-qc", "human");
  p.git("commit", "-q", "--allow-empty", "-m", "by hand");
  p.git("push", "-q", p.remote, "HEAD:refs/heads/bot/fix-audit");
  const tip = p.tip();
  p.edit("fixed\n");
  const r = p.run("fixed", { EXISTING: "7" });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /人のコミット/);
  assert.equal(p.tip(), tip);
});

test("PRを作る権限がないときは、直す設定を知らせて失敗する", () => {
  const p = publisher();
  p.edit("fixed\n");
  const r = p.run("fixed", { GH_EXIT: "1" });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /Allow GitHub Actions to create and approve pull requests/);
});

test("直せないときはIssueを1つだけ使い、ジョブを失敗させる", () => {
  const p = publisher();
  const created = p.run("unfixable");
  assert.equal(created.status, 1);
  assert.match(created.calls, /repos\/o\/r\/issues -f title=/);
  const updated = p.run("unfixable", { EXISTING: "9" });
  assert.equal(updated.status, 1);
  assert.match(updated.calls, /-X PATCH repos\/o\/r\/issues\/9/);
});
