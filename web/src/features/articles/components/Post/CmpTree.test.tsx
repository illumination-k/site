import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { CmpTree } from "./CmpTree";

const KANA = /[぀-んァ-ヶ]/;

function expectNoJapanese(container: HTMLElement) {
  expect(container.textContent).not.toMatch(KANA);
  for (const el of container.querySelectorAll("[aria-label]")) {
    expect(el.getAttribute("aria-label")).not.toMatch(KANA);
  }
}

describe("Post/CmpTree", () => {
  it("renders the mismatch scenario by default (Japanese)", () => {
    render(<CmpTree />);
    expect(screen.getByText("Mismatch シナリオ")).toBeTruthy();
    expect(screen.getByText("DGM 流（性能ベース）")).toBeTruthy();
    expect(screen.getByText("HGM 流（CMP ベース）")).toBeTruthy();
  });

  it("switches scenarios when a scenario button is clicked", () => {
    render(<CmpTree />);
    fireEvent.click(screen.getByText("整合シナリオ"));
    expect(
      screen.getByText(
        /個体スコアと CMP が一致し、両ポリシーは同じノードを選ぶ/,
      ),
    ).toBeTruthy();
  });

  it("renders English without Japanese UI strings", () => {
    const { container } = render(<CmpTree lang="en" />);
    expectNoJapanese(container);
    expect(screen.getByText("Mismatch scenario")).toBeTruthy();
  });

  it("renders Spanish without Japanese UI strings", () => {
    const { container } = render(<CmpTree lang="es" />);
    expectNoJapanese(container);
    expect(screen.getByText("Escenario de desajuste")).toBeTruthy();
  });
});
