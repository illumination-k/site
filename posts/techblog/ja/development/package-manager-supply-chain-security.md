---
uuid: 0b64ccc8-009a-4413-b51c-70a9565c37fa
title: "パッケージマネージャーのサプライチェーン攻撃対策：uv, pnpm, bun, cargo, go の比較"
description: "LiteLLMサプライチェーン攻撃を背景に、uv・pnpm・bun・cargo・goのminimumReleaseAge等の防御機能を比較する。2026年12月時点の最新動向（pnpm 11のデフォルト化、Cargo 1.100の安定化、npm 12など）も反映。"
category: techblog
lang: ja
tags:
  - ai-generated
  - security
  - supply-chain
  - package-manager
  - uv
  - pnpm
  - bun
  - cargo
  - go
  - npm
created_at: 2026-03-26
updated_at: 2026-12-31
---

2026年3月のLiteLLM攻撃を題材に、主要パッケージマネージャー（uv・pnpm・bun・cargo・go）のサプライチェーン防御機能を比較する。各ツールの設定方法やトレードオフに焦点を当て、攻撃手法の詳細な解析やインシデントレスポンスの手順は扱わない。

**2026年12月更新**: 初版（2026年3月）以降の変化を反映した。主な変更点は以下のとおり。

- pnpm 11（2026年4月）で`minimumReleaseAge`が**デフォルト1日**になった。Deno 2.9、Yarn 4.15も同様にデフォルトで有効化
- Cargo 1.100（2026年11月）で`global-min-publish-age`が安定化。初版時点の「nightlyのみ」から状況が変わった
- npm本体が`min-release-age`（11.10）に対応し、npm 12（2026年7月）ではインストールスクリプトがデフォルトでブロックされるようになった
- pipが`--uploaded-prior-to`（26.0）に対応
- LiteLLMが2026年10月に再び侵害された件と、3月末のAxios侵害を追記
- PyPI公式のインシデントレポートに基づき、3月のLiteLLM事件の公開時間を修正

## TL;DR

- 2026年3月のLiteLLMサプライチェーン攻撃では、侵害されたTrivy経由でPyPI公開トークンが窃取され、悪意あるバージョンが約2時間半公開された。リリース直後のバージョンを自動取得するデフォルト動作が攻撃を容易にしている
- **最小リリース経過時間（minimum release age、dependency cooldown）** は、公開直後のバージョンをインストールしない防御機能。2026年12月時点でuv・pnpm・bun・Cargoのすべてが対応し、**pnpm 11はデフォルトで1日**のクールダウンを適用する（ただし既定値のままでは強制されない。詳細は後述）。npm・Yarn・Deno・pipも対応済み。GoはMVS（最小バージョン選択）で構造的に緩和
- ビルドスクリプトの制限、lockfileの厳密な固定、provenance attestation、依存関係の監査ツールなど、パッケージマネージャーごとに多層的な防御策が提供されている。npm 12でもインストールスクリプトがデフォルトでブロックされるようになり、「デフォルトで安全」の方向に業界全体が動いている

## 機能比較サマリー

2026年12月時点の比較。

| 機能                     | uv                        | pnpm                             | bun                            | Cargo                             | Go                 |
| ------------------------ | ------------------------- | -------------------------------- | ------------------------------ | --------------------------------- | ------------------ |
| **最小リリース経過時間** | `exclude-newer`           | `minimumReleaseAge`              | `minimumReleaseAge`            | `registry.global-min-publish-age` | なし (MVS で緩和)  |
| **デフォルトで有効**     | なし                      | ○ (v11〜, 1日)                   | なし                           | なし                              | なし               |
| **パッケージ単位の除外** | `exclude-newer-package`   | `minimumReleaseAgeExclude`       | `minimumReleaseAgeExcludes`    | なし (レジストリ単位の上書きのみ) | なし               |
| **lockfile 固定モード**  | `--locked` / `--frozen`   | `--frozen-lockfile`              | `--frozen-lockfile` / `bun ci` | `--frozen` / `--locked`           | `go.sum` + proxy   |
| **ハッシュ検証**         | ○                         | ○                                | ○                              | ○                                 | ○ (sum.golang.org) |
| **ビルドスクリプト制限** | なし (wheel ベース)       | `allowBuilds` (デフォルトで制限) | `trustedDependencies`          | なし                              | なし               |
| **provenance 検証**      | なし                      | `trustPolicy`                    | なし                           | なし                              | なし               |
| **脆弱性スキャン**       | `uv-secure` / `pip-audit` | `pnpm audit`                     | `bun audit`                    | `cargo-audit`                     | `govulncheck`      |
| **コード監査**           | なし                      | なし                             | なし                           | `cargo-vet` / `cargo-crev`        | なし               |

## 背景: LiteLLM サプライチェーン攻撃（2026年3月）

### 事件の概要

2026年3月24日、Pythonパッケージ [litellm](https://github.com/BerriAI/litellm)（月間約9,500万ダウンロード）の悪意あるバージョン **1.82.7** と **1.82.8** がPyPIに公開された。攻撃者は **TeamPCP**（PCPcat, ShellForceとも）と呼ばれるグループで、多段階のサプライチェーン攻撃を仕掛けた。

### 攻撃チェーン

```
Trivy (セキュリティスキャナ) 侵害
  ↓ GitHub Action の Git タグを書き換え
LiteLLM の CI/CD パイプラインが侵害された Trivy を実行
  ↓ PyPI 公開トークンを窃取
悪意ある litellm v1.82.7/v1.82.8 を PyPI に公開
  ↓ 約2時間半の公開
PyPI がパッケージを検疫・削除
```

この攻撃の特徴は、**GitHubリポジトリのソースコードは改変されていない**点にある。悪意あるコードはホイールビルド時に注入され、PyPIに直接公開された。つまりソースコードのレビューだけでは防げない。

### 悪意あるコードの動作

マルウェアは3段階のペイロードで構成されていた。

| 段階    | 動作                                                                                                                                                         |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Stage 1 | Base64デコード・AES-256-CBC暗号化で収集データを `models.litellm[.]cloud` に送信                                                                              |
| Stage 2 | 環境変数、SSH鍵、AWS/GCP/Azure認証情報、Kubernetesシークレット、暗号通貨ウォレット、Slack/Discordトークン等を網羅的に収集                                    |
| Stage 3 | systemdサービスとして永続化し、50分ごとにC2サーバーからペイロードを取得。Kubernetes環境では全ノードに特権Podを作成しホストファイルシステムにバックドアを設置 |

注目すべきは2つのバージョンで**異なる注入手法**が使われた点。v1.82.7は`litellm/proxy/proxy_server.py`にBase64ペイロードを埋め込み、proxyモジュールのimport時に実行された。v1.82.8ではより危険な手法に切り替わり、`litellm_init.pth`を`site-packages/`に配置した。`.pth`ファイルはPythonインタプリタ起動時に**importなしで自動実行**されるため、litellmを明示的にインポートしなくても、同じ環境内で任意のPythonスクリプトを実行するだけでペイロードが発火する。

### 発見の経緯

- [PyPIの事後レポート](https://blog.pypi.org/posts/2026-04-02-incident-report-litellm-telnyx-supply-chain-attack/)によると、アップロードから最初の報告まで1時間19分、報告から検疫まで1時間12分、合計**2時間32分**公開されていた。この間のダウンロード数は約11.9万件。初期報道では「約3時間」とされていた
- **Sonatype**の自動マルウェア検出ツールは公開後「数秒以内」にパッケージをブロックしたが、PyPI上での検疫には上記の時間を要した
- **FutureSearch**のリサーチャーは、AIコードエディタ**Cursor**内で動作するMCPプラグインが **transitive dependency（推移的な依存関係）** としてlitellmを取得した際に侵害を発見した。被害者は直接`pip install litellm`を実行していない
- コミュニティがGitHub issue #24512で警鐘を鳴らすと、攻撃者は侵害したメンテナアカウントを使い**102秒間に73アカウントから88件のボットコメント**を投稿して問題を隠蔽しようとし、issueを「not planned」としてクローズした

### 影響と教訓

- 悪意あるバージョンの公開から検疫まで**約2時間半**。この間にインストールしたユーザーが影響を受けた
- v1.82.6が最後の安全なバージョン
- TeamPCPによるTrivy侵害を起点とした一連の攻撃では、Checkmarx KICS、Telnyx（PyPI）、45以上のnpmパッケージも侵害され、5日間でGitHub Actions、Docker Hub、npm、Open VSX、PyPIにまたがる連鎖的な攻撃が展開された
- LiteLLMの公式Dockerイメージは`requirements.txt`で依存関係を固定していたため影響を受けなかった、**lockfileの固定が有効に機能した実例**

この事件は、**公開直後のパッケージバージョンを無条件にインストールするパッケージマネージャーの動作**がサプライチェーン攻撃を容易にしていることを明確に示した。

### その後の事例（2026年3月末〜10月）

LiteLLM事件以降も、同じパターンの攻撃が続いている。

| 時期           | 対象                      | 概要                                                                                                                                       |
| -------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| 2026年3月末    | axios（npm）              | メンテナのnpmアカウントが乗っ取られ、1.14.1と0.30.4が公開された。依存に追加された`plain-crypto-js`の`postinstall`スクリプトがRATを投下する |
| 2026年10月21日 | litellm 1.107.0（PyPI等） | 2度目の侵害。PyPIのwheelは約1時間40分、Docker Hub/GHCRのイメージタグは約2時間半公開された。GitHub上の発見報告は公開から約20分後            |

Axiosの事例は、**ビルドスクリプトの制限**（後述）があればペイロードが実行されなかった典型例だ。

10月のLiteLLM事件について、[LiteLLM公式の事後報告](https://docs.litellm.ai/blog/security-incident-oct-21-2026-attack-chain)によれば、侵入経路は次のとおり。まず、公開リポジトリに誤ってコミットされた社内プラットフォームの管理キーが失効されずに残っていた。攻撃者はそこからGitHub org ownerのOAuthトークンを入手し、リリースワークフローを乗っ取った。正規のCI/CDから公開されたため、Trusted Publishers（後述）だけでは防げない。一方で、どちらの事例もクールダウン1日で回避できた点は共通している。

## 最小リリース経過時間（Minimum Release Age）

最小リリース経過時間は、公開から一定時間が経過していないバージョンをインストール対象から除外する機能。多くの悪意あるパッケージは公開後24時間以内に検出・削除されるため、この「クールダウン期間」を設けることで攻撃のウィンドウを狭められる。初版執筆時（2026年3月）はオプトインの機能だったが、2026年後半にはデフォルトで有効化するツールが出てきた。

### uv: `exclude-newer`

uvは最も早くこの機能を実装したパッケージマネージャーの1つで、`--exclude-newer`オプションで指定した日時以降に公開されたバージョンを除外できる。

```toml title=pyproject.toml
[tool.uv]
exclude-newer = "2026-03-20T00:00:00Z"
```

絶対的なタイムスタンプだけでなく、期間ベースの指定も可能。フレンドリーな形式（`"24 hours"` / `"1 week"` / `"30 days"`）やISO 8601形式（`"PT24H"` / `"P7D"`）が使える。環境変数`UV_EXCLUDE_NEWER`でも設定できる。

```bash
# 3日以内に公開されたバージョンを除外
uv lock --exclude-newer "3 days"
```

`pyproject.toml`の`[tool.uv]`セクションで恒久的に設定でき、パッケージ単位の除外（`exclude-newer-package`）もサポートしている。`false`を指定するとそのパッケージはクールダウンの対象外になる。

```toml title=pyproject.toml
[tool.uv]
exclude-newer = "3 days"
exclude-newer-package = { fastapi = false }
```

相対指定はロック時点で具体的な日時に変換され、`uv.lock`に記録される。`--upgrade`などで再解決するまでカットオフは動かないため、毎日lockfileが変わることはない。ただし、CLIフラグで渡した値は設定ファイルに残らないので、恒久的に使うなら`pyproject.toml`に書いておく。

なお、`exclude-newer`はレジストリがPEP 700の`upload-time`フィールドをサポートしている必要がある。PyPIは全パッケージでサポート済み。`upload-time`がないディストリビューションは利用不可として扱われる。比較対象はバージョンのリリース日ではなく、各ファイル（wheel/sdist）のアップロード日時となる。

uvのlockfileは全パッケージの**暗号学的ハッシュ**を記録しており、`--locked`フラグで`uv.lock`と`pyproject.toml`の整合性チェック、`--frozen`フラグでlockfileの変更を禁止できる。さらに、lockfileを**CycloneDX SBOM**としてエクスポートする機能や、**PEP 751**標準lockfile形式へのエクスポートもサポートしている。

### pnpm: `minimumReleaseAge`

pnpmは**v10.16**（2025年9月）でこの機能を導入し、**v11.0**（2026年4月）で**デフォルト値を1440分（1日）に変更**した。設定は`pnpm-workspace.yaml`で分単位で行う。

```yaml title=pnpm-workspace.yaml
minimumReleaseAge: 4320 # 3日 = 4320分（v11以降は未設定でも1440）
minimumReleaseAgeExclude:
  - webpack
  - react
```

この設定により、公開から指定時間未満のバージョンは解決対象から除外される。無効化したい場合は`minimumReleaseAge: 0`を明示する。

v11では以下も変わっている。

- `blockExoticSubdeps`と`strictDepBuilds`がデフォルトで`true`になった（後述）
- `pnpm audit --fix`が修正版を`minimumReleaseAgeExclude`に自動で追加する。脆弱性修正が公開直後でクールダウンに引っかかる問題への対処である
- `.npmrc`は認証とレジストリ設定専用になり、その他の設定は`pnpm-workspace.yaml`へ移った

さらに、Rustで書き直された**pnpm 12**（2026年8月）では、`pnpm-workspace.yaml`の未知のキーを検出するようになった。これまでは`minimumReleaseAge`をタイプミスすると、ポリシーが黙って無効になっていた。セキュリティ設定が「有効なつもりで有効になっていない」状態を防げる。

**注意点（pnpm 11.29.2と12.30.1で確認）:**

- 既定値のままでは強制されない。条件を満たすバージョンがない場合（公開直後のバージョンを完全一致で指定した場合など）は、新しいバージョンをそのままインストールし、`minimumReleaseAgeExclude`に自動で書き足す
- `minimumReleaseAge`を明示すると`minimumReleaseAgeStrict`が`true`になり、同じ操作が`ERR_PNPM_NO_MATURE_MATCHING_VERSION`で失敗する。値が既定と同じ1440でも、書くかどうかで挙動が変わる
- lockfileに記録済みのバージョンも検証される。公開直後のバージョンがlockfileに入っていると、`pnpm install --frozen-lockfile`も失敗する。検証結果はローカルにキャッシュされるため、手元では通ってCIだけ落ちることがある。その場合は、クールダウンが明けるまで待つか、確認したうえで`minimumReleaseAgeExclude`に追加する

設定の詳細は[公式ドキュメント](https://pnpm.io/settings/dependency-resolution)にある。

### bun: `minimumReleaseAge`

bunは**v1.3**（2025年10月）で同等の機能を追加した。`bunfig.toml`で設定し、数値は**秒単位**で解釈される。現行ドキュメント（v1.4系）では`"3d"`や`"12 hours"`のような文字列の期間指定も使える。デフォルトでは無効。

```toml title=bunfig.toml
[install]
minimumReleaseAge = 259200       # 3日 = 259200秒
minimumReleaseAgeExcludes = ["@types/node", "typescript@5.4.5"]
```

除外リストにパッケージ名だけを書くと全バージョンが対象外になり、`name@version`形式で書くとそのバージョンのみが対象外になる。`^5`のような範囲指定は警告とともに無視される。

CLIオプションとしても利用できる。

```bash
bun add @types/bun --minimum-release-age 259200
```

bunは独自の「安定性検出」ヒューリスティックを持っている。age gateのすぐ外側で複数バージョンが短期間に公開された場合、それらも不安定とみなしてスキップし、より古い安定バージョンを選択する。

また、`[install.security]`の`scanner`に外部のセキュリティスキャナパッケージを指定すると、インストール前にスキャンを実行し、致命的なアドバイザリが見つかった場合はインストールを中止できる。

### Cargo: `global-min-publish-age`（1.100で安定化）

初版執筆時、Cargoにはnightlyの実験的な`--publish-time`フラグしかなく、crates.ioのインデックスにも公開日時の情報がなかった。その後、以下の流れで安定版に入った。

| バージョン  | 日付       | 内容                                                |
| ----------- | ---------- | --------------------------------------------------- |
| Cargo 1.94  | 2026-03-05 | レジストリインデックスの`pubtime`フィールドを安定化 |
| Cargo 1.98  | 2026-08-20 | nightlyに`-Zmin-publish-age`を追加（RFC 3923）      |
| Cargo 1.100 | 2026-11-12 | `min-publish-age`を考慮した依存解決を安定化         |

Rust 1.100以降は、`.cargo/config.toml`で次のように設定できる。

```toml title=.cargo/config.toml
[registry]
global-min-publish-age = "3 days"
```

レジストリごとに値を変えたい場合は`[registries.<name>]`の`min-publish-age`で上書きする。特定のクレートだけ新しいバージョンを使いたい場合は、環境変数で一時的に許可する。

```bash
CARGO_RESOLVER_INCOMPATIBLE_PUBLISH_AGE=allow cargo update clap --precise 4.6.9
```

注意点として、インデックスに`pubtime`がないバージョンは保留されない。crates.ioは古いバージョンの`pubtime`を順次バックフィルしている段階だ。また、`cargo install`はこの設定を無視する。

### Go: MVS（最小バージョン選択）による構造的緩和

Goには最小リリース経過時間に相当する機能はない（Go 1.27時点でも追加されていない）が、Go Modulesの **Minimum Version Selection（MVS）** が構造的にこの問題を緩和している。

MVSは他のパッケージマネージャーとは逆のアプローチを取る。**要件を満たす最も古いバージョン**を選択する。

```
他のパッケージマネージャー: require >= 1.5.0 → 最新の 1.9.2 をインストール
Go MVS:                     require >= 1.5.0 → 1.5.0 をインストール
```

この設計により、攻撃者が新しい悪意あるバージョンを公開しても、既存のプロジェクトは自動的にそのバージョンを取得しない。バージョンが上がるのは、開発者が明示的に`go get`で更新するか、依存関係のいずれかが新バージョンを要求した場合のみ。

依存ツリーが深いほど、新しいバージョンが伝播するには多くの明示的なアップグレードが必要になる。これがサプライチェーン攻撃に対する**構造的なダンパー**として機能する。また、Go文化として「a little copying is better than a little dependency」（少しのコピーは少しの依存より良い）という哲学があり、豊富な標準ライブラリと`golang.org/x/`エコシステムにより、依存ツリーが小さくなる傾向がある。

加えて、Goのモジュールエコシステムには以下の追加的な保護がある。

- **proxy.golang.org** はモジュールのキャッシングプロキシで、一度キャッシュされたバージョンは改変できない。レジストリアカウントが不要で、importパスがVCS情報を直接埋め込む
- **sum.golang.org** はグローバルなチェックサムデータベース（Merkle tree、Trillianベース）。`go.sum`のハッシュがこの透明性ログと照合され、パッケージの改ざんを検出できる。侵害されたプロキシやモジュール作者が異なるユーザーに異なるコードを配信することは検出される
- Goツールチェーンの明示的な設計目標として、**フェッチ・ビルド時に任意コードが実行されない**ことが保証されている

### npm・Yarn・Deno・pip の対応状況

本記事の比較対象外だが、他の主要なパッケージマネージャーも2026年中にクールダウンへ対応した。

| ツール | 設定                                           | 単位         | 導入                 | デフォルト                 |
| ------ | ---------------------------------------------- | ------------ | -------------------- | -------------------------- |
| npm    | `min-release-age` / `min-release-age-exclude`  | 日           | 11.10.0（2026年2月） | 無効                       |
| Yarn   | `npmMinimalAgeGate` / `npmPreapprovedPackages` | 期間文字列   | なし                 | 4.15.0（2026年5月）から1日 |
| Deno   | `minimumDependencyAge`                         | 分・ISO 8601 | 2.6（2025年12月）    | 2.9（2026年6月）から24時間 |
| pip    | `--uploaded-prior-to`                          | 日時・`P3D`  | 26.0（2026年1月）    | 無効                       |

npmの`min-release-age-exclude`はnpm 12で追加された。pipの相対指定（`P3D`など）は26.1（2026年4月）から使える。

```ini title=.npmrc
min-release-age=3
```

```bash
pip install --uploaded-prior-to P3D -r requirements.txt
```

## その他のパッケージマネージャーセキュリティ機能

### ビルドスクリプトの制限

npmエコシステムでは`postinstall`等のライフサイクルスクリプトがサプライチェーン攻撃の主要な攻撃ベクタとなっている。前述のAxios侵害も`postinstall`経由だった。

**pnpm v10** はデフォルトでビルドスクリプトをブロックする。これは2024年のRspackサプライチェーン攻撃を受けて導入された。**v11**では許可リストの設定が`allowBuilds`に一本化され（`onlyBuiltDependencies`などは削除）、パッケージ名をキー、許可の可否を値にしたマップ形式になった。また`strictDepBuilds: true`がデフォルトになり、未承認のビルドスクリプトを持つ依存があるとインストールが失敗する。

```yaml title=pnpm-workspace.yaml
allowBuilds:
  esbuild: true
  sharp: true
  core-js: false
```

**npm 12**（2026年7月）もデフォルトでインストールスクリプトをブロックするようになった。許可は`package.json`の`allowScripts`フィールドで管理し、`npm approve-scripts`で追加する。デフォルトではスクリプトをスキップして警告を出すだけだが、`strict-allow-scripts=true`でエラーにできる。同時に`allow-git`のデフォルトが`none`になり、gitリポジトリからの依存取得も既定で禁止された。

```bash
# スクリプトがスキップされたパッケージを確認
npm approve-scripts --allow-scripts-pending

# レビューした上で許可（デフォルトでバージョン固定のエントリになる）
npm approve-scripts esbuild sharp
```

**bun** も同様に、デフォルトでライフサイクルスクリプトをブロックし、`trustedDependencies`で明示的に許可する。

**uv** はwheelベースのインストールを使用するため、`setup.py`の任意コード実行のリスクが構造的に低い。

**Cargo** にはnpmのようなpostinstallフックは存在しないが、ビルドスクリプト（`build.rs`）は存在する。ただしこれはビルド時に実行されるため、インストール時の自動実行とは性質が異なる。

### Provenance と署名

npmは [provenance attestation](https://docs.npmjs.com/generating-provenance-statements/) をサポートしており、パッケージがどのリポジトリ・ワークフローからビルドされたかを**Sigstoreで暗号署名**し、透明性ログ（Rekor）に記録する。**SLSA Build Level 2** を達成している。

pnpmは **`trustPolicy: no-downgrade`**（v10.21）を提供しており、以前のバージョンで署名されていたパッケージが署名なしで公開された場合にインストールを拒否する。

```yaml title=pnpm-workspace.yaml
trustPolicy: no-downgrade
trustPolicyExclude:
  - legacy-package
```

PyPIは **Trusted Publishers**（OIDC）と **PEP 740 attestation** を導入しており、Python 3.14からはSigstoreがCPythonリリースの**唯一**の署名方法となる。

### 依存関係の監査ツール

| ツール        | エコシステム | 特徴                                                |
| ------------- | ------------ | --------------------------------------------------- |
| `pnpm audit`  | npm          | npmアドバイザリデータベースに基づく脆弱性スキャン   |
| `bun audit`   | npm          | 同上                                                |
| `cargo-audit` | Rust         | RustSecアドバイザリDB。yankedクレートの検出も可能   |
| `cargo-vet`   | Rust         | Mozillaが開発。依存関係のコード監査を体系的に管理   |
| `cargo-crev`  | Rust         | 分散型のコードレビューシステム                      |
| `govulncheck` | Go           | Go脆弱性データベース（vuln.go.dev）に基づくスキャン |
| `uv-secure`   | Python       | `uv.lock`をPyPI脆弱性データに照合                   |
| `pip-audit`   | Python       | Pythonパッケージの脆弱性スキャン                    |

クールダウンと監査を併用する場合、脆弱性の修正版が公開直後でクールダウンに引っかかる問題がある。pnpm 11の`pnpm audit --fix`は修正版を除外リストへ自動追加し、npmは修正がブロックされた場合に警告して非ゼロで終了する。

特筆すべきは**cargo-vet**で、全サードパーティ依存関係が信頼できるエンティティによってレビュー済みであることを保証する。`cargo vet init`で既存の依存関係を自動的に免除リストに追加できるため、導入時の負荷が低い。差分監査（バージョン間の差分のみレビュー）をサポートし、Mozilla、Google、Meta等の企業が[監査結果を公開共有](https://opensource.googleblog.com/2023/05/open-sourcing-our-rust-crate-audits.html)している。信頼は分散型で、中央データベースではなく信頼する組織のリポジトリから監査データを直接取得する。

**cargo-crev**はcargo-vetとは異なるアプローチを取り、暗号学的に検証可能な**Web of Trust**モデルを採用している。レビュアーが署名付きのコードレビュー「proof」を公開gitリポジトリに公開し、信頼が推移的に伝播する。既存のレビューは[web.crev.dev](https://web.crev.dev/rust-reviews/)で閲覧できる。

### pnpm の追加セキュリティ機能

pnpmはJavaScriptエコシステムで最も包括的なサプライチェーン防御を提供している。

`blockExoticSubdeps: true`を設定すると、transitive dependencyがgitリポジトリやtarball URLから解決されることを防ぎ、レジストリソースのみを許可できる。v11からはデフォルトで有効になった。

`trustPolicy: no-downgrade`は、パッケージの信頼レベル（provenance有無）が前バージョンより低下した場合にインストールを拒否する。初版執筆時点（2026年3月）でこの機能はpnpm固有のもので、npm・bun・uv・cargo・goのいずれもサポートしていなかった。npm 12の設定項目を確認した範囲でも、同等のポリシー機構は見当たらない。npmは`npm audit signatures`でprovenanceの手動検証が可能だが、バージョン間の信頼レベルの推移を追跡する仕組みはない。業界全体としてprovenanceの「提供」は進んでいるものの、provenanceの「継続性の強制」まで踏み込んでいるのはpnpmのみだ。なお、v11以降も`trustPolicy`はデフォルトでは無効なので、明示的に設定する必要がある。

`trustPolicyIgnoreAfter`（v10.27）を使うと、公開から指定した分数以上が経ったパッケージのtrust policyチェックをスキップできる（30日なら`43200`）。

### 再現可能ビルド

ICSE 2025の研究によると、パッケージの再現可能性はエコシステムによって大きく異なる。

| エコシステム | 再現可能率 | 主な要因                                   |
| ------------ | ---------- | ------------------------------------------ |
| Cargo        | 100%       | アーカイブメタデータに固定値を使用         |
| npm          | 100%       | 同上                                       |
| PyPI         | 12.2%      | flit/hatchバックエンドのみメタデータを固定 |
| Maven        | 2.1%       | アーカイブ内のタイムスタンプ               |
| RubyGems     | 0%         | 同上                                       |

GoogleのOSS Rebuild（2025年7月開始）プロジェクトは、PyPI・npm・crates.ioのパッケージをソースから再ビルドし、セマンティック比較を実施した上でSLSA L3のprovenance attestationを発行している。

### レジストリ側の保護: Trusted Publishers

パッケージマネージャーのクライアント側だけでなく、レジストリ側でもセキュリティ強化が進んでいる。**Trusted Publishers**はOIDCを使い、CI/CDプラットフォーム（GitHub Actions、GitLab CI/CD等）から直接パッケージを公開する仕組みで、長期間有効なAPIトークンを不要にする。

| レジストリ | Trusted Publishers                                                  | その他の対策                                                                                                               |
| ---------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| PyPI       | ~50,000プロジェクトが有効化、全アップロードの~25%が利用             | タイポスクワッティング自動検出、Sigstore attestation                                                                       |
| npm        | 2025年7月開始。ローカル公開に2FA必須化、トークン有効期限を7日に短縮 | [Shai-Hulud npmワーム](https://socket.dev/blog/when-supply-chain-attacks-become-worms-shai-hulud)事件後にFIDO/WebAuthn推奨 |
| crates.io  | 2025年7月開始（GitHub Actions対応）                                 | `typomania`によるタイポ検出                                                                                                |

npmは2026年に入ってさらに制限を強めている。

- 2FAをバイパスできるgranular access tokenから、トークン管理やtrusted publishing設定の変更権限を剥奪した（2026年7月）。2027年1月には直接公開もできなくなり、メンテナが2FAで承認する**staged publishing**に置き換わる予定
- 一度も使われていないtrusted publishing設定は48時間で失効するようになった（2026年10月）

LiteLLMの3月の事件では、CI/CDパイプラインから窃取されたPyPIトークンが悪用された。Trusted Publishersを使っていれば、トークンは短命のOIDCトークンに置き換わり、特定のリポジトリ・ワークフローからの公開のみが許可される。そのため、窃取されたトークンによる別環境からの公開を防止できた可能性がある。ただし、10月の事件のようにリリースワークフロー自体が乗っ取られると防げない。レジストリ側の対策だけに頼らず、利用者側のクールダウンと組み合わせる必要がある。

### 新たな脅威: slopsquatting

従来のタイポスクワッティング（`reqeusts`→`requests`等）に加え、**slopsquatting**という新しい攻撃ベクタが出現している。LLMがコード生成時に存在しないパッケージ名を「幻覚」する傾向を悪用し、攻撃者がそのパッケージ名を先に登録する手法だ。AIコードエディタやコーディングエージェントの普及に伴い、この脅威は拡大している。エージェントが自律的にパッケージを追加する環境では、クールダウンとビルドスクリプト制限がデフォルトで有効になっていることの価値が大きい。

## 推奨対策

LiteLLM事件のような攻撃を防ぐために、以下の多層防御を推奨する。

### 1. 最小リリース経過時間を設定する

pnpm 11以降は何もしなくても1日のクールダウンが適用されるが、既定値のままでは強制されない。設定ファイルに明示して、初めて条件を満たさないバージョンのインストールが失敗するようになる。

```toml title="uv: pyproject.toml"
[tool.uv]
exclude-newer = "3 days"
```

```yaml title="pnpm: pnpm-workspace.yaml"
minimumReleaseAge: 4320 # 3日
```

```toml title="bun: bunfig.toml"
[install]
minimumReleaseAge = 259200  # 3日
```

```toml title="Cargo: .cargo/config.toml (Rust 1.100+)"
[registry]
global-min-publish-age = "3 days"
```

```ini title="npm: .npmrc (npm 11.10+)"
min-release-age=3
```

### 2. CI では lockfile を厳密に固定する

```bash
# uv
uv sync --locked

# pnpm
pnpm install --frozen-lockfile

# bun
bun ci

# npm
npm ci

# Cargo
cargo build --locked

# Go (go.sum が自動的に検証)
go build ./...
```

### 3. ビルドスクリプトを制限する

pnpm（v10以降）、bun、npm 12はデフォルトでブロックされる。許可リストは最小限にとどめる。

```yaml title="pnpm: pnpm-workspace.yaml (v11+)"
allowBuilds:
  esbuild: true
  sharp: true
  "@biomejs/biome": true
```

npm 11以前を使っている場合は、`ignore-scripts=true`を`.npmrc`に設定するのが現実的な代替策になる。

### 4. 定期的に脆弱性スキャンを実行する

```bash
# 各エコシステム
pnpm audit
cargo audit
govulncheck ./...
pip-audit
```

### 5. Provenance を確認する

npmパッケージを公開する場合は`--provenance`フラグを使用し、消費する側はprovenanceの有無を確認する。pnpmの`trustPolicy: no-downgrade`は自動化された確認手段として有効。

## まとめ

LiteLLMへのサプライチェーン攻撃は、パッケージマネージャーが「最新バージョンを即座にインストールする」というデフォルト動作のリスクを明確にした。3月の事件では約2時間半、10月の再侵害では約1時間40分の公開だったが、その間にインストールした全ユーザーが影響を受けた。

最小リリース経過時間は万能ではないが、攻撃者が成功する時間的ウィンドウを狭める。どちらのLiteLLM事件も、24時間のクールダウンがあれば影響を受けるユーザーはゼロだった。初版執筆時はオプトインの機能だったが、9か月でpnpm・Yarn・Denoがデフォルト有効化し、Cargoも安定版で対応した。npm 12によるインストールスクリプトのデフォルトブロックも含め、「安全側をデフォルトにする」流れが明確になっている。

一方で、uv・bun・npm・Cargoはまだオプトインのままだ。lockfileの厳密な固定、ビルドスクリプトの制限、provenanceの活用と組み合わせ、明示的に設定しておくのが現時点での最善策だろう。GoのMVSやCargoのcargo-vetのように、エコシステムの設計レベルでサプライチェーンセキュリティを考慮するアプローチも、引き続き参考になる。

## 参考リンク

- [LiteLLM Official Security Update (March 2026)](https://docs.litellm.ai/blog/security-update-march-2026)
- [PyPI: Incident Report: LiteLLM/Telnyx supply-chain attacks](https://blog.pypi.org/posts/2026-04-02-incident-report-litellm-telnyx-supply-chain-attack/)
- [LiteLLM: The attack chain behind the v1.107.0 release (October 2026)](https://docs.litellm.ai/blog/security-incident-oct-21-2026-attack-chain)
- [Zscaler: Axios NPM & LiteLLM PyPI Supply Chain Attacks](https://www.zscaler.com/blogs/security-research/supply-chain-attacks-surge-march-2026)
- [Sonatype: Compromised litellm PyPI Package](https://www.sonatype.com/blog/compromised-litellm-pypi-package-delivers-multi-stage-credential-stealer)
- [Datadog Security Labs: LiteLLM compromised on PyPI](https://securitylabs.datadoghq.com/articles/litellm-compromised-pypi-teampcp-supply-chain-campaign/)
- [Package Managers Need to Cool Down (Andrew Nesbitt)](https://nesbitt.io/2026/03/04/package-managers-need-to-cool-down.html)
- [pnpm Supply Chain Security](https://pnpm.io/supply-chain-security)
- [pnpm 11.0](https://pnpm.io/blog/releases/11.0)
- [pnpm 12.0](https://pnpm.io/blog/releases/12.0)
- [pnpm 10.16: minimumReleaseAge](https://socket.dev/blog/pnpm-10-16-adds-new-setting-for-delayed-dependency-updates)
- [uv Settings: exclude-newer](https://docs.astral.sh/uv/reference/settings/#exclude-newer)
- [Bun v1.3 Blog](https://bun.com/blog/bun-v1.3)
- [bunfig.toml](https://bun.com/docs/runtime/bunfig)
- [Announcing Rust 1.100.0](https://blog.rust-lang.org/2026/11/12/Rust-1.100.0/)
- [npm config: min-release-age](https://docs.npmjs.com/cli/v11/using-npm/config)
- [Deno 2.9](https://deno.com/blog/v2.9)
- [pip changelog](https://pip.pypa.io/en/stable/news/)
- [cargo-vet (Mozilla)](https://github.com/mozilla/cargo-vet)
- [How Go Mitigates Supply Chain Attacks](https://go.dev/blog/supply-chain)
- [SLSA Framework](https://slsa.dev/)
- [npm Provenance](https://docs.npmjs.com/generating-provenance-statements/)
