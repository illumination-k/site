// pnpm audit (high以上) の脆弱性を、lockfileとoverridesだけを書き換えて直す。
//
// 使い方: node .github/scripts/fix-audit.mjs <出力先ディレクトリ>
//   <出力先>/body.md      PRまたはIssueの本文
//   $GITHUB_OUTPUT        result=clean | fixed | unfixable
//
// 1. 指定範囲内の更新で直るものは lockfile だけを更新する
// 2. 残りは pnpm が提案する override を1件ずつ試し、解決できたものだけを残す
//
// 依存のコードを実行しないよう、常に --lockfile-only で動かす。
// `pnpm audit --fix=update` は実際に install してビルドスクリプトも走らせるので使わない。
// `pnpm audit --fix=override` は公開直後の版を minimumReleaseAgeExclude に足してしまうため、
// 提案された override だけを読み取り、ファイルへの書き込みは自前で行う。

import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const WORKSPACE = "pnpm-workspace.yaml";
const LOCKFILE = "pnpm-lock.yaml";
const LEVELS = ["high", "critical"];

const NAME_RE = /^(@[a-z0-9~][a-z0-9._~-]*\/)?[a-zA-Z0-9~][a-zA-Z0-9._~-]*$/;
const GHSA_RE = /^GHSA(-[a-z0-9]{4}){3}$/;
const OVERRIDE_KEY_RE = /^[@a-zA-Z0-9][^"'\\\n]*$/;
const OVERRIDE_VALUE_RE = /^[0-9a-zA-Z^~<>=|. -]+$/;

const advisoryId = (a) => `${a.ghsa} ${a.name}`;

/** pnpmを実行する。失敗しても例外にせず、出力と一緒に返す */
function pnpm(args) {
  try {
    const stdout = execFileSync("pnpm", args, {
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { ok: true, stdout, output: stdout };
  } catch (e) {
    const stdout = e.stdout ?? "";
    return { ok: false, stdout, output: `${stdout}\n${e.stderr ?? ""}\n${e.message}` };
  }
}

export function parseAdvisories(json) {
  const report = JSON.parse(json);
  if (typeof report.advisories !== "object" || report.advisories === null) {
    throw new Error("pnpm audit returned no advisories field");
  }
  const advisories = Object.values(report.advisories)
    .filter((a) => LEVELS.includes(a.severity))
    .map((a) => {
      if (!NAME_RE.test(a.module_name) || !GHSA_RE.test(a.github_advisory_id)) {
        throw new Error("pnpm audit returned an unexpected package name or advisory id");
      }
      return {
        name: a.module_name,
        ghsa: a.github_advisory_id,
        severity: a.severity,
        title: String(a.title),
        patched: a.patched_versions || null,
      };
    });
  // 同じアドバイザリが、影響するメジャーごとに分かれて返ることがある
  const merged = new Map();
  for (const a of advisories) {
    const known = merged.get(advisoryId(a));
    if (!known) merged.set(advisoryId(a), a);
    else known.patched ??= a.patched;
  }
  return [...merged.values()];
}

function audit() {
  // 脆弱性があると終了コードは1になる。レジストリの障害ではJSONにならず、ここで失敗する
  return parseAdvisories(pnpm(["audit", "--json"]).stdout);
}

/** overrides ブロックの行範囲 [start, end) */
function overridesRange(lines) {
  const start = lines.findIndex((l) => /^overrides:\s*$/.test(l));
  if (start === -1) return null;
  let end = start + 1;
  while (end < lines.length && /^ /.test(lines[end])) end++;
  return [start + 1, end];
}

function parseOverrideLine(line) {
  const m = line.match(/^ {2}(?:"([^"]+)"|'([^']+)'|([^\s"'#].*?)): +(.+?)\s*$/);
  if (!m) return null;
  return [m[1] ?? m[2] ?? m[3], m[4].replace(/^(["'])(.*)\1$/, "$2")];
}

export function parseOverrides(text) {
  const lines = text.split("\n");
  const range = overridesRange(lines);
  if (!range) return new Map();
  return new Map(lines.slice(...range).map(parseOverrideLine).filter(Boolean));
}

/** override名 (`parent>name@range` も含む) が指すパッケージ名 */
export function overrideTarget(key) {
  const last = key.replace(/^.*[^=<>\s]>(?=[@a-zA-Z])/, "");
  const at = last.indexOf("@", 1);
  return at === -1 ? last : last.slice(0, at);
}

/** overridesに1件だけ足すか、既存の行の値を置き換える。それ以外の行には触れない */
export function setOverride(text, key, value, comment) {
  if (!OVERRIDE_KEY_RE.test(key) || !OVERRIDE_VALUE_RE.test(value)) {
    throw new Error("pnpm proposed an override in an unexpected format");
  }
  const lines = text.split("\n");
  const entry = `  "${key}": "${value}"`;
  const range = overridesRange(lines);
  if (!range) {
    return `${text.replace(/\n*$/, "\n")}\noverrides:\n  # ${comment}\n${entry}\n`;
  }
  const [start, end] = range;
  for (let i = start; i < end; i++) {
    if (parseOverrideLine(lines[i])?.[0] === key) {
      lines[i] = entry;
      return lines.join("\n");
    }
  }
  lines.splice(end, 0, `  # ${comment}`, entry);
  return lines.join("\n");
}

export function lockedVersions(lockfile, name) {
  const versions = new Set();
  let inPackages = false;
  for (const line of lockfile.split("\n")) {
    if (/^\S/.test(line)) inPackages = line === "packages:";
    if (!inPackages) continue;
    const key = line.match(/^ {2}'?([^\s'].*?)'?:$/)?.[1];
    if (key?.startsWith(`${name}@`)) versions.add(key.slice(name.length + 1));
  }
  return [...versions];
}

export function explainFailure(output) {
  const errorCode = output.match(/ERR_PNPM_[A-Z_]+/)?.[0];
  if (errorCode === "ERR_PNPM_NO_MATURE_MATCHING_VERSION" || errorCode === "ERR_PNPM_STRICT_MIN_RELEASE_AGE_REQUIRES_SAVE") {
    return "修正版か、その依存が、公開から `minimumReleaseAge` の時間を過ぎていない";
  }
  if (errorCode === "ERR_PNPM_TRUST_DOWNGRADE") {
    return "修正版が `trustPolicy: no-downgrade` に反する";
  }
  return `修正版を入れると依存を解決できない (${errorCode ?? "原因はActionsのログを参照"})`;
}

/** 外から来た文字列を、メンションやリンクとして解釈されない形にする */
function code(text) {
  return `\`${text.replace(/[`|\r\n]+/g, " ").trim().slice(0, 200)}\``;
}

function advisoryItem(a) {
  return `[${a.ghsa}](https://github.com/advisories/${a.ghsa}) (${a.severity}) ${code(a.title)}`;
}

const major = (version) => version.split(".")[0];

export function renderBody({ fixed, unfixed, versions, runUrl }) {
  const out = [];
  if (fixed.length > 0) {
    out.push("`pnpm audit --audit-level=high` が落ちたので、自動で修正しました。", "", "### 直したもの", "");
    for (const name of new Set(fixed.map((a) => a.name))) {
      const { before, after } = versions[name];
      const jumped = after.length > 0 && before.some((b) => !after.some((v) => major(v) === major(b)));
      const to = after.length > 0 ? after.join(", ") : "依存から外れた";
      out.push(`- **${name}**: ${before.join(", ")} → ${to}${jumped ? " ⚠️ メジャー更新を含む" : ""}`);
      for (const a of fixed.filter((f) => f.name === name)) out.push(`  - ${advisoryItem(a)}`);
    }
    out.push("");
  } else {
    out.push("`pnpm audit --audit-level=high` が落ちましたが、自動では直せませんでした。", "");
  }
  if (unfixed.length > 0) {
    out.push("### 直せなかったもの", "");
    for (const a of unfixed) out.push(`- **${a.name}**: ${advisoryItem(a)}`, `  - 理由: ${a.reason}`);
    out.push("");
  }
  if (fixed.length > 0) {
    out.push(
      "### mergeの前に",
      "",
      "- CIは自動では始まりません。このPRの「Approve workflows to run」を押すと動きます。",
      "- 変更は `pnpm-lock.yaml` と、`pnpm-workspace.yaml` の `overrides` だけです。",
      "",
    );
  }
  out.push(`[この本文を作った実行](${runUrl})`, "");
  return out.join("\n");
}

function main(outDir) {
  const original = { workspace: readFileSync(WORKSPACE, "utf8"), lockfile: readFileSync(LOCKFILE, "utf8") };
  let good = { ...original };
  const failures = new Map();

  const restore = () => {
    writeFileSync(WORKSPACE, good.workspace);
    writeFileSync(LOCKFILE, good.lockfile);
  };
  /** lockfileを更新するコマンドを試し、失敗したら直前の状態に戻す */
  const attempt = (args, names) => {
    console.log(`$ pnpm ${args.join(" ")}`);
    const result = pnpm(args);
    if (result.ok) {
      good = { workspace: readFileSync(WORKSPACE, "utf8"), lockfile: readFileSync(LOCKFILE, "utf8") };
    } else {
      console.log(result.output);
      restore();
      for (const name of names) failures.set(name, explainFailure(result.output));
    }
    return result.ok;
  };

  const before = audit();
  console.log(`high以上のアドバイザリ: ${before.length}件`);

  if (before.length > 0) {
    const names = [...new Set(before.map((a) => a.name))];
    const update = ["update", "-r", "--depth", "Infinity", "--lockfile-only", "--no-save"];
    if (!attempt([...update, ...names], [])) {
      for (const name of names) attempt([...update, name], [name]);
    }

    const remaining = audit();
    if (remaining.length > 0) {
      const proposal = pnpm(["audit", "--fix=override", "--audit-level=high"]);
      const current = parseOverrides(good.workspace);
      const proposed = [...parseOverrides(readFileSync(WORKSPACE, "utf8"))].filter(([k, v]) => current.get(k) !== v);
      restore();
      if (proposed.length === 0) console.log(proposal.output);

      for (const [key, value] of proposed) {
        const name = overrideTarget(key);
        const ids = remaining.filter((a) => a.name === name).map((a) => a.ghsa);
        writeFileSync(WORKSPACE, setOverride(good.workspace, key, value, `${ids.join(" / ")} (${name})`));
        attempt(["install", "--lockfile-only", "--no-frozen-lockfile"], [name]);
      }
    }
  }

  const after = before.length > 0 ? audit() : [];
  const left = new Set(after.map(advisoryId));
  const fixed = before.filter((a) => !left.has(advisoryId(a)));
  const unfixed = after.map((a) => ({
    ...a,
    reason: a.patched === null
      ? "修正版がまだない"
      : (failures.get(a.name) ?? "範囲内の更新でも override でも解消しなかった"),
  }));
  // 1件も直らないなら、変更は残さない
  if (fixed.length === 0) {
    good = { ...original };
    restore();
  }

  const result = before.length === 0 ? "clean" : fixed.length > 0 ? "fixed" : "unfixable";
  const versions = Object.fromEntries(
    before.map(({ name }) => [
      name,
      { before: lockedVersions(original.lockfile, name), after: lockedVersions(good.lockfile, name) },
    ]),
  );
  const { GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_OUTPUT } = process.env;
  const runUrl = `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}`;

  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "body.md"), renderBody({ fixed, unfixed, versions, runUrl }));
  if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `result=${result}\n`);
  console.log(`result=${result} fixed=${fixed.length} unfixed=${unfixed.length}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) throw new Error("usage: fix-audit.mjs <output directory>");
  main(process.argv[2]);
}
