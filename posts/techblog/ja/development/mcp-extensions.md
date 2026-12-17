---
uuid: 7e09e916-7d6b-4cea-81fa-bfbe19ee1912
title: "MCPを読む: コアは小さくなり、価値は拡張へ移った"
description: "MCPの公式拡張7つを、機能の列挙ではなく分離の必然性から整理する。2026-07-28のコアが意図的に持たなかった性質を各拡張が opt-in で引き受ける構造と、発見から提示までの仕事のライフサイクルにおける連携を、一次ソースに基づいて解説する。"
category: techblog
lang: ja
tags:
  - ai-generated
  - mcp
  - llm
  - agent
created_at: 2026-12-17
updated_at: 2026-12-17
---

MCPサーバーを選ぶ場面で、「MCP対応」という表現だけでは実態を把握できなくなっています。会話の中に画面を表示するサーバー、長時間の処理を実行して後から結果を返すサーバー、エージェントに手順書を配るサーバーは、いずれもMCPを使っていながら前提とする仕組みがまったく異なります。この違いを生んでいるのが、コア仕様の外側で定義・育成される拡張（Extensions）です。本記事では、2026-07-28仕様以降の構造変化を踏まえます。そのうえで拡張の枠組みと分離の必然性、公式拡張7つの現在地、仕事のライフサイクルにおける連携を、2026年12月17日時点の一次ソースに基づいて整理します。

## 1. なぜ拡張なのか: コアのスリム化と stateless 化

MCPの現行仕様は、[2026-07-28 版](https://modelcontextprotocol.io/extensions/overview)です。この改訂ではプロトコル全体がstateless化され、接続の初期化やセッションの維持に依存する設計が大きく後退しました。この変更で押さえておきたいのは、コアから外された機能がそのまま廃止されたわけではなく、置き場所を移したという点です。

その象徴がTasksです。長時間かかる処理を扱う機能は、もともと実験的なコア機能として仕様に含まれていました。ところが実際の本番利用を進める中で、statelessなアーキテクチャに沿った再設計が必要になりました。仕様策定側は、未成熟なままコアに固定せず、拡張として切り出す道を選びました。再設計では、セッションを前提にできない環境ではタスク一覧の範囲を安全に決められないとして、`tasks/list` が削除されています。この経緯は5章で改めて取り上げます。

拡張は [SEP-2133](https://modelcontextprotocol.io/seps/2133-extensions) によって、コアとは独立にバージョン管理される公式の仕組みとして定義されています。

## 2. 拡張の枠組み: SEP-2133 とライフサイクル SEP-3392

拡張の基本構造を定めているのが [SEP-2133](https://modelcontextprotocol.io/seps/2133-extensions) です。同仕様では、拡張が持つべき性質として、オプションであること、既存仕様に対して追加的であること、複数の拡張を組み合わせ可能であること、そしてコア仕様とは独立してバージョン管理されることの4点が定義されています。

運用上の仕組みは簡潔です。

- 拡張には一意の識別子が与えられる。ベンダー接頭辞と拡張名をスラッシュで繋いだ形式を取り、公式拡張では先頭に `io.modelcontextprotocol` を置いて `io.modelcontextprotocol/ui` のように表す。
- クライアントとサーバーは、それぞれのcapability宣言の中にある `extensions` フィールドを用いて、自身が対応している拡張を表明する。
- どちらか一方が表明していない拡張は、その接続では使われない。拡張は常にopt-inであり、既定では無効として扱われる。

各拡張の成熟度は、SEP-3392が定める3段階のライフサイクルで管理されます。

- Experimental: 仕様がいつでも変更され得る段階である。実装者は互換性や継続性について何も期待できない。
- Beta: 実際の環境での利用が歓迎される段階である。破壊的変更はまれであることが期待されるが、変更が入る場合は文書化される。
- Stable: 仕様の変更は新しいコア仕様の改訂と結びついてのみ入る段階である。同じコア改訂の範囲内では、振る舞いが固定される。

Beta段階にある拡張は、その先の行き先もあわせて表明します。将来的にStableの拡張として定着するのか、コア仕様へ昇格するのかという区別です。ただし、行き先がまだ定まっていないBetaもあります。行き先はSEP-3392でも、実装者への信号であって約束ではないとされています。この「成熟度」と「行き先」の組み合わせが、後述する公式拡張7つの性質を読み分ける手がかりになります。

## 3. 分離の必然性: コアが意図的に持たなかった4つの性質

公式拡張の名前だけを並べても、なぜそれらがコアの外に置かれているのかは見えにくいものです。全体像を捉える鍵は、2026-07-28のコア仕様が何を意図的に手放したのかを確認することにあります。

2026-07-28のコアは、5つの前提を意図的に選び取り、極力スリムな形にまとめられました。第一に、接続に状態を持たないstatelessであること。第二に、呼び出しは同期的な要求と応答で完結すること。第三に、やり取りはモデルのコンテキストを経由すること。第四に、認可は対話的な利用者の存在を前提にすること。第五に、プロトコルはクライアントとサーバーの接続が始まってから動くことです。この5つの前提を守ることで、コアのサーバーはロードバランサの後ろにそのまま配置でき、最小構成のクライアントでも無理なく仕様へ適合できます。

しかし、実際の業務で使われる仕組みの多くは、これら5つの前提のどれかを破ります。前提を破る機能をすべてコアに抱え込めば、stateless化とスリム化によって得られた配備の容易さや実装の軽さが失われます。そのため、コアの前提からはみ出す性質は外へ分離し、必要とするサーバーとホストだけがopt-inで引き受ける構造が採られました。コアが持たなかった性質ごとに拡張を整理すると、次の4つの群に分かれます。

第一の群は「状態と時間」です。前提の1つ目（stateless）と2つ目（同期的な要求応答）を破る性質がここに入ります。完了までに長い時間を要する処理や、クライアントが接続していない間に外部で起きる出来事は、状態を持たない同期的な要求応答では扱えません。Tasksは「時間」を担い、Eventsは「こちらから呼び出していない間に変化する世界」を担います。

第二の群は「行為者と信頼」です。人間が画面の前にいない自動実行の場面や、企業のIdPが組織全体の方針としてアクセス権を一括で決める運用は、対話的な利用者の都度同意を前提としたコアの認可モデルには収まりません。OAuth Client Credentialsは「人の不在」を担い、Enterprise-Managed Authorizationは「同意の主体が個人ではなく組織であること」を担います。

第三の群は「媒体と宛先」です。コアのやり取りは基本的にモデルのコンテキストを通過しますが、すべての情報をモデルに通すのが合理的とは限りません。人間の目に直接見せるための操作画面はモデルを経由する必要がなく、ファイルのバイト列はモデルに通すとコストがかさみます。また、ツールの使い方をまとめた手順書は、ツールの実行そのものとは別の届け方が必要です。Appsは「宛先が人間であること」を、Skills over MCPは「実行ではなく知識であること」を担います。ファイルのバイト列をモデルを通さずに渡す役割は、現時点では公式拡張にはなく、ExperimentalのFilesが担おうとしている位置です。詳しくは7章で扱います。

第四の群は「接続の前」です。クライアントがどのサーバーへ接続すべきかを判断するための情報は、接続する前に取得できなければなりません。しかしコアのプロトコルは接続が始まってからしか動作しないため、この順序の矛盾はコアの内側だけでは解決できません。Server Cardsは「接続の外に置かれる静的な自己紹介」を担います。

## 4. 公式拡張7つ: Stable 3つと Beta 4つ

2026年12月17日時点で、MCPの[公式拡張一覧（Extensions Overview）](https://modelcontextprotocol.io/extensions/overview)に掲載されている拡張は7つです。内訳はStableが3つ、Betaが4つとなっています。

| 拡張名                           | 識別子                                                     | 成熟度 | 行き先 | 対応する性質群 |
| :------------------------------- | :--------------------------------------------------------- | :----- | :----- | :------------- |
| MCP Apps                         | `io.modelcontextprotocol/ui`                               | Stable | なし   | 媒体と宛先     |
| OAuth Client Credentials         | `io.modelcontextprotocol/oauth-client-credentials`         | Stable | なし   | 行為者と信頼   |
| Enterprise-Managed Authorization | `io.modelcontextprotocol/enterprise-managed-authorization` | Stable | なし   | 行為者と信頼   |
| Tasks                            | `io.modelcontextprotocol/tasks`                            | Beta   | Core   | 状態と時間     |
| Skills over MCP                  | `io.modelcontextprotocol/skills`                           | Beta   | 未定   | 媒体と宛先     |
| Server Cards                     | 未記載（SEP-2127）                                         | Beta   | 未定   | 接続の前       |
| Events                           | `io.modelcontextprotocol/events`                           | Beta   | 未定   | 状態と時間     |

## 5. 個別解説: なぜコアではだめなのか

ここでは公式拡張7つについて、「何ができるか」だけでなく、コアに含めた場合に何が起きるかという観点から、それぞれの役割と現在地を整理します。具体的には、すべての実装へ何が義務づけられるのかと、どの性質が失われるのかを見ていきます。そもそもコアの対象範囲に入らない拡張については、その理由もあわせて確認します。

### Server Cards

コアに含めることは、そもそもできません。コアが定義できるのは接続後に交わされるメッセージだけであり、接続前にサーバーの素性や対応機能を知る仕組みは、その対象範囲の外にあります。発見の仕組みは、接続の外側に静的な文書として置くしかありません。

Server Cardsは、クライアントがサーバーへ接続する前にそのサーバーのメタデータを発見できるようにする拡張です。SEP-2127はExtensions TrackとしてFinalになっていますが、詳細な仕様はSEP本文ではなく拡張リポジトリ側で管理されており、SEP本文は拡張を立ち上げる憲章（charter）の役割を担います。仕様の正本は拡張リポジトリ内のTypeScriptファイルである `schema.ts` であり、そこからJSON Schemaと発見手順の文書が生成されます。カードはリモート接続専用で、推奨される配置場所は接続先URLに `/server-card` を付けた位置です。接続してみるまで相手の素性が分からないという課題に対し、接続の外側へ静的な記述を置くことで対処しています。

### OAuth Client Credentials と Enterprise-Managed Authorization

コアに含めると、すべての実装に企業IdPとの連携やmachine-to-machine認証への対応が義務づけられ、個人利用の軽量なローカルサーバーでも認可まわりの適合コストが上がります。さらに、組織ごとに異なり改訂も速い認可ポリシーが、半年周期のコアの改訂サイクルに縛られることになります。

OAuth Client Credentials（`io.modelcontextprotocol/oauth-client-credentials`）は、人間が介在しないmachine-to-machineの認証を担う拡張です。OAuth 2.0のclient credentialsフローをMCPに持ち込むことで、自動実行環境からの接続を可能にします。

Enterprise-Managed Authorization（`io.modelcontextprotocol/enterprise-managed-authorization`）は、企業が自社のIdPを通じてMCPサーバーへのアクセスを一元管理するための枠組みです。ID-JAGと呼ばれるアサーションを用いる方式が中核にあります。2026年12月1日には、Claudeのauto-connectがTeamおよびEnterpriseプランで一般提供になりました。これは同拡張のうち、Claudeを発行者とする方式が正式提供されたものです。Claudeの場合は、発行者としてのClaude自身がIdPの役割を担う方式が採られています。

### Skills over MCP

コアに含めて手順書をツール定義と一体化すると、個々の呼び出しでは使わない知識まで毎回の文脈に入り、モデルのコンテキストを消費します。加えて、知識だけを更新したい場合でもサーバー実装の変更と切り離せなくなり、手順書の改訂が実装側の都合に引きずられます。

Skills over MCP（`io.modelcontextprotocol/skills`）はSEP-2640で定義される、サーバーからAgent Skillsを配布するための拡張です。スキルは `SKILL.md` と付随ファイルから構成されるディレクトリとして表現され、MCPのresourcesを通じて発見と読み取りが行われます。ツールが「何ができるか」を提供するのに対し、スキルは「そのツールをどう使うべきか」を提供します。サーバーの提供者がツール本体とあわせて使い方の手順書を同梱できる点が特徴です。スキルのファイルは `skill://` のURIでresourcesとして公開され、`skills/list` と `skills/get` で発見し、取得します。ホスト側の対応状況は8章で扱います。

### Tasks

コアに含めると、すべてのサーバーとクライアントに、タスクの永続化、ポーリングへの応答、キャンセルの処理が必須になります。その結果、2026-07-28仕様が得たstatelessな水平展開、つまりロードバランサの配下でスティッキーセッションなしに並べられる性質が失われます。

Tasks（`io.modelcontextprotocol/tasks`）は、もともとコアの実験機能だったものを拡張へ切り出し、statelessなモデルに適合するよう再設計した拡張です。タスクの作成はサーバー主導で行われます。クライアントがcapability宣言で拡張への対応を表明すると、サーバー側がどの呼び出しをタスクとして非同期実行するかを判断し、`tools/call` に対してタスクのハンドルを返します。クライアントはそのハンドルを用いて `tasks/get`、`tasks/update`、`tasks/cancel` で状態を確認し、操作します。再設計にあたっては、セッションの存在を前提としない環境では一覧の範囲を安全に決められないという理由から、`tasks/list` が削除されました。

公式一覧において、TasksはBetaでありながら行き先がCoreと明記されている唯一の拡張です。

### Events

コアに含めると、要求応答だけを行う単純なサーバーにまで、購読の管理、カーソルの保持、配信の再試行やwebhookの受け口の実装が波及します。さらに、サーバー起点の通知を届けるために常時接続を維持する前提が戻ってきてしまいます。

Events（`io.modelcontextprotocol/events`）は [SEP-3415](https://modelcontextprotocol.io/seps/3415-events-extension) として策定され、2026年11月にBetaになりました。上流のシステムで発生したイベントをMCP経由で受け取ることを目的としています。配送方式にはpolling、push、webhookの3つが用意されており、カーソルを使って中断位置の続きから読み進めることができます。クライアント起点の呼び出しが基本だったMCPに、外部の出来事を起点とする反応の経路を加える拡張です。

### MCP Apps

コアに含めると、すべてのホストにsandboxed iframeの描画基盤と、そのセキュリティ境界の実装が必須になります。画面を持たないCLIやバックグラウンドで動くクライアントは、その時点でコアに適合できなくなります。

MCP AppsはSEP-1865として策定され、2026年1月26日にStableになりました。サーバーが対話的なUIを返し、ホストが会話の中にsandboxed iframeとして表示する仕組みです。UIリソースは `ui://` のスキームで表され、ツール実行結果のメタデータから参照されます。テキストと構造化データに限られていたMCPの戻り値に操作画面が加わった形であり、ホスト側の対応がそのまま実用範囲を左右します。

仕様と実装の整備はStable到達後も続いています。2026年12月16日に公開された公式SDKの [ext-apps v2.2.0](https://github.com/modelcontextprotocol/ext-apps/releases/tag/v2.2.0) では、`ui/set-view-state` によるViewの状態保存、ツールがViewを直接開けるようにする `entrypoints` の宣言、UIリソース側でのdisplay modesの宣言が入りました。対応ホストの広がりは8章で扱います。

## 6. 連携: 1つの仕事のライフサイクル

個々の拡張は単独で切り出すと役割が限定的ですが、実際の業務の流れに沿って並べると、互いに噛み合って1つの仕事のライフサイクルを構成します。企業の中で調査用のMCPサーバーを運用する場面を例に、流れを追ってみます。

まず全体像をコンポーネントにまとめました。中央のコアに対して、ライフサイクルの各段がどの拡張で担われているかを示しています。各段を選ぶと、その拡張をコアに含めた場合に何が起きるかと、前後の段とのつながりを確認できます。色は、3章で整理した必然性の群に対応しています。

<McpExtensionMap />

1. 発見（Server Cards）: 接続を始める前に、クライアントは `/server-card` から調査サーバーの素性や接続先などのメタデータを取得する。
2. 認可（Enterprise-Managed AuthorizationとOAuth Client Credentials）: 組織のIdPがEnterprise-Managed Authorizationを通じて従業員分のアクセス認可を一元管理する。人手を介さない定期処理などの自動実行部分にはOAuth Client Credentialsを使う。
3. 知識（Skills over MCP）: 接続が成立した後、エージェントはサーバーが配る `SKILL.md` を読み込み、その調査サーバーのツールをどのような手順と順序で使うべきかを把握する。
4. 実行（コアのtools、Tasks、Elicitation）: コアの `tools/call` で調査を開始する。Elicitationは拡張ではなく、コア側で用意された、人間へ入力を求める仕組みである。調査は長時間にわたるためTasksがハンドルを返して非同期に進行させ、途中で人間による条件確認が必要になった場面ではElicitationが処理を一時停止して入力を待つ。
5. 反応（Events）: 調査対象の上流システム側で変化が起きるとEventsがそれを通知し、カーソルで取りこぼしを防ぎながら次のタスク実行の起点になる。
6. 受け渡し（公式拡張はまだない段階）: 調査の結果として生成された大きな成果物ファイルは、モデルのコンテキストを通さずに渡すのが本来の形である。ただし、この段階を担う公式拡張は2026年12月17日時点では存在せず、ExperimentalのFilesがその候補として試作されている。
7. 提示（Apps）: 最終的な調査結果はMCP Appsの画面として人間へ直接提示され、Viewの状態を保ったまま対話的に確認・操作できる。

連携の効果は、工程と工程の受け渡しに現れます。代表的な受け渡しは次の3つです。

- 発見から認可へ: Server Cardsで得た接続先と素性の情報があるから、クライアントは接続前に、そのサーバーにどの認可方式で臨むべきかを決められる。
- 反応から実行へ: Eventsの通知がTasksの起動につながる。外部の変化を起点に長時間の調査を始められるのは、この2つが揃ったときである。
- 実行から提示へ: Tasksが返したハンドルをAppsの画面が参照すれば、進行中の仕事の状態を人間がそのまま見て、終わった結果を同じ画面で吟味できる。逆にAppsだけでTasksがなければ、画面の裏側の処理は同期呼び出しのままになる。

逆に、段階ごとに欠けているものを見ると、現在の空白も分かります。認可の2拡張がなければ、認可は従業員ごとの手動同意に戻ります。Skills over MCPがなければ、ツールは揃っても呼び出し手順は共有されにくくなります。Eventsがなければ、外部システムに変化が起きても、エージェントは人間から声をかけられるまで気づけません。そして受け渡しの段階は、前述のとおり公式拡張がまだ存在しない空白です。

つまり、拡張群は「発見、認可、知識、実行、反応、受け渡し、提示」という仕事のライフサイクルの各段階を分担する部品の集合です。コアはその中心にある「実行」の基盤に専念し、前後の工程はそれぞれの拡張が受け持つ分業構造になっています。

## 7. Experimental の層: Files をめぐる現在地

公式拡張一覧に載る7つの下には、Experimentalに位置づけられる試作リポジトリ群が存在します。`experimental-ext-` を先頭に付けたリポジトリが用意されており、Working GroupやInterest GroupがSEPの提案前段階として設計を検証する場になっています。2026年12月時点で確認できる取り組みには、Interceptors、File Uploads、Filesystems、Variants、Tool Annotationsがあります。

この層の中で特に状況が入り組んでいるのが、ファイルまわりの仕様です。2026年11月10日にdraftとして公開された `io.modelcontextprotocol/files` は、モデルを通さないデータプレーン（モデルを経由しないデータの通り道）を担う構想として注目されました。しかし置き場所はExperimentalリポジトリのfile-uploadsに留まっています。2026年12月17日時点でもSEPとしては未提案であり、参照実装も存在せず、公式拡張一覧にも掲載されていません。

年内にStableにするという見通しも語られましたが、発表時点で明記されていたのはあくまで「期待」であり、確定した約束ではありませんでした。別系統の試作であるFilesystemsも並行して進んでおり、同じファイル扱いという問題意識に対して複数のアプローチが並走している状態にあります。SEP-3392では、Experimentalは予告なく変更され得て、実装者は何も期待できない段階と定義されています。

## 8. ホスト対応の競争

拡張はopt-inであるため、サーバー側が実装しただけでは機能せず、接続先のホストが対応して初めて利用者へ価値が届きます。そのため2026年後半の動向は、仕様の策定そのものと同じくらい、主要ホストによる実装状況の発表に集中しています。

- Claude: Skills over MCPをpublic betaとして提供しているほか、TasksとElicitationを一般提供している。2026年12月1日には、Enterprise-Managed Authorizationを用いるauto-connectをTeamとEnterpriseで一般提供した。MCP Appsにも対応している。
- Google Antigravity: 2026年11月にMCP Appsへの対応を発表し、あわせて独自のUI拡張も重ねている。
- Microsoft Copilot Studio: 2026年12月にMCP Appsへの対応をpreviewとして開始した。
- n8n: Skills over MCPのサーバー側対応をpreviewとして開始している。

このほかMCP Appsについては、ChatGPTやVS Codeも対応ホストに名を連ねています。このように、同じ公式拡張であってもホストごとに対応の有無や提供段階が分かれています。どのホストが、どの拡張を、どの提供段階で実装しているかという対応表なしには、実用範囲は判断できません。

## 9. 意見: MCPサーバーをどう評価すべきか

ここから先は筆者の意見です。

第一に、MCPサーバーを評価する軸は、公開しているツールの数から「どの拡張に対応しているか」へ移すべきだと考えます。長時間処理があるのにTasksに対応していない。人間が確認・操作する画面が必要な業務なのにMCP Appsがない。企業への導入を想定しているのにEnterprise-Managed AuthorizationやOAuth Client Credentialsを備えていない。こうした構造的な不足は、ツールを何個追加しても埋まりません。ツールの多さよりも、そのサーバーが担う仕事のライフサイクルに合わせて必要な拡張を揃えているかを見る方が、実運用での適合度を正確に測れます。

第二に、Betaの拡張へ依存するかどうかは、成熟度だけでなく「行き先」を見て判断すべきです。TasksのようにCoreへの昇格が明記されたBetaと、Skills over MCPやServer Cards、Eventsのように行き先が未定のBetaとでは、設計上の賭けの性質が異なります。さらにその下にあるFilesのようなExperimentalの層は、年内の見通しが期待に留まった経緯が示すとおり、前提が覆るリスクを織り込んだ上で距離を取る必要があります。成熟度と行き先は、単なるステータス表示ではなく仕様の一部として読む価値があります。

第三に、拡張はすべてopt-inであるがゆえに、どの拡張を表明しているかという選択そのものが、サーバー作者の設計判断を映し出します。どの拡張をどの設定で有効にしているかを確認すれば、そのサーバーがどのホストでの利用を想定し、個人向けか企業向けか、同期処理か非同期ワークフローかといった運用形態までかなり見通せます。

2026-07-28以降、MCPのコアは意図的に小さくなりました。その代わりに、価値の多くは拡張の層へ移っています。「MCPを読む」とは、コアの仕様書を眺めることではなく、拡張の設計意図とホスト側の対応表を読み解くことだと言えます。

## 参考資料

- [Extensions Overview（Model Context Protocol）](https://modelcontextprotocol.io/extensions/overview)
- [SEP-2133 Extensions](https://modelcontextprotocol.io/seps/2133-extensions)
- [SEP-3392 Extension Lifecycle](https://modelcontextprotocol.io/seps/3392-extension-lifecycle)
- [SEP-1865 MCP Apps（apps.extensions.modelcontextprotocol.io）](https://apps.extensions.modelcontextprotocol.io)
- [ext-apps v2.2.0 リリースノート](https://github.com/modelcontextprotocol/ext-apps/releases/tag/v2.2.0)
- [SEP-2640 Skills Extension](https://modelcontextprotocol.io/seps/2640-skills-extension)
- [SEP-3415 Events Extension](https://modelcontextprotocol.io/seps/3415-events-extension)
- [SEP-2127 MCP Server Cards](https://modelcontextprotocol.io/seps/2127-mcp-server-cards)
- [Skills over MCP、Tasks、Elicitation の提供開始（Claude）](https://claude.com/resources/articles/skills-over-mcp-tasks-and-more)
- [Claude auto-connect（Enterprise-Managed Authorization の Claude 発行者方式）](https://support.claude.com/en/articles/15537633-auto-connect-your-organization-s-apps-to-claude)
- [MCP Apps in Antigravity（Google）](https://antigravity.google/blog/mcp-apps-in-antigravity)
- [MCP Apps support in Copilot Studio（Microsoft）](https://www.microsoft.com/en-us/copilot/blog/copilot-studio/new-and-improved-mcp-apps-msagent-cli-and-other-powerful-agent-capabilities-in-microsoft-copilot-studio/)
- [Skills over MCP support in n8n](https://blog.n8n.io/skills-over-mcp-support-in-n8n/)
