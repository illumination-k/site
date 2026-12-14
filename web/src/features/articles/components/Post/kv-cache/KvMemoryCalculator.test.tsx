import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { KvMemoryCalculator } from "./KvMemoryCalculator";

describe("kv-cache KvMemoryCalculator", () => {
  it("shows the per-token size of the default preset (Llama 3.1 8B, bf16)", () => {
    render(<KvMemoryCalculator />);
    expect(screen.getByText("128 KiB")).toBeTruthy();
    // 8K tokens -> 1 GiB
    expect(screen.getAllByText("1 GiB").length).toBeGreaterThan(0);
  });

  it("recomputes when the model changes", () => {
    render(<KvMemoryCalculator />);
    fireEvent.change(screen.getByLabelText("モデル"), {
      target: { value: "llama2-7b" },
    });
    expect(screen.getByText("512 KiB")).toBeTruthy();
    // MHA presets have no separate MHA comparison bar
    expect(screen.queryByText(/MHA で作った場合/)).toBeNull();
  });
});

describe("kv-cache KvMemoryCalculator i18n", () => {
  const KANA = /[぀-んァ-ヶ]/;

  function expectNoJapanese(container: HTMLElement) {
    expect(container.textContent).not.toMatch(KANA);
    for (const el of container.querySelectorAll("[aria-label]")) {
      expect(el.getAttribute("aria-label")).not.toMatch(KANA);
    }
  }

  it("renders English without Japanese UI strings", () => {
    const { container } = render(<KvMemoryCalculator lang="en" />);
    expectNoJapanese(container);
    expect(screen.getByLabelText("Model")).toBeTruthy();
  });

  it("renders Spanish without Japanese UI strings", () => {
    const { container } = render(<KvMemoryCalculator lang="es" />);
    expectNoJapanese(container);
    expect(screen.getByLabelText("Modelo")).toBeTruthy();
  });
});
