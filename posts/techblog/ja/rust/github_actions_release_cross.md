---
uuid: 8359beab-daec-4977-a8cf-d2064cbed808
title: Github Actionsとcrossを使ってReleaseでクロスコンパイルしてバイナリをアップロードする
description: Github Actionsとcrossを使ってReleaseでクロスコンパイルしてバイナリをアップロードする
lang: ja
category: techblog
tags:
  - rust
  - github-actions
created_at: "2022-05-20T18:42:50+00:00"
updated_at: "2026-12-31T00:00:00+00:00"
---

## TL;DR

rustの用途として、コマンドラインツールを作成することが多い。コマンドラインツールを創るときにrustを使うメリットとしては、シングルバイナリで配布できるので利用しやすいということがある。

ソースコードはどうせgithubで管理するので、リリースするたびに最新のバイナリを配布できるようにしておくと便利。そして、複数プラットフォームで使えるようにクロスコンパイルを自動でできるようにしておくと更に便利なので、そのやり方について説明していく。

## cross build

dockerを使ってcross buildしてくれる[cross](https://github.com/cross-rs/cross)というパッケージを使う。

以前は[actions-rs/cargo](https://github.com/actions-rs/cargo)の`use-cross`を使う方法を紹介していたが、[actions-rsは2023年10月にorganizationごとアーカイブされている](https://github.com/actions-rs)。今は[dtolnay/rust-toolchain](https://github.com/dtolnay/rust-toolchain)でtoolchainを入れて、`cross`を直接実行するのがよい。使い方は`cargo`とほぼ同じで、`cargo build`を`cross build`に置き換えればいい。

```yaml
- uses: dtolnay/rust-toolchain@stable
- run: cargo install cross --git https://github.com/cross-rs/cross
- run: cross build --target armv7-unknown-linux-gnueabihf
```

## release and upload

releaseを作ったり、uploadしたりするアクションはあるが、バイナリをartifactにアップロードして...みたいな感じで結構長くなるので、[Upload files to a GitHub release](https://github.com/marketplace/actions/upload-files-to-a-github-release)を使う。公式サンプルは以下のような感じで、非常に簡単にrelease作成とバイナリアップロードができる。releaseへの書き込みが必要なので、`permissions`で`contents: write`を付けておく。

```yml title=simple_example.yml
name: Publish

on:
  push:
    tags:
      - "*"

permissions:
  contents: write

jobs:
  build:
    name: Publish binaries
    runs-on: ubuntu-latest

    steps:
      - uses: actions/checkout@v7
      - name: Build
        run: cargo build --release
      - name: Upload binaries to release
        uses: svenstaro/upload-release-action@v2
        with:
          repo_token: ${{ secrets.GITHUB_TOKEN }}
          file: target/release/mything
          asset_name: mything
          tag: ${{ github.ref }}
          overwrite: true
          body: "This is my release text"
```

## Release.yml

最終的にクロスビルドとrelease and uploadをあわせたymlはこちら。matrixを使って複数のプラットフォームでのビルドをしている。muslを指定しないと古いCentOSでは動かないという致命的な問題があるのでmuslとgnuを両方指定している。普通はWindowsとか入れとくといいと思う。

Windowsを入れる場合は、ubuntu上で普通にビルドできる。ただ出力ファイルに`.exe`が必要なのでそこだけ注意すればいい。macOS向けは`cross`のイメージが配布されていないので、macOSのrunnerで普通に`cargo build`する。

```yml title=Release.yml
name: Release

on:
  push:
    tags:
      - "*"

permissions:
  contents: write

jobs:
  build:
    name: Release binary
    strategy:
      matrix:
        include:
          - os: ubuntu-latest
            target: x86_64-unknown-linux-gnu
            artifact_name: example
            asset_name: example-x86_64-unknown-linux-gnu
          - os: ubuntu-latest
            target: x86_64-unknown-linux-musl
            artifact_name: example
            asset_name: example-x86_64-unknown-linux-musl
          - os: ubuntu-latest
            target: x86_64-pc-windows-gnu
            artifact_name: example.exe
            asset_name: example-x86_64-pc-windows-gnu.exe
          - os: macos-latest
            target: x86_64-apple-darwin
            artifact_name: example
            asset_name: example-x86_64-apple-darwin

    runs-on: ${{ matrix.os }}

    steps:
      - name: Checkout repository
        uses: actions/checkout@v7

      - name: Install stable toolchain
        uses: dtolnay/rust-toolchain@stable
        with:
          targets: ${{ matrix.target }}

      - name: Cross build with all features (Linux, Windows)
        if: runner.os == 'Linux'
        run: |
          cargo install cross --git https://github.com/cross-rs/cross
          cross build --release --target ${{ matrix.target }} --all-features --verbose

      - name: Build with all features (macOS)
        if: runner.os == 'macOS'
        run: cargo build --release --target ${{ matrix.target }} --all-features --verbose

      - name: Upload binaries to release
        uses: svenstaro/upload-release-action@v2
        with:
          repo_token: ${{ secrets.GITHUB_TOKEN }}
          file: target/${{ matrix.target }}/release/${{ matrix.artifact_name }}
          asset_name: ${{ matrix.asset_name }}
          tag: ${{ github.ref }}
          overwrite: true
```
