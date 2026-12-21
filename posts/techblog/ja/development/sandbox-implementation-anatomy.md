---
uuid: 74f7712d-2244-4d29-ad94-47a9952ea20d
title: "サンドボックス実装の解剖：ポリシーはどの層で執行されるのか"
description: "OpenShellを中心に、Agent SandboxやAgent Substrateなど7つのサンドボックス実装を「ポリシーはどの層で執行されるのか」という軸で解剖します。カーネル内制御、L7プロキシ、資格情報の置換、コントロールプレーン、proverとCedarによる検証可能性までを一次仕様に基づき比較します。"
category: development
lang: ja
tags:
  - ai-generated
  - llm
  - agent
created_at: 2026-12-21
updated_at: 2026-12-21
---

## 1. はじめに：既存記事との分担

コーディングエージェントの設計において、ハーネスの事前決定を削るほど安全性の責任が実行環境へ移動する構図については、別記事の[痩せるハーネス、太るサンドボックス](https://illumination-k.dev/ja/techblog/post/01263c78-60fe-422c-974f-2c34b95db42e)で整理しました。既存記事が扱ったのは「なぜ責任がサンドボックスへ移るのか」という理由の側です。

本記事では役割を分け、「移った責任をどの部品がどの層で執行するのか」という実装の解剖に焦点を絞ります。本記事は第2章から第8章で一次仕様に基づく事実を層ごとに報告し、筆者の整理は第9章に集約します。価格比較やベンチマークの数値競争、製品ごとの機能一覧の網羅、導入推奨の断定は扱いません。ポリシーがどの境界に置かれ、どのタイミングで評価され、どこまで検証できるかという構造を一次仕様から読み解きます。

解剖の中心に置くのは、NVIDIAが開発を開始し、2026年11月10日にCNCF Sandboxへ移管された[OpenShell](https://github.com/ai-openshell/openshell)（移管の経緯は[CNCFブログ](https://www.cncf.io/blog/2026/11/11/openshell-on-kubernetes-a-guide-for-platform-engineers/)）（Apache-2.0、最新安定版は2026年12月16日公開の[v0.1.13](https://github.com/ai-openshell/openshell/releases/tag/v0.1.13)）です。これに対比させる形で、設計上の位置づけが異なる6つの実装を取り上げ、合計7実装を横断的に比較します。

- [OpenShell](https://github.com/ai-openshell/openshell)：カーネル制御、L7ネットワーク仲介、資格情報置換、形式検証までを一体で備えるランタイムである。
- [Kubernetes Agent Sandbox](https://github.com/kubernetes-sigs/agent-sandbox)（最新 `v1.0.15`、2026年12月17日公開）：Kubernetes上でステートフルなサンドボックスPodを管理するオーケストレータである。
- [Google Agent Substrate](https://github.com/agent-substrate/substrate)（Googleが開発、[Google公式ブログ](https://opensource.googleblog.com/2026/11/sandboxing-untrusted-ai-agents-at-scale.html)公開）：大量の待機中エージェントをスナップショットで集約するKubernetes向けランタイムである。
- [Docker Sandboxes](https://docs.docker.com/sandboxes/architecture/)（`sbx`）：ローカルではmicroVMと独立したDocker Engineを使い、クラウド実行（`--cloud`）にも対応する環境である。
- [Anthropic `sandbox-runtime`](https://github.com/anthropics/sandbox-runtime)（`srt`、research preview、最新 `v0.0.84`、2026年12月18日公開）：OSの隔離機構とホスト側プロキシを組み合わせる軽量な実行ラッパーである。
- [Codexのsandbox](https://learn.chatgpt.com/docs/sandboxing)：ローカルのコーディングエージェント実行向けにOS隔離を適用する実装である。
- [E2B](https://docs.e2b.dev/network/internet-access)：FirecrackerのmicroVMを単位とし、ネットワーク制御と一時停止・再開機能を備えたマネージドクラウド型のサンドボックスである。

記述の根拠は、2026年12月21日時点で確認できた公式ドキュメント、公式リポジトリ、公式リリース、および公式ブログの一次情報を中心に構成します。確認範囲外として残った事項（Docker Sandboxesのクラウド側の隔離詳細など）は推測で補わず、本文と比較表の双方で今回の調査範囲では確認できなかった旨を明記します。

## 2. 前提：隔離の強さの階梯は執行点の話ではない

サンドボックスの比較では、隔離プリミティブの強さを階梯として並べる見方がよく使われます。下から順に、OSプロセスレベルの隔離（Seatbelt、bubblewrap、Landlock、seccomp）、標準的なLinuxコンテナ、ユーザー空間カーネル（gVisor）、ハードウェア仮想化に基づくmicroVM（libkrunやCloud Hypervisorなど）と積み上がる構図です。

この階梯自体は、カーネルの脆弱性を突く脱出攻撃に対して境界がどこまで耐えるかを見るうえで有効です。しかし、隔離の強さの階梯だけでサンドボックス実装を比較すると、エージェント運用における主要なリスクを見落とします。

理由は単純です。どれほど上位の階梯であっても、ポリシーの執行点が素通しであれば情報は流出するためです。たとえば、ハードウェア仮想化を用いたmicroVMの中でエージェントを動かす場合を考えます。外向きHTTPSが全面許可され、環境変数に実物のAPIキーが置かれていれば、エージェントはVMから脱出せずに資格情報を外部へ送信できます。ファイルシステムがホストから切り離されていても、マウントされた作業リポジトリ内の機密ファイルを許可済みエンドポイントへ送る操作は、ハイパーバイザの境界違反にはなりません。

つまり、隔離の強さの階梯が規定するのは「境界を突破されたときの被害範囲」であり、「境界の内側から正当な経路を使って何ができるか」を統制するのはポリシーの執行点です。両者は独立した設計軸であり、強い隔離プリミティブの上にL7検査を欠く実装もあれば、標準コンテナやOSプロセス隔離の上に細かいL7制御と資格情報置換を積む実装もあります。

したがって本記事では、隔離の階梯を前提知識にとどめ、**ポリシーがどの層で執行されるのか**を比較の主軸に据えます。具体的には、次の4つの層と、それらを横断する検証可能性の計5つの観点で7実装を解剖します。

1. **層1（カーネル内の執行）**：ファイルシステム、名前空間、システムコール、ソケットドメインの制限である。
2. **層2（ネットワークの執行）**：L7プロキシやsupervisorによるDNS、ホスト、ポート、プロトコル、メソッド・パス単位の制御である。
3. **層3（資格情報の置換）**：サンドボックス内に実物の秘密鍵やトークンを置かず、信頼側の境界でプレースホルダを置換する仕組みである。
4. **層4（コントロールプレーン）**：ポリシーの保持、配布、ライフサイクル管理（起動、スナップショット、一時停止・再開）をどの部品が担うかという構成である。
5. **ポリシーの検証可能性**：設定されたポリシーやエージェントからの変更提案が、意図した上限を超えていないかを形式的に検査できるかという観点である。

次章では、OpenShellの内部で1つのHTTPSリクエストが処理される経路を縦にたどり、これら4つの層が実行時にどう噛み合うかを確認します。

## 3. 1つのリクエストを追う：curlがapi.github.comへ届くまで

層ごとの比較に入る前に、OpenShellの[Architecture](https://docs.nvidia.com/openshell/latest/about/architecture)と[Policy Schema Reference](https://docs.nvidia.com/openshell/latest/how-it-works/policies/schema)に基づき、1つの外向きリクエストがたどる経路を追跡します。エージェントがサンドボックス内で `curl` を実行し、環境変数に入ったトークンを添えて `api.github.com` へHTTPSリクエストを送る場面を想定します。

### ステップ1：ネットワーク出口のないサンドボックスとseccompによる捕捉

OpenShellのLinuxバックエンドでは、エージェントのプロセスは境界の内側（非信頼側）にある `openshell-sandbox` 内で、単一の非root IDかつLinux capabilitiesなしの状態として動作します。さらに、compute driverがランタイム固有の手段でネットワークフェンスを構築します。DockerおよびPodmanではワークロード側のネットワークが無効化され、KubernetesではNetworkPolicyが張られ、MicroVMではネットワークデバイス自体が与えられません。

この状態で `curl` が `api.github.com` の名前解決（DNSクエリ）とTCP接続を試みると、カーネル内に適用された **seccomp user notification** フィルタがTCP接続の開始とDNSクエリを捕捉し、処理をその場で保留します。ファイルシステムへのアクセスも同時にLandlockで制限されており、`curl` 自身や子プロセスが許可外のパスを読むことはできません。ここが層1（カーネル内の執行）の境界です。

### ステップ2：呼び出し元バイナリの特定と保護チャネル経由の転送

OpenShellの設計の中核には「sandbox never decides（サンドボックス側はポリシーの可否を決定しない）」という原則があります。`openshell-sandbox` は信頼できないエージェントと同じ側に置かれているため、自身では接続を許可も拒否もしません。

代わりに `openshell-sandbox` は、要求を発行した呼び出し元バイナリ（この例では `/usr/bin/curl`）を特定し、保留したDNSクエリとTCP接続要求の情報を **OpenShell Sandbox Protocol** に乗せて境界の外側へ転送します。このプロトコルは相互認証付きHTTP/2の単一接続であり、下位のトランスポートはcompute driverが選択します。DockerおよびPodmanではUnixドメインソケット、KubernetesではTCP、MicroVMではvsockが使われます。

### ステップ3：信頼側のsupervisorによるポリシー照合

要求を受け取るのは、境界の外側（信頼側）に独立して配置された **supervisor** です。supervisorはDNSを解決し、現行の `network_policies` と照合します。接続を開始する段階での検査対象は、宛先のホスト名とポート、そして呼び出し元バイナリのパスです。HTTPのメソッドやパスといったリクエスト単位の条件は、許可された接続の上で評価されます。ループバック、リンクローカル、クラウドメタデータアドレス（`169.254.169.254`）、Kubernetesとetcdのコントロールプレーンポート（`2379`、`2380`、`6443`、`10250`、`10255`）は常時遮断されます。

たとえば、ポリシー側が `api.github.com` へのアクセスを呼び出し元バイナリ `/usr/bin/gh` に限定している場合、`/usr/bin/curl` からの要求はこの段階で拒否されます。実接続は一度も開かれず、エージェント側へ拒否が返ります。ここが層2（ネットワークの執行）です。

### ステップ4：許可時の実接続と資格情報のプレースホルダ置換

仮にポリシーが `curl` から `api.github.com` への当該リクエストを許可していた場合、supervisorは初めて外部への実接続を開きます。このとき、サンドボックス内の環境変数に置かれていた値は実物のトークンではなく、`openshell:resolve:env:KEY` という形式のプレースホルダです。

supervisorは、宛先のエンドポイントがproviderのプロファイルで許可された対象であることを確認したうえで、外向きリクエストに含まれるプレースホルダを実際の資格情報へ置換して `api.github.com` へ送出します。サンドボックス内に置かれるのはプレースホルダだけであり、実物のトークン値はサンドボックス内のプロセスから読み取れません。ここが層3（資格情報の置換）です。

### ステップ5：背後でポリシーと境界を維持するgatewayとdriver

以上の処理が成立する前提として、supervisorが参照するポリシーとprovider定義はコントロールプレーンである **gateway** から配布されています。また、ワークロードと独立したsupervisorの起動、保護チャネルの構築、ネットワークフェンスの形成はcompute driverが担っています。ここが層4（コントロールプレーン）です。

このように、`curl` による1回のHTTPS呼び出しを分解すると、カーネル内の捕捉、信頼側でのL7判定、境界での資格情報置換、コントロールプレーンによる配布という4つの層がすべて露出します。以降の章では、この4層と検証可能性を1つずつ取り出し、7つの実装がそれぞれどこに執行点を配置しているかを比較します。

## 4. 層1：カーネル内の執行（Landlock / seccomp / Seatbelt / bubblewrap）

カーネル内の執行は、エージェントが任意のシェルコマンドやコンパイル済みバイナリを実行しても迂回できない下限の防壁です。ファイルシステムの読み書き範囲、プロセスやネットワークの名前空間、利用可能なシステムコールとソケットドメインをカーネル側で強制します。

一方で、カーネル内の執行には明確な限界があります。HTTPのメソッドやパス、TLSのSNI、リクエストヘッダ内の資格情報といったアプリケーション層の意味論はカーネルだけでは扱えません。そのため、カーネル層が担うのは「ローカル資源の保護」と「ネットワークを必ず層2の執行点へ強制誘導するフェンスの構築」の2点に集約されます。

### OpenShell：静的ポリシーの固定とLandlockの既定挙動

OpenShellのポリシーYAML（`version: 1` が必須、未知フィールドと重複キーは拒否）は、起動時に固定される静的セクションと、実行中に変更できる動的セクションに明確に分かれています。

```yaml
version: 1
filesystem_policy: { ... } # 起動時に固定（再作成が必要）
landlock: { ... } # 起動時に固定
process: { ... } # 起動時に固定
network_policies: { ... } # 実行中に変更可能
network_middlewares: { ... } # 実行中に変更可能
```

層1に対応するのは前半の3セクションです。`filesystem_policy` は `include_workdir`（真偽値）、`read_only`（パス列）、`read_write`（パス列）を定義し、列挙されていないパスへのアクセスを遮断します。`process` は `run_as_user` と `run_as_group` を指定でき、数値IDは1以上が必須でrootは拒否されます。ただし `process` セクションが適用されるのはDockerおよびPodmanの作成時ポリシーのみであり、KubernetesとMicroVMではdriver側の設定が用いられます。

静的セクションを変更するには、サンドボックスを破棄して再作成する必要があります。この制約は、[Landlockの公式ドキュメント](https://docs.kernel.org/userspace-api/landlock.html)が示す、一度プロセスツリーへ適用したrulesetは緩和できないという性質と整合しています。なお、OpenShellのLandlock適用にはLandlock ABI v3以降のカーネルが必要です。

ここで運用上見落とせないのが、`landlock.compatibility` の既定値です。設定値は `best_effort`（既定）と `hard_requirement` の2つがあります。既定の `best_effort` では、ホストカーネルの制約などでLandlockのファイルシステムルールを適用できない場合、深刻度の高いファインディングをログへ記録しつつ **ファイルシステムルールなしで起動する** 経路が存在します。ファイルシステム制限の欠落を許容しない環境では、適用失敗時に起動自体を失敗させる `hard_requirement` の明示的な選択が必要です。OpenShellのseccompフィルタは利用者がYAMLで変更できる項目ではなく、ランタイムが自動適用します。[Security Best Practices](https://docs.nvidia.com/openshell/latest/security/best-practices)に規定された適用範囲は2段階に分かれます。

- **起動時プリリュード**：ランタイムが資格確認とブートストラップ検証を終えた直後に適用する（この時点で `PR_SET_NO_NEW_PRIVS` 設定済みかつLinux capabilitiesなし）。`mount`、新mount API群、`pivot_root`、`umount2`、`bpf`、`perf_event_open`、`userfaultfd`、カーネルモジュール読み込み、`kexec` を遮断する。
- **子プロセス側のフィルタ**：プロセスランチャーからネットワーク仲介用フィルタを継承し、各子プロセスが `exec` 直前にLandlock、seccomp自己保護、およびソケットとシステムコールのフィルタを適用する。許可されるソケットドメインは `AF_UNIX`、`AF_NETLINK`（`NETLINK_ROUTE` のみ）と仲介対象の `AF_INET` / `AF_INET6` に限られ、それ以外は `EPERM` で失敗する。また、`ptrace`、`bpf`、`io_uring_setup`、名前空間操作などのシステムコールは無条件に遮断され、`CLONE_NEWUSER` 付きの `unshare` / `clone` など一部は条件付きで遮断される。

### Codexのsandbox：bubblewrapへの移行とseccompの組み合わせ

[Codexの公式ドキュメント](https://learn.chatgpt.com/docs/agent-approvals-security)には、Linuxの現行既定実装として「bwrapとseccompを既定で用いる」と明記されています。以前のLinux実装については、[rust-v0.115.0](https://github.com/openai/codex/releases/tag/rust-v0.115.0)（2026年3月16日公開）に含まれる[PR #13996](https://github.com/openai/codex/pull/13996)によってbubblewrapが既定へ変更された経緯があります。

[codex-rs/linux-sandboxのREADME](https://github.com/openai/codex/blob/main/codex-rs/linux-sandbox/README.md)によると、役割分担は明快です。bubblewrapがファイルシステムと名前空間の隔離を担い、ルート全体を読み取り専用としたうえで書き込み許可ルートだけを開き、`.git` や `.codex` などの保護サブパスを再度読み取り専用で塞ぎます。ユーザー名前空間とPID名前空間の分離、必要時のネットワーク名前空間の分離もbubblewrapが担います。

その内側でプロセスが `PR_SET_NO_NEW_PRIVS` と `seccomp` フィルタを適用し、制限ネットワーク時のネットワーク系システムコール、全モードでの `io_uring`、制限ファイルシステム時の `AF_VSOCK` を遮断します。従来のLandlockは `features.use_legacy_landlock` によるオーバーライドとして残っていますが、管理プロキシ経路や透過TCPモードではbubblewrapのネットワーク名前空間が必須です。macOSでは内蔵のSeatbeltを用い、`--sandbox` モードに応じたプロファイル（`-p`）で `sandbox-exec` を実行します。

### Anthropic `sandbox-runtime`：OS別のネイティブ機構とネットワーク名前空間の除去

Anthropicの `sandbox-runtime`（`srt`）は、OSごとにネイティブの隔離機構を切り替える設計を採用しています。

- **Linux**：`bubblewrap` を用いてファイルシステムを隔離し、ネットワーク名前空間を取り除く。Unixドメインソケットの遮断にはx64およびarm64環境で `seccomp` を使用する。
- **macOS**：`sandbox-exec`（Seatbelt）のプロファイルでファイルシステムとローカル通信先を制限する。
- **Windows（alpha）**：専用の `srt-sandbox` アカウント、書き込み制限トークンとACE、およびマシン全体のWFP（Windows Filtering Platform）フィルタを組み合わせる。

設定はJSONファイル（既定は `~/.srt-settings.json`、Zodスキーマで検証）で行い、ファイルシステム側は `filesystem` セクションの `denyRead`、`allowRead`、`allowWrite`、`denyWrite` で指定します。設定ファイルが存在しない場合は組み込み既定値（ネットワーク全拒否、既定パス外への書き込み拒否、読み取り無制限）で動作します。OpenShellと同様に、ファイルシステムルールは起動時に固定され、後述する `--control-fd` による実行中更新の対象外です。

### microVM型と委譲型：層1の責任の置き場所の違い

残る実装は、プロセス単位のカーネルフィルタではなく、より外側の隔離境界へ層1の役割を委ねています。

- **Docker Sandboxes（`sbx`）**：[公式の隔離ドキュメント](https://docs.docker.com/sandboxes/security/isolation/)によると、ローカルのサンドボックスは軽量仮想マシン（microVM）として起動し、独自のLinuxカーネル、永続VMファイルシステム、およびホストのDockerデーモンから切り離された独立のDocker Engineを持つ。VM内のエージェントは `sudo` 権限を持つ非rootユーザーとして動作しており、隔離の境界はVM内の権限分離ではなくハイパーバイザであると明記されている。なお、クラウドサンドボックス（`--cloud`）のハイパーバイザとmicroVMの隔離詳細は、確認した公式隔離ページの対象外であり未確認である。
- **Google Agent Substrate**：各Actorは専用のgVisor（`runsc`）またはCloud HypervisorのmicroVM内で実行される（`cmd/ateworker-gvisor` と `cmd/ateworker-microvm`）。通常のLinuxコンテナは非サポートと明記されており、全ワークロードが強い隔離境界を前提とする。
- **Kubernetes Agent Sandbox**：[scope-and-layering.md](https://github.com/kubernetes-sigs/agent-sandbox/blob/main/docs/scope-and-layering.md)において、カーネル、ハイパーバイザ、ハードウェアレベルの隔離は自ら実装せず、Podの `RuntimeClass`（gVisorやKata Containersなど）へ全面的に委譲すると規定している。
- **E2B**：サンドボックス1つにつきFirecrackerのmicroVMを1つ割り当てます（[公式リポジトリ e2b-dev/runtime](https://github.com/e2b-dev/runtime)）。ゲスト内ではデーモン `envd` がコマンド実行やファイル操作を受け付ける。

このように、層1を細かく構成してプロセスを絞る系統と、ハイパーバイザやgVisorの境界に任せて内側を自由にする系統があります。前者はOpenShell、Codex、`srt` で、後者はDocker Sandboxes、Agent Substrate、E2Bと、隔離をRuntimeClassへ委譲するAgent Sandboxです。設計の分かれ目は、この2系統の対比に鮮明に現れます。

## 5. 層2：ネットワークの執行（L7プロキシとsupervisorの配置）

エージェントがコードの取得、API呼び出し、パッケージを導入するには外向き通信が避けられません。しかしIPアドレスやポート番号だけのL4フィルタでは、同一のSaaSドメイン上で「Issueの閲覧は許可し、リポジトリの削除は拒否する」といった制御ができません。そこで各実装は、信頼境界の外側にプロキシやsupervisorを配置し、アプリケーション層の通信を検査します。

### OpenShell：バイナリ単位のL7ルールと動的更新

OpenShellのネットワーク制御は既定で全拒否です。ポリシーYAMLの `network_policies` は名前付きルールのマップであり、各ルールが宛先を記述する `endpoints` と、呼び出し元プログラムを限定する `binaries`（`path`）の組で構成されます。OpenShell Researchの[Cedarに関するdev note](https://nvidia.github.io/OpenShell-Research/dev-notes/posts/2026-11-09-cedar-policy-language/)に掲載されているGitHubトリアージの実例は次のとおりです。

```yaml
version: 1
network_policies:
  github_triage:
    endpoints:
      - host: api.github.com
        port: 443
        protocol: rest
        enforcement: enforce
        rules:
          - allow: {
              method: POST,
              path: "/repos/NVIDIA/OpenShell/issues/*/labels",
            }
    binaries:
      - { path: /usr/bin/gh }
```

各エンドポイントでは、宛先として `host`、`port` / `ports`、`path`（glob）、`allowed_ips` を指定できます。検査側の主要フィールドは次のとおりです。

- `protocol`：`rest`、`websocket`、`graphql`、`mcp`、`json-rpc`、`tcp` を選択できる。
- `tls`：TLS接続の扱いを規定する。
- `enforcement`：`enforce` または `audit` を指定する。**既定値は `audit` である**。[Policy Schema Reference](https://docs.nvidia.com/openshell/latest/how-it-works/policies/schema)によれば、`audit` はルールに違反するリクエストを記録しつつ許可し、`enforce` が遮断する。この仕様は見落としやすく、`enforcement: enforce` を明示しないルールでは違反通信が記録されるだけで遮断されない。
- `access`：`read-only`、`read-write`、`full` の段階で権限を規定する。
- `rules` と `deny_rules`：`rules` に `allow`（`method`、`path`、`query`）を並べ、拒否条件である `deny_rules` は `allow` に優先する。

第4章の静的セクションと対照的に、`network_policies` と `network_middlewares` は実行中のサンドボックスに対して再起動なしで変更できます。増分マージには `openshell policy update`、全置換には `openshell policy set` を用います。静的セクションが再作成を要するのと、ネットワークポリシーが動的に更新できるのとの非対称は、執行点の配置の違いに対応しています。カーネル内に適用済みの状態はプロセスの生存期間に結び付きますが、境界外のsupervisorが参照するポリシーは配布し直せます。

### Anthropic `sandbox-runtime`：ホスト側HTTP/SOCKS5プロキシとTLS終端オプション

Anthropicの `sandbox-runtime` も既定でネットワークを全拒否し、ホスト上で動作するHTTPプロキシ（HTTP/HTTPS向け）とSOCKS5プロキシ（SSHやDBなどその他のTCP向け）へ通信を誘導します。隔離境界からホストプロキシへの接続経路はOSごとに異なります。Linuxではネットワーク名前空間を除去したうえでホスト側プロキシのUnixドメインソケットをバインドマウントし、`socat` でブリッジします。macOSではSeatbeltで特定のlocalhostポートだけを許可します。

基本の判定はJSONの `network.allowedDomains` と `network.deniedDomains`（`:port` 形式のポート指定に対応）によるドメイン許可・拒否リストです。さらにDNS解決後のIPアドレスを検査し、ループバック、リンクローカル、クラウドメタデータ、ホスト自身のインタフェースIP、`deniedResolvedAddresses` を遮断します。

これに加え、`srt` は拡張プロキシモードを備えています。オプションの `network.tlsTerminate` を有効にするとインプロセスでTLS終端を行います。この状態では、リクエスト単位の `allowRead` / `allowWrite` / `askRead` / `askWrite` / `denyRead` / `denyWrite` や `filterRequest` によるヘッダ書き換えが動作します。サンドボックス子プロセスなしでプロキシ単体を動かすスタンドアロンモード（`srt proxy`）も用意されています。また、`--control-fd <fd>` を指定すると、ファイルディスクリプタ経由で1行1 JSONの完全設定を受け取り、次の接続からネットワーク設定を動的に差し替えられます。

### Google Agent Substrate：Envoyベースの外部PEP（`atenet-egress`）

Google Agent Substrateは、既定拒否かつフェイルクローズ（PEP未設定や障害時に通信をドロップ）のマルチテナントEnvoyベース・エグレスプロキシである `atenet-egress` を提供します（[egress-traffic](https://github.com/agent-substrate/substrate/blob/main/docs/guides/egress-traffic.md)）。特徴は、`atenet-egress` が外部のPolicy Enforcement Point（PEP）として設計されており、別の実装へ差し替えられる点です。

Actorからの外向きTCPは `atunnel` を経由して `atenet-egress` へのCONNECTトンネルへ転送されます。対応プロトコルはHTTP(S) 1.1/2、`tls_passthrough`（SNI一致による非検査中継）、HTTP/1.1上のWebSocket、平文およびTLSのgRPCであり、標準的なHTTP(S) CONNECTフォワードプロキシや任意のTCPは遮断されます。さらに、リンクローカル宛ての通信はPEPへ到達する前の `ateworker` 段階で遮断され、その他のUDPや非TCP/UDP通信もnftablesなどで落とされます。

### E2B：既定許可のCIDR・ドメインフィルタと制約

E2Bは上記3実装とは逆に、既定では外向きインターネットアクセスを許可しています（[Internet Access](https://docs.e2b.dev/network/internet-access)）。全遮断には `allowInternetAccess: false` を指定し、これは `denyOut: ['0.0.0.0/0']` と等価です。

細粒度の制御は `network.allowOut` と `network.denyOut` で記述します。ここには3つの仕様上の制約があります。第1に、`allowOut` はIP、CIDR、ドメイン名（完全一致、`*.mydomain.com`、キャッチオール `*`）を受け付けますが、`denyOut` はIPとCIDRのみでドメイン指定に非対応です。そのためドメイン許可リストを使う際は `denyOut` で全通信を拒否する設定が前提となります。第2に、許可ルール（`allowOut`）は常に拒否ルール（`denyOut`）に優先します。第3に、ドメインフィルタの対象は **80番ポートのHTTP（`Host` ヘッダ）と443番ポートのTLS（SNI）のみ** です。それ以外のポートはCIDR判定のみとなり、QUIC/HTTP3などのUDPプロトコルはドメインフィルタ非対応です。実行中の設定変更は `updateNetwork` による全置換で行います。

### Docker Sandboxes・Codex・Kubernetes Agent Sandboxの位置づけ

Docker Sandboxesのローカル環境では、外向きTCPがホスト側プロキシを通過します。ネットワークポリシーの強制は透過プロキシが担い、AIサービス向けの資格情報注入はフォワードプロキシが担当する二層構成です。Codexは[公式ドキュメント](https://learn.chatgpt.com/docs/sandboxing)が示すとおりネットワーク既定オフを基本とし、管理プロキシを使う場合はbubblewrapのネットワーク名前空間経由で制御します。Kubernetes Agent Sandboxは、プロセス単位およびアプリケーション層のエグレス検査を明確にコアの範囲外としており、上位レイヤの実装へ委ねています。

### DNSの扱いと残余リスク

ネットワーク執行で盲点になりやすいのがDNSの経路です。4つの実装を比較すると、DNSの封じ方に設計差が出ます。

- **OpenShell**：seccompでDNSクエリ自体を捕捉し、信頼側のsupervisorが名前解決を担う。
- **Agent Substrate**：サンドボックス内のDNSリレーがポリシーで許可されたホスト名のみを転送し、未許可のホスト名には `NXDOMAIN` を返する。
- **`sandbox-runtime`**：ホスト側プロキシで名前解決した後のIPアドレスを検査し、ループバック、リンクローカル、クラウドメタデータ、ホスト自身のインタフェースIPなどを遮断する。
- **E2B**：`allowOut` にドメインを含めると、既定で名前解決用に `8.8.8.8` への全トラフィックが自動許可される。必要に応じて `dnsServers` で最大10個のIPv4サーバを指定するか、空配列 `[]` を渡して `/etc/hosts` 固定へ切り替える設計である。

そして、どれほど精密なドメイン許可リストを組んでも残余リスクは消えません。許可したドメイン（たとえばコードホスティングサービスやクラウドストレージのAPI）そのものを経由すれば、エージェントはローカルのファイルを外部へ持ち出せます。さらに、`tls_passthrough` やL7非検査のTCPでは通信内容の検査自体が行われず、OpenShellで `enforcement` が既定の `audit` のまま残っているエンドポイントでは、違反が記録されても遮断されません。バイナリ単位やHTTPメソッド・パス単位まで絞るOpenShellのアプローチは、この残余リスクを縮小するための設計ですが、後述する資格情報の分離と組み合わせて初めて実効性を持ちます。

## 6. 層3：資格情報の置換

サンドボックス内の環境変数や設定ファイルに置かれたAPIキーは、シェル実行の自由度が高いエージェントからは直接読み取れる状態にあります（この問題の背景は[既存記事](https://illumination-k.dev/ja/techblog/post/01263c78-60fe-422c-974f-2c34b95db42e)で整理しました）。本章では、その解として各実装が備える「資格情報をサンドボックスの外側に保持し、許可された外向き通信の瞬間だけプレースホルダを実物へ置換する仕組み」の方式の違いを比較します。

一次情報を突き合わせると、今回対象とした7実装のうち **5実装** が何らかの形でサンドボックス外からの資格情報置換・注入を備えていることが分かります。

### OpenShell：プレースホルダ置換と「供給」と「認可」の分離

OpenShellでは、サンドボックス内の環境変数に `openshell:resolve:env:KEY` というプレースホルダが配置されます。実物の資格情報はprovider側で管理され、supervisorが外向きリクエストを処理する際に、providerのプロファイルが許可するエンドポイント宛ての通信でのみ置換します。エンドポイント設定では `credential_binding.provider` に加え、リクエストボディ内の書き換えを担う `request_body_credential_rewrite` や、AWS SigV4署名の `credential_signing` も規定されています。

OpenShellの設計で押さえておきたいのは、**providerが資格情報を供給することと、ポリシーがアクセスを許可することは別の決定である** という点です。Cedarに関するdev noteにも明記されているとおり、あるproviderをサンドボックスへ紐付けても、それだけでは対象エンドポイントへの通信は許可されません。アクセス可否を決定するのはあくまで `network_policies` 側であり、両者が揃ったときにのみ資格情報が送出されます。

### Google Agent Substrate：ゼロ資格情報と3系統の供給源

Google Agent Substrateは「Zero credentials in the sandbox（サンドボックス内ゼロ資格情報）」を原則に掲げています（[egress-credential-injection](https://github.com/agent-substrate/substrate/blob/main/docs/guides/egress-credential-injection.md)）。Actor自身はAPIキー、クラウドトークン、Actor ID用のJWTを保持しません。

Actorがプレースホルダ値を入れたヘッダでリクエストを送ると、`atenet-egress` がゲートウェイCAのトラストバンドルを用いてHTTPSをTLS終端し、`EgressPolicy` の `replaceHeaders` に従ってヘッダ値を実物の資格情報へ書き換えてクラスタ外へ送出します。資格情報の供給源は次の3系統に分かれています。

1. **独立したcredential provider**：リファレンス実装はKubernetes Secretsを参照する `cmd/credential-provider/kubernetes-secrets` である。保管先のシークレットストアに直接アクセスするのはプロバイダのみであり、ゲートウェイ自身はシークレットを読まない。
2. **Actor JWT**：`ateapi` がオンデマンドで発行するトークンである。
3. **Token exchange**：Actor JWTをOAuth 2.0トークンエンドポイントへ交換して取得するアクセストークンである。

各Actorには短寿命（1時間）のSPIFFE X.509証明書によるワークロードアイデンティティも付与されます。サンドボックス内にシークレットが存在しないため、メモリやrootfsを丸ごと保存するスナップショットへ資格情報が混入しないという副次的な利点も生まれます。

### Docker Sandboxes・E2B・`sandbox-runtime` の実装方式

残る3つの実装も、それぞれ異なる運用形態に合わせて境界での置換を実装しています。

- **Docker Sandboxes（`sbx`）**：生のAPIキーやトークンをサンドボックス内に置かず、シークレットストア（ローカルとクラウドで別ストア、`sbx secret set` で管理）へ保持する（[Credential Injection](https://docs.docker.com/sandboxes/credentials/injection/)）。ローカルでは、エージェントが `proxy-managed` などのプレースホルダを付けてHTTPSリクエストを送ると、ホスト側のフォワードプロキシがサービス宣言と承認済みcredential bindingsを照合し、指定ヘッダへ実物を書き換える。外部エンドポイントへの注入は原則としてHTTPSのみが対象である。
- **E2B**：`network.rules` を用い、`allowOut` で許可されたホスト宛ての通信に対してエグレスプロキシがTLS終端を行い、HTTPSヘッダを追加し、書き換える。`Secret.fill` によるシークレット注入とワークロードIDトークンの注入に対応しており、平文HTTPには適用されない。
- **Anthropic `sandbox-runtime`（`srt`）**：JSON設定の `credentials` セクションに環境変数・ファイルのマスキングとAWS SigV4署名（`credentials.sigv4`）を備えている。`network.tlsTerminate` および `filterRequest` によるヘッダ書き換えと組み合わせることで、ホスト側プロキシでの資格情報処理を実現する。`credentials.sigv4` は `--control-fd` による実行中更新にも対応している。

### 資格情報置換を持たない側の設計

対照的に、Kubernetes Agent Sandboxは「サンドボックス外での資格情報ブローカリング」をコアの範囲外と明記しています。オーケストレータとしての責務をPodのライフサイクル管理にとどめ、資格情報の扱いは上位のOpenShellやクラスタアドオンへ委譲する判断です。Codexのsandboxについても、今回確認したサンドボックスの一次仕様の範囲では、ホスト側プロキシによる資格情報置換の仕組みは規定されていません。

整理すると、層3の実装方式は4類型に分かれます。プレースホルダ置換型（OpenShell、Agent Substrate、Docker Sandboxesローカル）と、宛先ホスト一致のヘッダ注入型（E2B、Docker Sandboxesクラウドのカスタムシークレット）です。残りは、マスキングと境界での署名・ヘッダ書き換え型（`sandbox-runtime`）と、上位・基盤への委譲型（Kubernetes Agent Sandbox）です。

## 7. 層4：コントロールプレーン（gatewayとcompute driver、CRD）

ここまでの3層が「執行の現場」であるのに対し、層4は「誰がポリシーを持ち、誰が配り、誰がサンドボックスの寿命を管理するか」というコントロールプレーンの設計です。この層の構造を見ると、各実装がそもそもどの問題を解こうとしているのかがはっきりと分かれます。

### OpenShell：gatewayとcompute driverによる境界構築の抽象化

OpenShellはコントロールプレーンとデータプレーンを4つの部品に分離しています。

- **Gateway**：ポリシーと設定の保持・配布、サンドボックスのライフサイクル管理、providerの付与、認可、クライアントからの接続仲介を担う。ポリシー変更に対する形式検証もgateway側の責務である。
- **Compute driver**：gatewayからsandbox specを受け取り、ワークロードと独立したsupervisorの配置、保護チャネル（OpenShell Sandbox Protocol）の接続、ネイティブ手段によるネットワークフェンスの構築を担う。対応driverはDocker、Podman、Kubernetes、MicroVM（`libkrun`）であり、1つのgatewayは一度に1つのdriverを使用する。
- **Supervisor**：境界の信頼側でポリシーを照合し、DNSを解決し、資格情報を置換する。許可された場合に実接続を開く。
- **Sandbox（`openshell-sandbox`）**：境界の内側でワークロードを実行し、呼び出し元特定とトラフィック転送のみを行う。

この構成により、「ポリシーの記述と検証（gateway）」「ポリシーの執行（supervisor）」「隔離境界の組み立て方（compute driver）」が疎結合になります。

### Kubernetes上の位置づけ：Agent SandboxのCRDとOpenShellの未提供CRD

Kubernetes上でOpenShellを動かす場合、OpenShellは独自のスケジューラを持ちません。Kubernetes driverは **Kubernetes Agent Sandbox** を下位の土台として利用します（[セットアップドキュメント](https://github.com/ai-openshell/openshell/blob/main/docs/kubernetes/setup.mdx)）。

Kubernetes Agent Sandbox（現行APIバージョン `v1beta1`）は、4つのCRDを定義しています。

- **コアAPI（`agents.x-k8s.io/v1beta1`）**：`Sandbox`。安定したホスト名、ネットワークアイデンティティ、任意の永続ストレージを持つ単一のステートフルPodを管理し、作成、一時停止・再開、スケジュール削除を制御する。
- **拡張API（`extensions.agents.x-k8s.io/v1beta1`、opt-in）**：`SandboxTemplate`、`SandboxWarmPool`、`SandboxClaim` の3つ。`SandboxTemplate` は再利用可能な設計図を定義する。`SandboxWarmPool` は事前起動済み群を維持して起動遅延を縮小する。`SandboxClaim` はそれらから動的に割り当てを受けるためのものである。

OpenShellのKubernetes driverは、この `agents.x-k8s.io/Sandbox` リソースを作成する側として動作します。ここで注意したいのは、2026年12月21日時点で **OpenShell自身のKubernetes CRDとcontrollerは未提供である** という事実です。

一次情報としてGitHubのIssueとPRを確認すると、状況が正確に追えます。[Issue #6073](https://github.com/ai-openshell/openshell/issues/6073)（open、2026年11月29日作成）がこの点を明記しています。「OpenShellにはサンドボックス向けのKubernetes APIがなく、Kubernetes driverが生成する `agents.x-k8s.io/Sandbox` はPodを記述するだけでポリシー・プロバイダ・テンプレートを含まない」という指摘です。現在、[PR #6149](https://github.com/ai-openshell/openshell/pull/6149)（open、未マージ）でRFC 0030として、任意のKubernetes controllerと3つのCRD（`OpenShellSandbox`、`OpenShellSandboxTemplate`、`OpenShellProvider`）が提案されレビュー中です。

### Google Agent Substrate：問題設定の違い（待機中エージェントの高密度集約）

同じKubernetes向けでありながら、Google Agent SubstrateはOpenShellともAgent Sandboxとも異なる問題設定から設計されています。焦点は「多数の待機中エージェントをいかに高密度かつ低遅延で動かすか」にあります。

Agent Substrateは、スケジューリングとスナップショット管理のための専用のコントロールプレーンを持ちます。[Glossary](https://github.com/agent-substrate/substrate/blob/main/docs/reference/glossary.md)によると、`ActorTemplate`（コンテナイメージとスナップショット設定を定義する不変のクラス定義）と各Actorの状態およびスナップショット参照は、etcdへの高頻度な書き込みを避けるためKubernetesオブジェクトではなくコントロールプレーンDBに保存されます。

実行の単位である **Actor** は `Suspend` と `Resume` の単位であり、`WorkerPool` 内の複数 `Worker` Pod間を移動します。アイドル状態のActorはチェックポイント化してWorkerを解放し、リクエスト到達時に復元します（READMEには500ms未満の高速再開が記載されています）。スナップショットはノード上にローカル保持しつつオブジェクトストレージ（GCSまたはS3）へアップロードされ、次の3段階の粒度（Snapshot Fidelity）を持ちます。

- `VOLUMES`：スナップショット対応ボリューム（現在は `DurableDir`）のみ保持し、再開時はOCIイメージから新規起動してボリュームを復元する。
- `ROOTFS`：ボリュームと起動後のrootfs変更を保持し、メモリは破棄してコールドブートする。
- `MEMORY`：ボリューム、rootfs変更、プロセスメモリをすべて保持してホット再開する（`ActorTemplate` の `preferredFidelity` の既定値であり、上限付きのベストエフォート）。

さらにテンプレート作成時の初回ブートからは、共有の **Golden Snapshot** が自動取得されます。コントロールプレーンが「細粒度のポリシー検証」ではなく「状態のスナップショットとスケジューリング」を中心に組み立てられている点が、OpenShellとの鮮やかな対比です。

### E2BとローカルCLI型のコントロールプレーン

マネージドクラウドの **E2B** は、SDKとAPIを通じてライフサイクル全体を制御します。[Persistence](https://docs.e2b.dev/sandbox/persistence)と[Auto-resume](https://docs.e2b.dev/sandbox/auto-resume)の仕様では、`sandbox.pause()` が既定でファイルシステムとメモリの両方を保存し、`mode: 'filesystem'` を選ぶとファイルシステムのみ保存して再開時に再起動します。公式値として、一時停止はメモリ1 GiBあたり約4秒、再開は約1秒です。一時停止状態のサンドボックスは既定で無期限に保持され、タイムアウト時の自動一時停止（`onTimeout: 'pause'`）やSDK操作・公開URLへのHTTP到達による自動再開（`autoResume: true`）にも対応します。

一方、**`sandbox-runtime`** と **Codexのsandbox** には独立したクラスタコントロールプレーンが存在しません。ローカルのCLIや親プロセスが設定ファイル（`~/.srt-settings.json` やCodexの設定・CLIフラグ）を直接読み込み、子プロセスへ隔離境界を適用します。**Docker Sandboxes** はローカル側では `sbx` CLIがmicroVMとホストプロキシを制御し、クラウド側では `--cloud` を通じてDocker管理基盤のコントロールプレーンへ接続するハイブリッド型です。

層4を横断して整理すると、7実装の違いは「ポリシーを誰が持ち、誰が配り、誰が執行するか」の分担の違いとして表れます。OpenShellは保持と配布をgateway、執行をsupervisor、境界の構築をcompute driverに分けます。Kubernetes Agent Sandboxはライフサイクルの保持だけを引き受け、ポリシーの執行は上位へ委譲します。Agent SubstrateとE2Bはコントロールプレーンがスナップショットと配置までを持ち、執行はそれぞれ外部PEPとプラットフォーム側のエグレス制御が担います。ローカルCLI型は、保持と配布と執行が単一の親プロセスに同居します。

## 8. ポリシーの検証可能性：proverとCedar

層1から層4までを整備してポリシーをサンドボックスの外で執行しても、もう1つの問題が残ります。「そのポリシー自体が、運用者の意図を超えた権限を誤って与えていないか」という検証の問題です。特に、エージェントが遮断された通信を見て新しいネットワークルールの追加を提案する運用や、ベースポリシーへプロジェクト固有のルールを重ねる運用では、人間の目視レビューだけでは抜け漏れを防ぎきれません。

今回調べた7実装の中で、この領域へ踏み込んだ設計と実装を公開しているのがOpenShellです。

### Policy Proverの2つの検証：boundary checkとproposal risk check

OpenShellはSMTソルバに基づく形式検証エンジン **Policy Prover** を備えており、公式ドキュメント（[Policy Prover](https://docs.nvidia.com/openshell/latest/how-it-works/policies/prover)および[Policy Advisor](https://docs.nvidia.com/openshell/latest/how-it-works/policies/advisor)）では、異なる問いに答える2種類の検証が明確に区別されています。公式ドキュメントは、片方の通過がもう片方の通過を保証しないことを明記しています。

1つ目は、独立CLIの `openshell-prover` で実行する **boundary check** です。これは「候補ポリシー（candidate）が、あらかじめ定義された上限ポリシー（boundary）を超えていないか」を静的に比較します。検査対象はファイルシステム、プロセスの識別情報、Landlock設定、L4ネットワーク接続、およびRESTリクエストです。

注目すべきは未対応プロトコルの扱いです。GraphQL、MCP、WebSocket、JSON-RPCのルールを含むポリシーに対して、`openshell-prover` は黙って通過させるのではなく `unsupported` を返し、検査できないことを明示します。判定結果として合格扱いになるのは `within_boundary`（終了コード0）のみであり、それ以外の結果はすべて失敗として扱うよう公式に指示されています。

2つ目は、**Policy Advisor** と連携してgateway内で全提案に対して自動実行される **proposal risk check** です。Policy Advisor（既定は無効、`agent_policy_proposals_enabled` で有効化）は、デフォルト拒否で通信を遮断されたエージェントが新しいネットワークルールを「提案」できる仕組みです。エージェントが提案できるのはネットワークルールの追加のみであり、既存ルールの削除や、filesystem・Landlock・processといった静的セクションの変更はできません。

提案が提出されると、proposal risk checkは「提案ルールを加えた場合」と「加えない場合」でサンドボックスの到達範囲がどう変化するかを比較し、割り当て済みprovider資格情報やL7検査不能なバイナリを踏まえて次の4種のファインディングを検出します。

- `link_local_reach`：リンクローカル（`169.254.0.0/16`、`fe80::/10`）またはクラウドメタデータホスト名への到達が発生すること。
- `l7_bypass_credentialed`：provider資格情報が利用可能なホストに対し、`git`、`ssh`、`nc` などOpenShellがL7検査できないトラフィックを送信可能になること。
- `credential_reach_expansion`：従来到達できなかったホストおよびポートでprovider資格情報を使用可能になること。
- `capability_expansion`：すでにprovider資格情報を使用しているホストおよびポートで、新たなHTTPメソッドを使用可能になること。

これとは別に、プライベートIP、ワイルドカードホスト、49152を超えるポート、DBやキャッシュの既知ポート（`5432`、`6379` など）に対する宛先フラグ検査も行われます。既定の承認モード（`proposal_approval_mode: manual`）ではすべての提案が人間のレビュー待ちとなり、却下時には理由とリスク検査結果がエージェントへ返されて権限範囲を縮小した再提案を促します。`auto` モードをオプトインした場合でも、proverのファインディングまたは宛先フラグが1つでも検出されるか、解析不能（`validation unavailable`）であれば自動承認は遮断され人間レビューへ回ります。ただし、資格情報が関係せず宛先フラグにも触れない新しい公開ホストへの許可は、`auto` モードでは自動承認される点が公式ドキュメントに明記されています。

### Regoの構造的な壁とCedar移行（RFC 0020）の現在地

現行の安定版OpenShellでは、構造化されたポリシーYAMLをRego（Rust実装の評価エンジン `regorus`）で評価しています。しかし、OpenShell Researchの[Cedarに関するdev note](https://nvidia.github.io/OpenShell-Research/dev-notes/posts/2026-11-09-cedar-policy-language/)（2026年11月9日）は、この構成が持つ構造的な課題を率直に述べています。

Regoは汎用的なポリシー言語であるため、「ポリシーP1がポリシーP2以上の許可を与えないか」というポリシー包含関係（containment）に対する一般的な決定手続きを持ちません。そのため現行の `openshell-prover` は、Regoプログラム自体を検証するのではなく、YAMLスキーマに対する手書きのSMTモデルを別途用意して回避しています。この設計では、ポリシーへ新しい機能を追加するたびに、YAMLスキーマ、Regoの評価プログラム、proverのSMTモデルの **3箇所すべてを同期して拡張する義務** がメンテナに生じます。実装と検証モデルが乖離しうる構造でもあります。

これが、RFC 0020で進められている **Cedar** への移行動機です。dev noteが挙げるCedar採用の理由は3点に整理されます。

1. **包含関係の決定可能性**：ポリシーP1がP2の範囲内に収まるかを機械的に判定できる。
2. **証明対象と実行対象の同一性**：形式検証を前提に設計された言語であるため、検証するポリシーと実行時に評価されるポリシーが同一の表現になり、手書きモデルの乖離をなくせる。
3. **標準としての開放性**：広く使われているオープンな標準を利用できる。

ただし、**Cedarへの移行は未完了** です。dev noteのStatus節に明記されているとおり、RFC 0020はレビュー中であり、Cedar対応は開発ビルドでのみ利用可能です。安定版ビルドはCedarポリシーを拒否します。さらに、Cedarのsymbolic compilerを用いたproverのCedar対応も今後の作業として位置づけられており、現時点では未提供です。

他方、比較対象とした残り6実装の一次情報には、同等の形式的なポリシー検証エンジンに関する仕様は確認できませんでした（Kubernetes Agent Sandboxはポリシー検証を明示的にコアの範囲外としています）。ポリシーを執行するだけでなく「ポリシー自体の安全性を証明する」という層は、現時点ではOpenShellが先行して開拓している領域であり、同時にまだ移行途上の領域でもあります。

## 9. まとめ：層ごとの対応表と組み合わせ

ここまで見てきた7つの実装について、8つの比較軸で整理した対応表を以下にまとめます。一次情報で確認できていない項目や対象外の領域は、推測で埋めずその旨を記載しています。

| 実装                                | 隔離プリミティブ                                                                                  | ポリシー執行点                                                                                    | ポリシーの所在と形式                                                                               | 資格情報の扱い                                                                                                             | 動的更新の可否                                                                              | ライフサイクル（起動、snapshot、pause/resume）                                                                               | 対象範囲                                      | ポリシーの検証手段                                                                                                          |
| ----------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| OpenShell                           | 標準コンテナ＋Landlock＋seccomp、またはMicroVM（libkrun）。K8sではAgent SandboxのPodとして実行    | カーネル（Landlock / seccomp user notification）＋信頼側supervisor（L7）                          | gatewayが保持し配布。現行安定版はYAML（Rego評価）、開発ビルドのみCedar対応（移行未完了）           | プレースホルダ（`openshell:resolve:env:KEY`）をsupervisorが許可endpoint時のみ置換。SigV4対応                               | 静的（FS/Landlock/process）は不可（再作成）。動的（network）は `policy update` / `set` で可 | gatewayとcompute driverがライフサイクルを管理（snapshot / pause の詳細は今回の調査対象外）                                   | ローカルCLI（Docker / Podman / MicroVM）、K8s | `openshell-prover`（SMTによるboundary check。REST等対象、MCP等は `unsupported`）とproposal risk check。Cedar proverは未提供 |
| Kubernetes Agent Sandbox            | 自前実装なし（Podの `RuntimeClass` へ全面委譲：gVisor、Kata Containers等）                        | コアはPodライフサイクルのみ（プロセス単位・L7エグレス検査は範囲外と明記）                         | K8s CRD（`Sandbox`、拡張の `SandboxTemplate` / `SandboxWarmPool` / `SandboxClaim`）                | サンドボックス外の資格情報仲介はコアの範囲外と明記                                                                         | ライフサイクル管理が対象（L7ポリシー機構なし）                                              | 作成、一時停止・再開、スケジュール削除。WarmPoolによる事前起動                                                               | K8s                                           | コアの範囲外と明記                                                                                                          |
| Google Agent Substrate              | gVisor（`runsc`）またはCloud Hypervisor microVM（通常コンテナ非対応）                             | `ateworker`（リンクローカル遮断等）＋外部PEPの `atenet-egress`（Envoyベース、差し替え可）         | コントロールプレーンDB上の `ActorTemplate` / Actor状態、`EgressPolicy`                             | サンドボックス内ゼロ資格情報。`atenet-egress` がTLS終端し `replaceHeaders` で置換（3系統＋SPIFFE）                         | 今回の調査範囲では確認できず                                                                | Actor単位で `Suspend` / `Resume`（500ms未満）。3段階snapshot（`VOLUMES` / `ROOTFS` / `MEMORY`）、Golden Snapshot、GCS/S3保存 | K8s                                           | 今回の調査範囲では確認できず                                                                                                |
| Docker Sandboxes (`sbx`)            | ローカルはmicroVM（独自カーネル＋独立Docker Engine）。クラウド（`--cloud`）の隔離詳細は未確認     | ホスト側プロキシ（透過プロキシでネットワーク強制、フォワードプロキシで資格情報注入）              | `sbx` CLI・キットのサービス宣言とcredential bindings、シークレットストア（ローカルとクラウドで別） | プレースホルダ（`proxy-managed` 等）をホスト側フォワードプロキシがHTTPS時に置換。マネージドOAuth・`SSH_AUTH_SOCK` 転送対応 | 今回の調査範囲では確認できず                                                                | 永続VMファイルシステム（ローカル）。スナップショット仕様の詳細は今回の調査範囲では確認できず                                 | ローカルCLI、マネージドクラウド（`--cloud`）  | 今回の調査範囲では確認できず                                                                                                |
| Anthropic `sandbox-runtime` (`srt`) | macOS：Seatbelt、Linux：bubblewrap＋seccomp（Unixソケット）、Windows（alpha）：`srt-sandbox`＋WFP | カーネル／OS隔離＋ホスト側HTTP / SOCKS5プロキシ（任意でTLS終端 `tlsTerminate`、`srt proxy`）      | ローカルJSON（既定 `~/.srt-settings.json`、Zod検証）またはTS/JSライブラリAPI                       | `credentials` セクションで環境変数・ファイルマスキング、AWS SigV4、TLS終端時のヘッダ書換に対応                             | FSは起動時固定。`--control-fd` でネットワーク設定と `credentials.sigv4` を次接続から更新可  | コマンド実行単位の起動・終了                                                                                                 | ローカルCLI、ライブラリ組み込み               | Zodスキーマ検証のみ（形式的な権限検証なし）                                                                                 |
| Codexのsandbox                      | Linux既定：`bwrap`＋`seccomp`（Landlockはlegacyオーバーライド）、macOS：Seatbelt                  | カーネル／OS隔離（管理プロキシ経路時はbwrapのネットワーク名前空間経由）                           | CLIフラグ（`--sandbox`）およびローカル設定ファイル                                                 | 今回の一次仕様の確認範囲にホスト側置換の記載なし                                                                           | 実行ごとに設定を適用（動的更新の仕組みは今回の調査範囲では確認できず）                      | コマンド実行単位の起動・終了                                                                                                 | ローカルCLI                                   | 今回の調査範囲では確認できず                                                                                                |
| E2B                                 | Firecracker microVM（サンドボックスごとに1つ。ゲストデーモン `envd`）                             | プラットフォーム側エグレス制御（IP/CIDR、80番Host・443番SNI）＋TLS終端プロキシ（`network.rules`） | SDK / APIパラメータ（`allowOut` / `denyOut`、`network.rules`）                                     | `network.rules` で許可ホスト宛てHTTPSヘッダへ `Secret.fill`・IDトークン注入                                                | `updateNetwork` で実行中のネットワーク設定を全置換可                                        | `pause()` でFS＋メモリ保存（約4秒/GiB）またはFSのみ。`resume` 約1秒。既定で無期限保持、`onTimeout: 'pause'`、`autoResume`    | マネージドクラウド                            | 今回の調査範囲では確認できず                                                                                                |

表を縦に眺めると、7つの実装は競合する同一カテゴリの製品ではなく、どの層を主責務として引き受けているかで明確に分かれています。主責務の置き方で類型化すると、次の5つに整理できます。

- **ローカルCLIの軽量な執行の類型**（Codexのsandbox、`sandbox-runtime`）：独立したクラスタコントロールプレーンを持たず、層1と層2をOSネイティブの隔離とホスト側プロキシで素早く構成する。層4は親プロセスに同居する。
- **ライフサイクルのオーケストレーションの類型**（Kubernetes Agent Sandbox）：層4のうちライフサイクル管理だけを引き受け、層1はRuntimeClassへ、層2と層3は上位へ委譲する。
- **高密度ライフサイクルとスナップショットの類型**（Google Agent Substrate、E2B）：層4がスナップショットと配置までを担い、層2と層3は外部PEPやプラットフォーム側のエグレス制御が執行する。
- **細粒度ポリシー執行と検証の類型**（OpenShell）：層2のバイナリ単位のL7仲介、層3の資格情報の置換、そして検証可能性までを、境界外のsupervisorとgatewayへ集約する。
- **開発環境の独立性と境界置換の類型**（Docker Sandboxes）：層1をmicroVMと独立Docker Engineで構成し、層3の資格情報注入をホスト側プロキシが引き受ける。

この類型の分離は、単一の実装ですべてを完結させるのではなく、**層を組み合わせて重ねる構成** が現実の設計パターンになりつつあることを示しています。実際に、Kubernetes Agent Sandboxは下位の隔離を `RuntimeClass`（gVisorやKata Containers）へ委譲し、上位のL7エグレス検査、資格情報仲介、ポリシー検証をスコープ外と規定しています。OpenShellのKubernetes driverはすでにその `agents.x-k8s.io/Sandbox` を土台として採用しており、隔離の土台とポリシー執行が別実装の組み合わせで成立しています。なお、PR #6149（RFC 0030）でOpenShell自身のCRDとcontrollerの導入が提案されているのは、この組み合わせをKubernetes APIから扱うための整備です。また、Google Agent Substrateが `atenet-egress` を差し替え可能な外部PEPとして切り離している点や、`sandbox-runtime` がスタンドアロンの `srt proxy` を備えている点も、同じ分離の現れです。

エージェント向けのサンドボックスを設計または評価するとき、「コンテナかmicroVMか」という隔離の階梯だけでは判断材料が足りません。ファイルシステムとシステムコールをカーネルでどう絞るか（既定がfail-openになる経路はないか）。ネットワークのL7判定とDNS解決を誰がどの側で行うか（既定がauditかenforceか）。実物の資格情報がサンドボックスやスナップショットへ入らない構造か。そしてポリシーの変更や提案を人間の目視に頼らず検証できるか。これら4つの層と検証可能性の配置を1つずつ確認することが、実行環境へ移った責任を過不足なく引き受けるための具体的な物差しになります。
