import { useState } from "react";

import { css, cx } from "@/styled-system/css";

import type { Lang } from "../lang";
import {
  MODEL_PRESETS,
  formatBytes,
  kvBytesPerToken,
  kvCacheBytes,
} from "./model";

/**
 * KvMemoryCalculator — 公開モデルの設定から KV キャッシュの大きさを求める。
 *
 * 2·L·H_kv·d_h·T·B·b をそのまま計算し、同じモデルを MHA（H_kv = H_q）で
 * 作った場合と並べて GQA の効果を見せる。比較の目安として 80 GB の HBM
 * （H100 80GB）に対する割合を示す。
 */

const SEQ_LENS = [512, 2048, 4096, 8192, 32768, 131072] as const;
const BATCHES = [1, 4, 8, 16, 32, 64] as const;
const DTYPES = [
  { id: "fp32", label: "fp32 (4 B)", bytes: 4 },
  { id: "bf16", label: "fp16 / bf16 (2 B)", bytes: 2 },
  { id: "fp8", label: "fp8 / int8 (1 B)", bytes: 1 },
] as const;

/** 比較の目安にする GPU メモリ（H100 80GB の HBM, 10 進の 80 GB）。 */
export const GPU_MEMORY_BYTES = 80e9;

const STRINGS = {
  ja: {
    model: "モデル",
    seqLen: "系列長 T",
    batch: "バッチ B",
    dtype: "精度 b",
    perToken: "1 トークンあたり",
    total: "KV キャッシュ全体",
    note: "80 GB（H100 80GB の HBM）に対する大きさ。重みや活性化のメモリは含まない。",
    times: (ratio: string) => `80 GB の ${ratio} 倍`,
    mhaLabel: (queryHeads: number) =>
      `同じ形を MHA で作った場合（H_kv = ${queryHeads}）`,
  },
  en: {
    model: "Model",
    seqLen: "Sequence length T",
    batch: "Batch B",
    dtype: "Precision b",
    perToken: "Per token",
    total: "Total KV cache",
    note: "Size relative to 80 GB (the HBM of an H100 80GB). Weights and activation memory are not included.",
    times: (ratio: string) => `${ratio}× 80 GB`,
    mhaLabel: (queryHeads: number) =>
      `The same shape built with MHA (H_kv = ${queryHeads})`,
  },
  es: {
    model: "Modelo",
    seqLen: "Longitud de secuencia T",
    batch: "Lote B",
    dtype: "Precisión b",
    perToken: "Por token",
    total: "Caché KV total",
    note: "Tamaño respecto a 80 GB (la HBM de una H100 80GB). No incluye la memoria de los pesos ni de las activaciones.",
    times: (ratio: string) => `${ratio} veces 80 GB`,
    mhaLabel: (queryHeads: number) =>
      `La misma forma construida con MHA (H_kv = ${queryHeads})`,
  },
} as const;

const field = css({
  display: "grid",
  gap: 1,
  fontSize: "xs",
  color: "text.secondary",
});

const select = css({
  borderWidth: 1,
  borderColor: "border.default",
  rounded: "md",
  bg: "bg.input",
  color: "text.primary",
  px: 2,
  py: 1.5,
  fontSize: "sm",
});

function formatTokens(n: number): string {
  return n >= 1024 ? `${n / 1024}K` : String(n);
}

function MemoryBar({
  label,
  bytes,
  tone,
  lang = "ja",
}: {
  label: string;
  bytes: number;
  tone: "current" | "mha";
  lang?: Lang;
}) {
  const ratio = bytes / GPU_MEMORY_BYTES;
  const overflow = ratio > 1;
  return (
    <div className={css({ display: "grid", gap: 1 })}>
      <div
        className={css({
          display: "flex",
          justifyContent: "space-between",
          fontSize: "xs",
          color: "text.secondary",
          gap: 2,
        })}
      >
        <span>{label}</span>
        <span
          className={css({
            fontFamily: "mono",
            color: "text.primary",
            fontVariantNumeric: "tabular-nums",
          })}
        >
          {formatBytes(bytes)}
          <span className={css({ color: "text.tertiary" })}>
            {" "}
            (
            {overflow
              ? STRINGS[lang].times(ratio.toFixed(1))
              : `${(ratio * 100).toFixed(ratio < 0.1 ? 1 : 0)}%`}
            )
          </span>
        </span>
      </div>
      <div
        className={css({
          position: "relative",
          h: 2.5,
          bg: "bg.elevated",
          rounded: "full",
          overflow: "hidden",
        })}
      >
        <div
          className={cx(
            css({
              h: "full",
              rounded: "full",
              transition: "width",
              transitionDuration: "slow",
            }),
            tone === "current"
              ? css({ bg: "accent.primary" })
              : css({ bg: "kvCache.recompute" }),
            overflow &&
              css({
                backgroundImage:
                  "repeating-linear-gradient(135deg, transparent 0 4px, rgba(255,255,255,0.45) 4px 6px)",
              }),
          )}
          style={{ width: `${Math.min(ratio, 1) * 100}%` }}
        />
      </div>
    </div>
  );
}

export function KvMemoryCalculator({ lang = "ja" }: { lang?: Lang }) {
  const t = STRINGS[lang];
  const [presetId, setPresetId] = useState<string>(MODEL_PRESETS[1].id);
  const [seqLen, setSeqLen] = useState<number>(8192);
  const [batch, setBatch] = useState<number>(1);
  const [dtypeId, setDtypeId] = useState<string>("bf16");

  const preset =
    MODEL_PRESETS.find((p) => p.id === presetId) ?? MODEL_PRESETS[0];
  const dtype = DTYPES.find((d) => d.id === dtypeId) ?? DTYPES[1];

  const config = {
    layers: preset.layers,
    kvHeads: preset.kvHeads,
    headDim: preset.headDim,
    seqLen,
    batch,
    bytesPerElement: dtype.bytes,
  };
  const perToken = kvBytesPerToken(config);
  const total = kvCacheBytes(config);
  const mhaTotal = kvCacheBytes({ ...config, kvHeads: preset.queryHeads });
  const isMha = preset.kvHeads === preset.queryHeads;

  return (
    <div
      className={css({
        my: 6,
        p: { base: 3, md: 5 },
        rounded: "2xl",
        bg: "bg.surface",
        borderWidth: 1,
        borderColor: "border.default",
        display: "grid",
        gap: 4,
      })}
    >
      <div
        className={css({
          display: "grid",
          gap: 3,
          gridTemplateColumns: { base: "1fr 1fr", md: "repeat(4, 1fr)" },
        })}
      >
        <label className={field}>
          {t.model}
          <select
            className={select}
            value={presetId}
            onChange={(e) => setPresetId(e.target.value)}
          >
            {MODEL_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <label className={field}>
          {t.seqLen}
          <select
            className={select}
            value={seqLen}
            onChange={(e) => setSeqLen(Number(e.target.value))}
          >
            {SEQ_LENS.map((n) => (
              <option key={n} value={n}>
                {formatTokens(n)} tokens
              </option>
            ))}
          </select>
        </label>
        <label className={field}>
          {t.batch}
          <select
            className={select}
            value={batch}
            onChange={(e) => setBatch(Number(e.target.value))}
          >
            {BATCHES.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </label>
        <label className={field}>
          {t.dtype}
          <select
            className={select}
            value={dtypeId}
            onChange={(e) => setDtypeId(e.target.value)}
          >
            {DTYPES.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div
        className={css({
          fontFamily: "mono",
          fontSize: "xs",
          color: "text.secondary",
          overflowX: "auto",
          whiteSpace: "nowrap",
        })}
      >
        2 × L={preset.layers} × H_kv={preset.kvHeads} × d_h={preset.headDim} ×
        T={seqLen} × B={batch} × b={dtype.bytes}
      </div>

      <dl
        className={css({
          display: "grid",
          gridTemplateColumns: { base: "1fr", sm: "1fr 1fr" },
          gap: 3,
        })}
      >
        <div>
          <dt className={css({ fontSize: "xs", color: "text.secondary" })}>
            {t.perToken}
          </dt>
          <dd
            className={css({
              fontSize: "2xl",
              fontWeight: "black",
              color: "text.primary",
              fontVariantNumeric: "tabular-nums",
            })}
          >
            {formatBytes(perToken)}
          </dd>
        </div>
        <div>
          <dt className={css({ fontSize: "xs", color: "text.secondary" })}>
            {t.total}
          </dt>
          <dd
            aria-live="polite"
            className={css({
              fontSize: "2xl",
              fontWeight: "black",
              color: "text.primary",
              fontVariantNumeric: "tabular-nums",
            })}
          >
            {formatBytes(total)}
          </dd>
        </div>
      </dl>

      <div className={css({ display: "grid", gap: 3 })}>
        <div className={css({ fontSize: "xs", color: "text.tertiary" })}>
          {t.note}
        </div>
        <MemoryBar
          label={`${preset.label}（H_kv = ${preset.kvHeads}）`}
          bytes={total}
          tone="current"
          lang={lang}
        />
        {!isMha && (
          <MemoryBar
            label={t.mhaLabel(preset.queryHeads)}
            bytes={mhaTotal}
            tone="mha"
            lang={lang}
          />
        )}
      </div>
    </div>
  );
}
