import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  DOMAINS,
  ELEMENTS,
  IdealSandboxDiagram,
  elementLabel,
  elementsForDomain,
} from "./IdealSandboxDiagram";

const ELEMENT_LABELS = [
  "モデル＋薄いハーネス（bash／メーター）",
  "作業領域（FS）",
  "作業用 transcript",
  "egress gateway／ブローカー",
  "ネットワーク許可リスト・プロキシ",
  "承認ゲート",
  "不変ログ（ホスト側）",
  "ライフサイクル管理（スナップショット／pause・resume）",
  "資源の上限（時間・トークン・予算）",
];

const DOMAIN_LABELS = [
  "ファイルシステム",
  "ネットワーク",
  "資格情報",
  "時間・資源・状態",
  "記録",
  "承認",
];

const GUIDE = /領域を選ぶと、その領域で「何を決めるか」/;

function elementNode(container: HTMLElement, id: string): Element {
  const node = container.querySelector(`[data-element-id='${id}']`);
  if (!node) throw new Error(`element ${id} not found`);
  return node;
}

function highlightedIds(container: HTMLElement): string[] {
  return Array.from(
    container.querySelectorAll("[data-highlighted='true']"),
  ).map((n) => n.getAttribute("data-element-id") ?? "");
}

describe("Post/IdealSandboxDiagram data", () => {
  it("defines nine elements and six domains with the expected mapping", () => {
    expect(ELEMENTS.map(elementLabel)).toEqual(ELEMENT_LABELS);
    expect(DOMAINS.map((d) => d.label)).toEqual(DOMAIN_LABELS);
    expect(elementsForDomain("filesystem")).toEqual(["workspace"]);
    expect(elementsForDomain("network")).toEqual(["proxy"]);
    expect(elementsForDomain("credentials")).toEqual(["gateway"]);
    expect(elementsForDomain("resources")).toEqual(["lifecycle", "limits"]);
    expect(elementsForDomain("record")).toEqual(["transcript", "log"]);
    expect(elementsForDomain("approval")).toEqual(["approval"]);
  });
});

describe("Post/IdealSandboxDiagram", () => {
  it("renders all nine element labels, six domain buttons and the guide", () => {
    const { container } = render(<IdealSandboxDiagram />);
    for (const el of ELEMENTS) {
      expect(elementNode(container, el.id).textContent).toBe(elementLabel(el));
    }
    for (const label of ELEMENT_LABELS.slice(1)) {
      expect(screen.getByRole("button", { name: label })).toBeTruthy();
    }
    for (const label of DOMAIN_LABELS) {
      const button = screen.getByRole("button", { name: label });
      expect(button.getAttribute("aria-pressed")).toBe("false");
    }
    expect(screen.getByText(GUIDE)).toBeTruthy();
    expect(highlightedIds(container)).toEqual([]);
    expect(container.querySelectorAll("[data-dimmed='true']")).toHaveLength(0);
  });

  it("shows the credentials description and highlights the gateway", () => {
    const { container } = render(<IdealSandboxDiagram />);
    fireEvent.click(screen.getByRole("button", { name: "資格情報" }));
    expect(
      screen
        .getByRole("button", { name: "資格情報" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      screen.getByText("モデルが資格情報を保持するかどうか。"),
    ).toBeTruthy();
    expect(
      screen.getByText(/egress gateway が通信時に認証情報を注入する/),
    ).toBeTruthy();
    expect(screen.queryByText(GUIDE)).toBeNull();
    expect(highlightedIds(container)).toEqual(["gateway"]);
    expect(
      elementNode(container, "workspace").getAttribute("data-dimmed"),
    ).toBe("true");
    expect(elementNode(container, "model").getAttribute("data-dimmed")).toBe(
      "false",
    );
  });

  it("follows the selection when switching to another domain", () => {
    const { container } = render(<IdealSandboxDiagram />);
    fireEvent.click(screen.getByRole("button", { name: "資格情報" }));
    fireEvent.click(screen.getByRole("button", { name: "記録" }));
    expect(screen.getByText("何が起きたかの記録をどこに残すか。")).toBeTruthy();
    expect(
      screen.queryByText("モデルが資格情報を保持するかどうか。"),
    ).toBeNull();
    expect(highlightedIds(container)).toEqual(["transcript", "log"]);
    expect(
      screen
        .getByRole("button", { name: "資格情報" })
        .getAttribute("aria-pressed"),
    ).toBe("false");
    expect(
      screen.getByRole("button", { name: "記録" }).getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("selects the domain when an SVG element is clicked", () => {
    const { container } = render(<IdealSandboxDiagram />);
    fireEvent.click(elementNode(container, "limits"));
    expect(
      screen.getByText("タイムアウト、資源の上限、巻き戻しの可否。"),
    ).toBeTruthy();
    expect(highlightedIds(container)).toEqual(["lifecycle", "limits"]);
    expect(
      screen
        .getByRole("button", { name: "時間・資源・状態" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    fireEvent.click(elementNode(container, "proxy"));
    expect(screen.getByText("到達できるネットワークの宛先。")).toBeTruthy();
    expect(highlightedIds(container)).toEqual(["proxy"]);
  });

  it("clears the selection when the same domain is clicked again", () => {
    const { container } = render(<IdealSandboxDiagram />);
    const chip = screen.getByRole("button", { name: "承認" });
    fireEvent.click(chip);
    expect(highlightedIds(container)).toEqual(["approval"]);
    fireEvent.click(chip);
    expect(chip.getAttribute("aria-pressed")).toBe("false");
    expect(highlightedIds(container)).toEqual([]);
    expect(screen.getByText(GUIDE)).toBeTruthy();

    fireEvent.click(elementNode(container, "approval"));
    fireEvent.click(elementNode(container, "approval"));
    expect(highlightedIds(container)).toEqual([]);
    expect(screen.getByText(GUIDE)).toBeTruthy();
  });
});
