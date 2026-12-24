---
uuid: 01cbc58e-d74a-4377-bf52-f31aedacf509
title: "gVisor、microVM、Kata Containers：通常コンテナのセキュリティの限界と、境界の引き直し方"
description: "通常コンテナがホストカーネル共有ゆえに抱える分離の限界を、Linuxの各種機構と脆弱性事例から整理します。そのうえで「誰がLinux ABIを実装するか」と「どの統合層で使うか」の2軸を使い、gVisor、FirecrackerやCloud Hypervisorなどの軽量VMM、Kata Containersの仕組みと制約、実務での選定分岐を一次情報に基づき解説します。"
category: development
lang: ja
tags:
  - ai-generated
  - security
  - container
  - kubernetes
  - gvisor
  - kata-containers
  - firecracker
created_at: 2026-12-24
updated_at: 2026-12-24
---

非信頼コードや複数テナントを同一ホストで動かす場面では、通常コンテナの分離境界では不十分とされることがあります。対策として挙がるgVisor、FirecrackerやCloud Hypervisorなどの軽量VMM、Kata Containersは同列の3択ではなく、Linux ABIの実装主体と統合層で役割が異なります。

本稿は「[サンドボックス実装の解剖](https://illumination-k.dev/ja/techblog/post/74f7712d-2244-4d29-ad94-47a9952ea20d)」の下層にあたるランタイムと仮想化基盤を扱う続編です。第1章から第5章では一次情報で確認できる構造と仕様を扱い、第6章は一次情報にもとづく判断の枠組み、第7章は筆者の見解です。

## 1. 通常コンテナの分離と、その限界線

### Linux プリミティブの組み合わせで成り立つ通常コンテナ

[OCI Runtime Specification](https://github.com/opencontainers/runtime-spec) 準拠の `runc` 等は、「コンテナ」という単一機能ではなくLinuxカーネルの複数機構を組み合わせて隔離を構成します。

| 機構                     | 主な役割                  | 守れるもの・守れないもの                                                          | 一次情報                                                                                                                               |
| :----------------------- | :------------------------ | :-------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------- |
| Namespaces               | リソースの可視性を分離    | 他コンテナやホストのプロセス等を隠す。共有カーネルの欠陥は防げない                | [namespaces(7)](https://man7.org/linux/man-pages/man7/namespaces.7.html)                                                               |
| cgroups                  | リソース消費を計測・制限  | CPU・メモリ枯渇の DoS を緩和。権限昇格や情報漏洩の境界ではない                    | [cgroups(7)](https://man7.org/linux/man-pages/man7/cgroups.7.html)                                                                     |
| Capabilities             | `root` 特権を細粒度に分割 | 危険な特権を剥奪。許可済み操作や非特権から届くカーネルバグは防げない              | [capabilities(7)](https://man7.org/linux/man-pages/man7/capabilities.7.html)                                                           |
| Seccomp (`seccomp-bpf`)  | 発行可能な syscall を絞る | `kexec_load` や `mount` 等の高リスク syscall を遮断。許可済みの先のバグは露出する | [seccomp(2)](https://man7.org/linux/man-pages/man2/seccomp.2.html)、[Docker Seccomp](https://docs.docker.com/engine/security/seccomp/) |
| LSM (AppArmor / SELinux) | 強制アクセス制御          | 多層防御の追加層。共有カーネル内部の欠陥を単独では無効化しない                    | [K8s Kernel Constraints](https://kubernetes.io/docs/concepts/security/linux-kernel-security-constraints/)                              |

多層防御を重ねても、コンテナ内プロセスが発行するシステムコールは最終的にホストのLinuxカーネルへ直接届きます。

### 公式ドキュメントにおける「境界」の位置づけ

「Containers Don't Contain」はRed HatのDan Walsh氏が広めた警句であり、Kubernetesの公式仕様がコンテナを境界ではないと断言しているわけではありません。[Kubernetes の Multi-tenancy ドキュメント](https://kubernetes.io/docs/concepts/security/multi-tenancy/) は、信頼関係のある組織内向けのSoft Multi-TenancyはNamespaceやRBAC、NetworkPolicy等の論理分離で対応できるとします。一方で、悪意あるワークロードや非信頼テナントを扱うHard Multi-Tenancyについては標準コンテナ単独では不十分とし、[RuntimeClass](https://kubernetes.io/docs/concepts/containers/runtime-class/) 経由のサンドボックスランタイムや専用ノード・専用クラスタを挙げています。RuntimeClassの公式ページでも、ハードウェア仮想化を使うランタイムで追加の分離が得られる代わりにオーバーヘッドを払う関係として説明されています。

### 強化の現在地とジレンマ：User Namespaces

通常コンテナ側の強化策として、コンテナ内のUID 0（`root`）をホスト側の非特権UIDへ割り当てるUser Namespacesが進みました。Dockerの [userns-remap](https://docs.docker.com/engine/security/userns-remap/) や [Rootless モード](https://docs.docker.com/engine/security/rootless/) に加え、KubernetesのPod向けUser Namespaces（`spec.hostUsers: false`）もv1.30 Beta、v1.33既定有効化を経て [v1.36 で GA](https://kubernetes.io/docs/concepts/workloads/pods/user-namespaces/) に達しています。

しかし [user_namespaces(7)](https://man7.org/linux/man-pages/man7/user_namespaces.7.html) のとおり、Linux 3.8以降は非特権プロセスが `CLONE_NEWUSER` で新たな名前空間を作り、内部で `UID 0` や `CAP_SYS_ADMIN` を得られます。その結果、本来ホストの `root` でなければ届かなかったカーネルコードパスに非特権から到達でき、脱出後の被害を抑える機構が共有カーネルへの入口を増やす側面を持ちます。

### 共有カーネルとランタイムの攻撃面を示す事例

- **CVE-2022-0185（`fs/fs_context.c`）**：`legacy_parse_param` の整数アンダーフローによるカーネルヒープ破壊で、user namespace経由で特権コードパスに届きホスト脱出につながりうる事例です（[NVD](https://nvd.nist.gov/vuln/detail/CVE-2022-0185)）。
- **CVE-2022-0847（Dirty Pipe）**：パイプバッファ管理の欠陥により、非特権から読み取り専用ファイルのページキャッシュを書き換えられた脆弱性です（[NVD](https://nvd.nist.gov/vuln/detail/CVE-2022-0847)）。
- **CVE-2024-21626（`runc` FD リーク）**：OCIランタイム内部のFDリークと `process.cwd` 操作でホストの名前空間へ脱出できた事例であり、ランタイム自体も攻撃面になりえます（[GHSA-xr7r-f8xq-vfvv](https://github.com/opencontainers/runc/security/advisories/GHSA-xr7r-f8xq-vfvv)）。

## 2. 境界を引き直すための評価軸とレイヤー構造

### 同じレイヤーの「3択」ではない

gVisor、FirecrackerやCloud Hypervisor、Kata Containersは同じ技術層の製品ではありません。

- **gVisor（`runsc`）と Kata Containers（`containerd-shim-kata-v2`）**：OCIランタイムやcontainerd shim v2 / CRI層に位置し、Kubernetesの `RuntimeClass` として差し替える。
- **Firecracker と Cloud Hypervisor**：KVM（Cloud HypervisorはMSHVも）で仮想マシンを動かすVMM層に位置し、Kata Containersがバックエンドとして呼び出す包含関係にある。

包含関係を図にすると次のとおりです。Kataはランタイム層に位置し、VMM層の部品をバックエンドとして呼び出します。

```mermaid
graph TB
  subgraph RT["OCI / CRI ランタイムの層"]
    RC["RuntimeClass"]
    RUNC["通常コンテナ (runc)"]
    RUNSC["gVisor (runsc)"]
    KATA["Kata Containers (shim v2 / runtime-rs)"]
    RC --> RUNC
    RC --> RUNSC
    RC --> KATA
  end
  subgraph VMML["VMM の層"]
    QEMU["QEMU"]
    CH["Cloud Hypervisor"]
    DB["Dragonball (Kata 内蔵)"]
    FC["Firecracker"]
  end
  ORCH["専用オーケストレータ (AWS Lambda 等)"]
  KATA --> QEMU
  KATA --> CH
  KATA --> DB
  KATA -.-> FC
  ORCH --> FC
  ORCH --> CH
  QEMU --> HOST["ホストカーネル / KVM"]
  CH --> HOST
  DB --> HOST
  FC --> HOST
  RUNC --> HOST
  RUNSC --> HOST
```

一方、実務ではOCI / Kubernetesを介さず専用オーケストレータから直接VMMを制御する設計（AWS Lambdaや独自のコード実行基盤等）が、gVisorやKataと並ぶ選択肢になります。

### 2軸で見る境界の引き直し方

本稿では、各方式を「誰がLinux ABIを実装するか」と「どの統合層で使うか」の2軸の枠組みで整理します。

| Linux ABI の実装主体           | VMM API を直接制御する層                    | OCI / Kubernetes `RuntimeClass` の層                         |
| :----------------------------- | :------------------------------------------ | :----------------------------------------------------------- |
| ホストカーネル                 | 該当なし（プロセス直接実行）                | 通常コンテナ（`runc` 等）                                    |
| ユーザー空間カーネル（Sentry） | 該当なし                                    | gVisor（`runsc`）                                            |
| 専用ゲストカーネル（VM）       | Firecracker / Cloud Hypervisor 等を直接制御 | Kata Containers（QEMU / CH / Dragonball / Firecracker※1 等） |

※1 Kata 4.x（`runtime-rs`）におけるFirecrackerの位置づけは第5章の注記を参照してください。

syscallの経路で見ると、3方式の違いは「アプリとホストカーネルの間に何が挟まるか」に表れます。

```mermaid
graph LR
  subgraph A["通常コンテナ"]
    A1["アプリ"] --> A2["ホストカーネル"]
  end
  subgraph B["gVisor"]
    B1["アプリ"] --> B2["Sentry"] --> B3["ホストカーネル"]
  end
  subgraph C["Kata / microVM"]
    C1["アプリ"] --> C2["ゲストカーネル"] --> C3["VMM"] --> C4["ホストカーネル / KVM"]
  end
```

なお、VMかどうかの境界線はKVMの有無ではなく、独立したゲストカーネルを起動するかで分かれます（gVisorのKVMプラットフォームは第3章で扱います）。

### 方式を比較するための 6 つの評価軸

本稿では、第3章以降を次の6軸の枠組みで読み解きます。

1. **境界位置と TCB**：ワークロードとホスト間の境界と、ホスト側に残るプロセス群（Sentry、VMM、shim、エージェントAPI等）の閉じ込め方。
2. **実行環境の前提**：`/dev/kvm`（ベアメタルやネスト仮想化）が必須か、通常のクラウドVMノードで動くか。
3. **起動・密度と定常性能のトレードオフ**：起動の軽さや集積密度と、高頻度syscall・ファイルI/O性能の傾向。
4. **互換性**：Linux syscall互換性とKubernetes機能互換性。
5. **ホストとの共有面**：ファイル共有（`directfs`、`virtio-fs`）、ネットワーク経路、スナップショット復元など境界をまたぐ接点。
6. **境界を引き直しても残る共有面**：物理CPUキャッシュやSMTを介したサイドチャネル、GPUドライバ境界などランタイム単独で消せない要素。

### 数値の横並び比較表を作らない理由

本稿では起動時間やメモリ使用量の横並び比較表を載せません。Firecrackerの [SPECIFICATION.md](https://github.com/firecracker-microvm/firecracker/blob/main/SPECIFICATION.md) は項目ごとに条件が付いた約束値で一部はテスト未整備であり、Cloud Hypervisorの公式文書には同等の数値約束が見当たらず、gVisorの有名な論文値も旧構成の計測であるためです。条件の異なる数値を並べると誤読を招くため、一次情報の数値は出典と条件つきで個別に引用します。

## 3. gVisor：ユーザー空間カーネルで Linux ABI を差し替える

### アーキテクチャ：Sentry、Gofer、directfs

[gVisor](https://gvisor.dev/docs/architecture_guide/intro/) はOCI準拠ランタイム `runsc` として動作し、サンドボックスごとにGo製のユーザー空間カーネル **Sentry** を起動します。Sentryはアプリケーションのシステムコールを横取りし、メモリ管理、シグナル、スレッド同期、仮想ファイルシステムなどを自ら実装して応答します（[Resources](https://gvisor.dev/docs/architecture_guide/resources/)）。

ファイルアクセスは当初、Sentryにホストのファイルを開く権限を与えず **Gofer** プロセスへUNIXドメインソケット越しに委譲し、プロトコルも9Pから独自の **LISAFS** へ進化しました（[Filesystem](https://gvisor.dev/docs/user_guide/filesystem/)）。現在はGofer往復のIPCコストを省く **directfs** が現行デフォルトです（[directfs ブログ](https://gvisor.dev/blog/2023/06/27/faster-filesystem-access-with-directfs/)）。Goferが隔離されたmount namespaceと `pivot_root` でマウントを準備し、FDを `SCM_RIGHTS` でSentryに渡すことで、Sentryが `openat(2)` や `fstatat(2)` 等のFD相対syscallを直接発行します。

### プラットフォーム：systrap、KVM、非推奨の ptrace

syscall捕捉方式をプラットフォームと呼びます（[Platforms](https://gvisor.dev/docs/architecture_guide/platforms/)）。

- **`systrap`（現行デフォルト）**：2023年に発表され（[Releasing Systrap](https://gvisor.dev/blog/2023/04/28/releasing-systrap/)）、`SECCOMP_RET_TRAP`、シグナルハンドラ、共有メモリ、バイナリリライティングで `ptrace` の重いコンテキストスイッチを避け、`/dev/kvm` 不要で通常のクラウドVMノードでも動作する。
- **`KVM`**：ホストのKVMでアドレス空間・リング分離を利用する。`/dev/kvm` が必須で、公式はベアメタルならKVM、VM内では `systrap` を推奨している。
- **`ptrace`（非推奨・非サポート）**：初期方式で、将来の削除対象である。

**`KVM` プラットフォームは独立したゲスト Linux カーネルを起動する VM ではありません。** [Platforms の設計文書](https://gvisor.dev/docs/architecture_guide/platforms/) のとおり、Sentry自身が「ゲストOS兼VMM」としてKVM上で動きプロセスモデルを維持します。そのため、syscallをSentryが実装する構造も互換性制約も `systrap` と同じです。

### ネットワーク：Netstack と hostinet

デフォルト（`--network=sandbox`）ではSentry内のGo製TCP/IPスタック **Netstack** がL3 / L4処理を完結させ、ホストカーネルのネットワークスタックから隔離します（[Networking](https://gvisor.dev/docs/architecture_guide/networking/)）。一方、`--network=host`（**hostinet**）はホストのネットワークスタックを直接使うため性能は上がりますが、ホスト側の攻撃面が露出し分離は弱まります。

### ホスト側への閉じ込めと、残るサイドチャネル

Sentry自体にも厳格な `seccomp-bpf` アローリストが適用されます（[Security](https://gvisor.dev/docs/architecture_guide/security/)）。2019年時点のgVisor公式ブログによる集計（Linux 5.3.11時代、約350個のsyscallを対象としたGofer経由モデル）では、Sentryがホストへ発行できるsyscallは**ネットワーク無効時 53 個、有効時 68 個**とされていました。ただしこれは2019年時点の集計で現行の数とは限らず、現行デフォルトの **directfs** 有効時は譲渡されたFDを操作するため `openat(2)` や `fstatat(2)` 等を許可するよう `seccomp` フィルタが変わります（directfs時の正確な許可総数は公式文書上で未確認）。代わりにSentryは空ディレクトリへの `pivot_root` と隔離名前空間に置かれ、`O_NOFOLLOW` 等のフラグ制約で逸脱を防ぐ設計です（[directfs ブログ](https://gvisor.dev/blog/2023/06/27/faster-filesystem-access-with-directfs/)）。

また [Security Guide](https://gvisor.dev/docs/architecture_guide/security/) は、CPU命令をネイティブ実行するため **Spectre や L1TF などのハードウェアサイドチャネル攻撃に対する直接の防御を提供しない**と明記しており、対策はホストカーネルやマイクロコード側に委ねられます。

### 互換性の制約：syscall 実装率と GPU（nvproxy）

自動生成される公式互換表の2026年12月24日確認時点の値では、Linux/amd64で対象385個中 **296 個が実装済み（完全または部分）、89 個が未サポート**です（[amd64 compatibility](https://gvisor.dev/docs/user_guide/compatibility/linux/amd64/)）。この表は自動生成されるため、確認時点のバージョンにより値は変動しえます。未サポート例に `io_uring` がありますが、標準ライブラリが `epoll` 等へフォールバックするケースも多く、直ちに動かないとは限りません。

GPU利用時は `--nvproxy` がホスト側の検証済みNVIDIAドライバへの `ioctl` を許可リスト形式でプロキシします（[GPU Support](https://gvisor.dev/docs/user_guide/gpu/)）。ホスト側ドライバをプロキシ経由で使う仕組みであるため、VMのVFIOパススルーによるデバイス隔離とは性質が異なります。

### 性能特性と古い論文値の扱い

[Performance Guide](https://gvisor.dev/docs/architecture_guide/performance/) のとおり、ゲストカーネル起動が不要なため起動は軽量ですが、境界越えのコストから高頻度なsyscall、細かいファイルI/O、高スループット通信でオーバーヘッドが目立ちやすい特性があります。

よく引用されるHotCloud '19論文（[Young et al.](https://www.usenix.org/conference/hotcloud19/presentation/young)）は、`runc` 比で生syscallが **2.2 倍以上**、小ファイルopen/readが **最大約 11 倍**の遅延を報告していますが、これは **`ptrace` がデフォルトでファイル I/O が 9P Gofer 経由だった時代の測定**です。現行構成については、ベンダー計測で `ptrace` 比（[systrap ブログ](https://gvisor.dev/blog/2023/04/28/releasing-systrap/)）やGofer比（[directfs ブログ](https://gvisor.dev/blog/2023/06/27/faster-filesystem-access-with-directfs/)：`stat(2)` 反復 **2 倍超**、Rubyロード **17% 短縮**）での改善が報告されています。一方で、`runc` との現行比較は一次情報で確認できません。

## 4. microVM / 軽量 VMM：ゲストカーネルで境界を作る部品

ハードウェア仮想化で独立したゲストカーネルを起動する方式の中核が軽量VMMです。本章ではRust製のFirecrackerとCloud Hypervisor（自らをmicroVMとは称さない）を扱います。

### Firecracker：最小主義に徹した microVM 用 VMM

[Firecracker](https://github.com/firecracker-microvm/firecracker/blob/main/README.md) はAWSがLambda等向けにRustで開発したKVMベースVMMです（2026年12月時点の最新は [v1.19.0](https://github.com/firecracker-microvm/firecracker/releases)、2026-12-17公開）。[CHARTER.md](https://github.com/firecracker-microvm/firecracker/blob/main/CHARTER.md) は、ワークロードを「守るべき対象かつ悪意あるもの」とみなして誤ってセキュリティを無効化できない設計（Built-In Security）と、不要な機能を実装しない最小主義（Minimalist in Features）を掲げています。

デバイスモデルも `virtio-net`、`virtio-block`、`vsock`、シリアルコンソール（とリセット用の最小コントローラ）に限定されています（[docs/design.md](https://github.com/firecracker-microvm/firecracker/blob/main/docs/design.md)）。virtio PCIのhotplugとVFIOパススルーはDeveloper Previewで、EC2上の「Nitro Sandbox」もREADMEに記載があります。

### 多層防御と条件つきの公式約束値

Firecrackerの脅威モデルではvCPUスレッドを起動時点で悪意あるコードとみなします（[docs/design.md](https://github.com/firecracker-microvm/firecracker/blob/main/docs/design.md)）。KVM境界の外側に**スレッド単位のseccomp（既定有効）**と、cgroup・namespace・chroot・特権剥奪する **jailer** を重ねるのが本番前提で、egress制御はホスト側が担います。

性能・リソース上限は [SPECIFICATION.md](https://github.com/firecracker-microvm/firecracker/blob/main/SPECIFICATION.md) に明文化されCIで検証されています。AWSの `.metal` 環境（`M5D.metal` はHT無効）を前提とした項目ごとの条件つき約束値で、CPU性能やスループット等はテスト未整備（integration test pending）と注記されています。CI検証済みの代表2項目は次のとおりです。

- **VMM スレッドのメモリオーバーヘッド**：5 MiB以下（1 vCPU、128 MiB RAM、調整済みゲストカーネル構成。MMDS除く）
- **起動時間（`InstanceStart`〜`/sbin/init` 開始）**：125 ms以下（シリアル無効、最小カーネル・最小rootfs）

### スナップショット復元に伴うセキュリティ上の落とし穴

Firecrackerは別プロセスでのスナップショット復元（メモリのオンデマンド読み込みとCoW）に対応します（[snapshot-support.md](https://github.com/firecracker-microvm/firecracker/blob/main/docs/snapshotting/snapshot-support.md)）。ただし境界の安全性に関わる2点の警告があります。第1に、**同一スナップショットから複数回 resume すると ID、乱数シード、エントロピープール、暗号トークンの一意性が失われるため、公式文書は明確に「insecure とみなす」と警告しています**。第2に、スナップショットファイル自体は基本的な健全性チェックしか行わない「信頼される入力」扱いであり、細工されたファイルへの防御は前提としていません（[docs/design.md](https://github.com/firecracker-microvm/firecracker/blob/main/docs/design.md)）。

### Cloud Hypervisor と、Firecracker との設計方針の対比

[Cloud Hypervisor](https://github.com/cloud-hypervisor/cloud-hypervisor/blob/main/README.md) は `rust-vmm` ベースのRust製VMMで、自らを**「Cloud Workloads向けのモダンVMM」**と位置づけます（[device_model.md](https://github.com/cloud-hypervisor/cloud-hypervisor/blob/main/docs/device_model.md)）。Firecrackerとの設計方針の違いは次のとおりです。

| 観点               | Firecracker                                   | Cloud Hypervisor                              |
| :----------------- | :-------------------------------------------- | :-------------------------------------------- |
| 自己定義           | サーバーレス・コンテナ向け microVM 用 VMM     | クラウドワークロード向けモダン VMM            |
| 機能方針           | 徹底した最小主義（CHARTER で明言）            | hotplug、live migration、Windows、UEFI を包含 |
| ハイパーバイザ     | KVM（および EC2 上の Nitro Sandbox）          | KVM / MSHV                                    |
| ホストカーネル要件 | テスト済み：5.10 / 6.1 / 6.18（AWS `.metal`） | 6.8 以上                                      |
| 数値の公式約束     | SPECIFICATION.md で CI 検証（条件付き）       | 公式 README 等に同等記載なし                  |

なお、Cloud Hypervisor本体の文書では、スレッド単位の細粒度seccompフィルタに関する記述は本稿の調査範囲で未確認です。

### VMM 単独は OCI / CRI 統合を持たない

VMMは仮想マシンを起動・管理する部品であり、OCIイメージ展開やKubernetes CRI適合は自前の責務ではありません。Firecrackerを `containerd` へ統合していた `firecracker-containerd` は **2026年11月10日に公式アーカイブ（読み取り専用）**となりました。メンテナは代替候補としてKata Containersや `apple/container`、`nerdbox`（libkrun）を挙げています（[firecracker-containerd](https://github.com/firecracker-microvm/firecracker-containerd)）。VMM単独ではOCI / CRI統合を持たない一例です。

## 5. Kata Containers：VM 境界を OCI / Kubernetes の作法に載せる統合層

### 位置づけと 4.x における `runtime-rs` への転換

[Kata Containers](https://github.com/kata-containers/kata-containers/blob/main/docs/design/architecture/README.md) は、標準コンテナやKubernetes Podの作法のままハードウェア仮想化を**「第2の防御層（second layer of defence）」**として追加するOCI / CRI準拠ランタイムです。現行メジャー系は4.xで、最新は4.5.0（2026-12-18公開、[VERSION](https://github.com/kata-containers/kata-containers/blob/main/VERSION)）です。[4.0.0](https://github.com/kata-containers/kata-containers/releases/tag/4.0.0) でRust製の **`runtime-rs` がデフォルト**になり、Tokioベースのcontainerd shim v2実装に内蔵VMMの **Dragonball** を同一プロセスで動かす構成を含んでいます（[runtime-rs README](https://github.com/kata-containers/kata-containers/blob/main/src/runtime-rs/README.md)）。

### アーキテクチャ：shim v2、kata-agent、ゲスト内の二重コンテナ化

Kataの実行構造は次の3点です（[architecture/README.md](https://github.com/kata-containers/kata-containers/blob/main/docs/design/architecture/README.md)）。

- **Pod ごとに 1 shim + 1 VM**：containerd shim v2互換で、同一Pod内の複数コンテナは同じVM内に配置される。
- **`kata-agent` と ttRPC over VSOCK**：ホスト側ランタイムとゲスト内のRust製 `kata-agent` が `vsock` 上のttRPCでコンテナを制御する。エージェントのAPIをRegoポリシーで制限できる。
- **ゲスト内での再コンテナ化**：VM内でも各ワークロードをcgroupとnamespaceでコンテナ化し、VM環境からの隔離、同一Pod内コンテナ間の隔離、リソース管理を維持する。

実行構造を図にすると次のとおりです。ホスト側のshimがVMM経由でVMを起動し、ゲスト内の `kata-agent` がコンテナの生成と管理を引き受けます。

```mermaid
graph TB
  subgraph HOSTG["ホスト"]
    CD["containerd"] --> SHIM["shim v2 / runtime-rs"]
    SHIM --> VMM["VMM (QEMU / Cloud Hypervisor / Dragonball 等)"]
  end
  subgraph GUEST["ゲスト VM (Pod ごとに 1 台)"]
    AGENT["kata-agent"]
    C1["コンテナ A"]
    C2["コンテナ B"]
    AGENT --> C1
    AGENT --> C2
  end
  SHIM -- "ttRPC over VSOCK" --> AGENT
  VMM -.-> AGENT
```

### バックエンド VMM の選択と、層の違いによる 2 つの注意点

[hypervisors.md](https://github.com/kata-containers/kata-containers/blob/main/docs/hypervisors.md) 等の設計文書にもとづく主要バックエンドの整理は次のとおりです。

| バックエンド VMM | 言語 | Kata での GPU | Kata での TDX / SEV-SNP | Kata 経由での主な特徴と制約                                       |
| :--------------- | :--- | :------------ | :---------------------- | :---------------------------------------------------------------- |
| QEMU             | C    | 対応          | 対応                    | NVIDIA GPU パススルー（VFIO）と機密計算に対応                     |
| Cloud Hypervisor | Rust | 非対応        | 非対応                  | Rust 製 VMM。Kata 経由では GPU・機密計算には非対応                |
| Dragonball       | Rust | 非対応        | 非対応                  | `runtime-rs` 内蔵で shim と同一プロセス動作                       |
| Firecracker※1    | Rust | 非対応        | 非対応                  | Kata 経由では `virtio-fs`・hotplug・VFIO なし、CRI 互換は Partial |

※ほかにRust製のStratoVirtも掲載されています。また、※1の4.xにおける位置づけは以下の注記を参照してください。

ここで層の分離に関わる2点に注意が必要です。

第1に、**VMM 本体の能力と Kata 経由の能力は一致しません**。Firecracker本体にはVFIOやPCI hotplugのDeveloper Previewがあります。一方、Kataの [virtualization.md](https://github.com/kata-containers/kata-containers/blob/main/docs/design/virtualization.md) ではFirecrackerバックエンドは `virtio-fs`・hotplug・VFIOがなく、CRI互換はPartialとされています。[手順書](https://github.com/kata-containers/kata-containers/blob/main/docs/how-to/how-to-use-kata-containers-with-firecracker.md) でもdevmapper snapshotterとjailerの構成が前提です。

第2に、**Kata 4.x における Firecracker の位置づけ**です。`runtime-rs` にはFirecracker用の実装コードと設定（`configuration-rs-fc.toml.in`）が存在し、`runtime-rs` READMEの対応一覧にも載っています。しかし、Kata [4.0.0 のリリースノート](https://github.com/kata-containers/kata-containers/releases/tag/4.0.0) で対応ハイパーバイザとして挙げられたのは **QEMU、Cloud Hypervisor、Dragonball であり、Firecracker は含まれていません**。4.5.0時点の位置づけは未確認です（第4章の `firecracker-containerd` メンテナは代替にKataを挙げており、採用前に現行版の対応状況を確認する必要があります）。

### Kubernetes 連携（RuntimeClass・Pod Overhead）と主な制限

Kubernetesでは [RuntimeClass](https://kubernetes.io/docs/concepts/containers/runtime-class/) の `runtimeClassName` でKataを指定し、VM分の固定リソース消費を `overhead` フィールドの **Pod Overhead**（v1.24でStable、Kata 4.0でも静的見積もり精度を改善）でスケジューラへ申告します。

VM境界を挟むことによる制限のうち、境界に関わる主な3点は次のとおりです（[Limitations.md](https://github.com/kata-containers/kata-containers/blob/main/docs/Limitations.md)）。

- **`hostNetwork` 非対応**：ゲストVMが独自のネットワーク空間を持つため共有前提と噛み合わず、ホストのネットワーク設定を損なうおそれがある。
- **`privileged` の意味の変化**：特権はゲストVM内に限定され、ホストデバイス付与の既定動作は無効化が必要である。
- **`hostPath` と共有面**：通常は `virtio-fs` 等でホストとのファイル共有面が増える。TEE環境ではコピー挙動に切り替わり、`/proc` へのbind mountにも制限がある。

## 6. 選び方：2段階の分岐と「使わない」選択肢

各方式は同じレイヤーの3択ではないため、実務での選定は「統合層」と「隔離方式」の **2 段階の分岐** と「導入しない選択肢」で整理できます。

### 分岐 1：OCI / Kubernetes を維持するか、VMM を直接制御するか

- **VMM 直接制御**：AWS Lambda型の一時的コード実行基盤やFaaSのようにPodや多様なKubernetes機能が不要で、極小TCBや起動・密度を最優先する経路である。イメージ管理、スケジューリング、egress制御、jailer運用、スナップショット時のエントロピー・ID管理まで自前で担う。
- **OCI / Kubernetes（`RuntimeClass`）維持**：既存のCI/CDやOCIイメージ、Kubernetes運用を活かしつつ特定ワークロードの境界を強化する経路で、分岐2へ進む。

### 分岐 2（RuntimeClass 維持時）：gVisor か、Kata Containers か

一次情報で確認できる前提と制約にもとづく主な判断軸は次の3点です。

| 判断軸            | gVisor（`runsc`）が適合しやすい条件                                     | Kata Containers が適合しやすい条件                                 |
| :---------------- | :---------------------------------------------------------------------- | :----------------------------------------------------------------- |
| 実行環境の前提    | 通常のクラウド VM ノード（`/dev/kvm` なし）で `systrap` を使いたい      | ベアメタルやネスト仮想化対応ノードなど `/dev/kvm` が使える         |
| アプリの互換性    | 未実装 syscall（`io_uring` 等）に依存しない Web・バッチ・スクリプト実行 | 特殊な syscall やカーネル機能を含め Linux ゲストカーネル互換が必要 |
| GPU・ハードウェア | `nvproxy` のプロキシ方式で要件を満たせる                                | VFIO パススルーによる GPU 隔離が必要（Kata + QEMU）                |

Kataを選んだ場合の下層VMMは、GPUのVFIOパススルーや機密計算が要るなら **QEMU**、Rust製VMMを重視するなら **Cloud Hypervisor** や内蔵型の **Dragonball** というように必要機能とTCBのバランスから選びます。なお [RuntimeClass](https://kubernetes.io/docs/concepts/containers/runtime-class/) は同一クラスタ内に複数ハンドラを共存できるため、社内サービスは `runc`、軽量な非信頼コードはgVisor、高い互換性やVFIOが要るワークロードはKata、といった **Pod 単位の混在運用** が可能です。

### やらない選択肢：専用ノード・専用クラスタによる分離

[Kubernetes Multi-tenancy](https://kubernetes.io/docs/concepts/security/multi-tenancy/) が示すとおり、Hard Multi-Tenancyの現実解はサンドボックスランタイムだけではなく、**専用ノード（ノードプール分離）**や**専用クラスタ**もあります。テナント数が少なくクラウドVM単位で分離できる規模なら、基盤側ハイパーバイザ境界を使うほうが特殊なランタイム設定や非対応機能の回避を避けられます。短命で不特定多数のワークロードを高密度に相乗りさせる場合に、細かい粒度の境界の必要性が高まります。

### 本稿の範囲外：機密計算（Confidential Computing）

Kata + QEMUはIntel TDXやAMD SEV-SNPにも対応しますが、本稿の対象は**「悪意あるゲストからホストや他テナントを守る」**境界です。機密計算は**「侵害されうるホストからゲストを守る」**逆向きの脅威モデルとアテステーション機構を扱うため、本稿では範囲外としています。

## 7. 筆者の整理：境界を引き直すとは何を選ぶことか

最後に、ここまでの一次情報を踏まえた筆者自身の見解を述べます。

コンテナのセキュリティ議論は「カーネル共有だから危険、VMなら安全」という二項対立に陥りがちです。しかしどの方式を選んでも閉じた箱が手に入るわけではなく、**「どのコンポーネントを信頼し、どの共有面と制約を引き受けるか」を移し替えている**に過ぎません。

gVisorは巨大なホストカーネルの代わりにGo製のSentryと外側の `seccomp`・`pivot_root` を信頼の土台に置きますが、既定の `directfs` やオプションの `hostinet` のように、性能を引き上げる経路ほどホスト側との接点が近づく構造を持っています。一方のFirecrackerやKata Containersは独立したゲストカーネルを差し込む代わりに、ホスト側にはVMM、shim、`virtiofsd`、エージェントAPIといった別の攻撃面が現れ、スナップショットの再利用や `hostPath` 共有といった運用判断が境界の強度を左右します。

さらに、gVisorだけでなくFirecrackerやCloud HypervisorなどのVMMを使う場合も、物理CPUやキャッシュを共有する限りハードウェアサイドチャネルをランタイム単独で解消できるわけではありません。ホスト側のカーネル・マイクロコード対策やSMTの扱いとセットで運用する宿題が残ります。また、KataがVM境界を「第2の防御層」と呼びゲスト内でもnamespaceとcgroupの再コンテナ化を続けます。FirecrackerもKVMの外側にjailerとseccompを必須とします。このように、通常コンテナのプリミティブは過去のものではなく、多層防御の不可欠な部品として残り続けます。

実務ではツール名から入るのではなく、第2章の2軸に立ち返って「`/dev/kvm` は使えるか」「`RuntimeClass` を維持するか」「専用ノード分離では間に合わない密度か」を順に問い直すことが、必要な境界とコストを見極める出発点になると筆者は考えます。
