import { defineConfig } from "@pandacss/dev";

export default defineConfig({
  // Whether to use css reset
  preflight: true,
  jsxFramework: "react",

  // Where to look for your css declarations
  include: ["./src/**/*.{js,jsx,ts,tsx,astro}"],

  // Files to exclude
  exclude: [],

  conditions: {
    extend: {
      dark: "[data-color-mode=dark] &",
      light: "[data-color-mode=light] &",
    },
  },

  utilities: {
    extend: {},
  },

  // Useful for theme customization
  theme: {
    extend: {
      keyframes: {
        fadeInUp: {
          from: { opacity: "0", transform: "translateY(12px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        fadeIn: {
          from: { opacity: "0" },
          to: { opacity: "1" },
        },
        // KV cache article: a new query replaces the old one...
        kvCacheQEnter: {
          "0%": { opacity: "0", transform: "translateY(-10px) scale(0.85)" },
          "60%": {
            opacity: "1",
            transform: "translateY(0) scale(1.08)",
            boxShadow:
              "0 0 0 4px color-mix(in srgb, var(--colors-kv-cache-q) 35%, transparent)",
          },
          "100%": { transform: "none", boxShadow: "none" },
        },
        kvCacheQLeave: {
          from: { opacity: "1", transform: "none" },
          to: { opacity: "0.15", transform: "translateY(6px) scale(0.92)" },
        },
        // ...while keys/values slide into the cache and stay there.
        kvCacheKvEnter: {
          "0%": { opacity: "0", transform: "translateX(-36px)" },
          "65%": {
            opacity: "1",
            transform: "translateX(0)",
            boxShadow:
              "0 0 0 4px color-mix(in srgb, var(--colors-kv-cache-k) 30%, transparent)",
          },
          "100%": { boxShadow: "none" },
        },
        scaleIn: {
          from: { opacity: "0", transform: "scale(0.9)" },
          to: { opacity: "1", transform: "scale(1)" },
        },
      },
      textStyles: {},
      semanticTokens: {
        colors: {
          bg: {
            page: { value: { base: "#f8fafc", _dark: "#0f172a" } },
            surface: { value: { base: "#ffffff", _dark: "#1e293b" } },
            elevated: { value: { base: "#f1f5f9", _dark: "#273548" } },
            input: { value: { base: "#ffffff", _dark: "#1a2332" } },
          },
          border: {
            default: { value: { base: "#e2e8f0", _dark: "#334155" } },
            subtle: { value: { base: "#f1f5f9", _dark: "#1e293b" } },
          },
          text: {
            primary: { value: { base: "#0f172a", _dark: "#e2e8f0" } },
            secondary: { value: { base: "#475569", _dark: "#94a3b8" } },
            tertiary: { value: { base: "#94a3b8", _dark: "#64748b" } },
          },
          accent: {
            primary: { value: { base: "#0ea5e9", _dark: "#38bdf8" } },
            hover: { value: { base: "#0284c7", _dark: "#7dd3fc" } },
            muted: { value: { base: "#e0f2fe", _dark: "#0c4a6e" } },
          },
          tag: {
            bg: { value: { base: "#dbeafe", _dark: "#1e3a5f" } },
            text: { value: { base: "#1e40af", _dark: "#7dd3fc" } },
            hoverText: { value: { base: "#ffffff", _dark: "#0f172a" } },
          },
          code: {
            inlineBg: { value: { base: "#f1f5f9", _dark: "#1e293b" } },
            inlineText: { value: { base: "#be185d", _dark: "#f472b6" } },
            blockBg: { value: { base: "#f8fafc", _dark: "#0d1117" } },
          },
          table: {
            headerBg: { value: { base: "#cbd5e1", _dark: "#273548" } },
          },
          warning: {
            bg: { value: { base: "#fef3c7", _dark: "#422006" } },
            text: { value: { base: "#92400e", _dark: "#fbbf24" } },
          },
          draft: {
            bg: { value: { base: "#f3f4f6", _dark: "#1c1917" } },
            text: { value: { base: "#4b5563", _dark: "#a8a29e" } },
          },
          // KV cache article roles (q / k / v / recompute). Validated as a categorical set (CVD and
          // contrast) against both chart surfaces; always paired with a text
          // label (q / k / v / 再計算), never color alone.
          kvCache: {
            q: { value: { base: "#7c3aed", _dark: "#8b5cf6" } },
            k: { value: { base: "#0284c7", _dark: "#0ea5e9" } },
            v: { value: { base: "#059669", _dark: "#10b981" } },
            recompute: { value: { base: "#ea580c", _dark: "#ea580c" } },
          },
          // MCP extension map necessity groups (before / trust / medium /
          // state). Same categorical set as kvCache; always paired with a
          // text label (接続の前 / 行為者と信頼 / …), never color alone.
          mcpMap: {
            before: { value: { base: "#7c3aed", _dark: "#8b5cf6" } },
            trust: { value: { base: "#0284c7", _dark: "#0ea5e9" } },
            medium: { value: { base: "#059669", _dark: "#10b981" } },
            state: { value: { base: "#ea580c", _dark: "#ea580c" } },
          },
          // A2A delegation flow task-state kinds (active / interrupted /
          // terminal). Chip background + text pairs; always shown together
          // with the kind label (進行中 / 中断 / 終端), never color alone.
          a2aFlow: {
            activeBg: { value: { base: "#e0f2fe", _dark: "#0c4a6e" } },
            activeText: { value: { base: "#075985", _dark: "#bae6fd" } },
            interruptedBg: { value: { base: "#fef3c7", _dark: "#422006" } },
            interruptedText: { value: { base: "#92400e", _dark: "#fbbf24" } },
            terminalBg: { value: { base: "#d1fae5", _dark: "#064e3b" } },
            terminalText: { value: { base: "#065f46", _dark: "#6ee7b7" } },
          },
          aiGenerated: {
            bg: { value: { base: "#ede9fe", _dark: "#1e1b4b" } },
            text: { value: { base: "#5b21b6", _dark: "#a78bfa" } },
          },
        },
      },
    },
  },

  // The output directory for your css system
  outdir: "./src/styled-system",
});
