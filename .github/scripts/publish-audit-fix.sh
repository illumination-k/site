#!/usr/bin/env bash
# fix-audit.mjs の結果をPR (直せたとき) またはIssue (1件も直せなかったとき) にする。
# すでに開いているものがあれば、新しく作らずに更新する。
#
# 使い方: publish-audit-fix.sh <fixed|unfixable> <body.md>
# 必要な環境変数: GH_TOKEN, GITHUB_REPOSITORY, GITHUB_SERVER_URL
set -euo pipefail

result="$1"
body="$2"

repo="$GITHUB_REPOSITORY"
owner="${repo%%/*}"
branch="bot/fix-audit"
bot="github-actions[bot]"
pr_title="脆弱性の自動修正 (pnpm audit)"
issue_title="pnpm auditの脆弱性を自動で直せませんでした"
files=(pnpm-lock.yaml pnpm-workspace.yaml)

if [ "$result" = "unfixable" ]; then
	number="$(gh api "repos/${repo}/issues?state=open&per_page=100" \
		--jq "[.[] | select(.pull_request == null and .user.login == \"${bot}\" and .title == \"${issue_title}\")][0].number // empty")"
	if [ -n "$number" ]; then
		gh api -X PATCH "repos/${repo}/issues/${number}" -F "body=@${body}" --jq .html_url
	else
		gh api "repos/${repo}/issues" -f "title=${issue_title}" -F "body=@${body}" --jq .html_url
	fi
	echo "::error::high以上の脆弱性を自動では直せませんでした。Issueを見てください"
	exit 1
fi

git_auth=(-c "credential.helper=" -c "credential.helper=!gh auth git-credential")
remote="${GITHUB_SERVER_URL}/${repo}.git"

push=true
tip="$(git "${git_auth[@]}" ls-remote "$remote" "refs/heads/${branch}")"
if [ -n "$tip" ]; then
	git "${git_auth[@]}" fetch --quiet --depth=1 "$remote" "refs/heads/${branch}"
	last_author="$(git log -1 --format=%an FETCH_HEAD)"
	if [ "$last_author" != "$bot" ]; then
		echo "::error::${branch} に人のコミットがあるので上書きしません。PRを閉じてブランチを消すと、次の実行で作り直します"
		exit 1
	fi
	# 中身が同じならpushしない (pushのたびにCIの承認がやり直しになるため)
	if git diff --quiet FETCH_HEAD -- "${files[@]}"; then
		push=false
	fi
fi

if [ "$push" = true ]; then
	git switch --quiet -C "$branch"
	git add -- "${files[@]}"
	# mise installが入れるpre-commit hookは通さない。生成物の検査はPRのCIに任せる
	git -c "user.name=${bot}" -c "user.email=41898282+${bot}@users.noreply.github.com" \
		commit --quiet --no-verify -m "Fix vulnerabilities reported by pnpm audit"
	git "${git_auth[@]}" push --quiet --force "$remote" "HEAD:refs/heads/${branch}"
fi

number="$(gh api "repos/${repo}/pulls?state=open&base=main&head=${owner}:${branch}" --jq '.[0].number // empty')"
if [ -n "$number" ]; then
	gh api -X PATCH "repos/${repo}/pulls/${number}" -F "body=@${body}" --jq .html_url
elif ! gh api "repos/${repo}/pulls" -f "title=${pr_title}" -f "head=${branch}" -f base=main -F "body=@${body}" --jq .html_url; then
	echo "::error::PRを作れませんでした。Settings → Actions → General の「Allow GitHub Actions to create and approve pull requests」が有効か確かめてください。修正は ${branch} にpush済みです"
	exit 1
fi
