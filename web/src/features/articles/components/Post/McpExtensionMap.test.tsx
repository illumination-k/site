import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  CORE_PREMISES,
  GROUP_IDS,
  McpExtensionMap,
  STAGES,
  stagesFor,
} from "./McpExtensionMap";
import type { StageId } from "./McpExtensionMap";
import { McpExtensionMapIsland } from "./McpExtensionMapIsland";

function stage(id: StageId) {
  const s = STAGES.find((x) => x.id === id);
  if (!s) throw new Error(`stage ${id} not found`);
  return s;
}

function stageButton(container: HTMLElement, id: StageId): HTMLElement {
  const el = container.querySelector<HTMLElement>(`[data-stage-id='${id}']`);
  if (!el) throw new Error(`stage button ${id} not found`);
  return el;
}

function detail(): HTMLElement {
  return screen.getByTestId("mcp-extension-detail");
}

describe("Post/McpExtensionMap data", () => {
  it("orders the seven lifecycle stages from discovery to presentation", () => {
    expect(STAGES.map((s) => s.id)).toEqual([
      "cards",
      "auth",
      "skills",
      "execution",
      "events",
      "files",
      "apps",
    ]);
  });

  it("assigns each stage to its necessity group", () => {
    expect(Object.fromEntries(STAGES.map((s) => [s.id, s.group]))).toEqual({
      cards: "before",
      auth: "trust",
      skills: "medium",
      execution: "state",
      events: "state",
      files: "medium",
      apps: "medium",
    });
    expect(GROUP_IDS).toEqual(["before", "trust", "medium", "state"]);
  });

  it("marks only Files as unofficial and dashed", () => {
    const unofficial = STAGES.flatMap((s) =>
      s.extensions.filter((e) => !e.official).map((e) => e.name),
    );
    expect(unofficial).toEqual(["Files"]);
    expect(STAGES.filter((s) => s.dashed).map((s) => s.id)).toEqual(["files"]);
    expect(stage("files").gapNote).toBe("公式拡張はまだない空白");
  });

  it("lists the identifiers and maturity stages of every extension", () => {
    expect(
      STAGES.flatMap((s) =>
        s.extensions.map((e) => [
          s.id,
          e.name,
          e.identifier,
          e.stage,
          e.destination ?? null,
        ]),
      ),
    ).toEqual([
      ["cards", "Server Cards", "未記載（SEP-2127）", "Beta", null],
      [
        "auth",
        "Enterprise-Managed Authorization",
        "io.modelcontextprotocol/enterprise-managed-authorization",
        "Stable",
        null,
      ],
      [
        "auth",
        "OAuth Client Credentials",
        "io.modelcontextprotocol/oauth-client-credentials",
        "Stable",
        null,
      ],
      [
        "skills",
        "Skills over MCP",
        "io.modelcontextprotocol/skills",
        "Beta",
        null,
      ],
      ["execution", "Tasks", "io.modelcontextprotocol/tasks", "Beta", "Core"],
      ["events", "Events", "io.modelcontextprotocol/events", "Beta", null],
      ["files", "Files", "io.modelcontextprotocol/files", "Experimental", null],
      ["apps", "MCP Apps", "io.modelcontextprotocol/ui", "Stable", null],
    ]);
  });

  it("keeps extension names and identifiers language-neutral", () => {
    for (const lang of ["en", "es"] as const) {
      const localized = stagesFor(lang);
      expect(localized.map((s) => s.id)).toEqual(STAGES.map((s) => s.id));
      localized.forEach((s, i) => {
        expect(s.group).toBe(STAGES[i].group);
        expect(s.extensions.map((e) => e.name)).toEqual(
          STAGES[i].extensions.map((e) => e.name),
        );
      });
      expect(localized[1].extensions[0].identifier).toBe(
        STAGES[1].extensions[0].identifier,
      );
      expect(localized[0].extensions[0].identifier).toContain("SEP-2127");
    }
  });
});

describe("Post/McpExtensionMap rendering", () => {
  it("selects the core initially and shows the reading guide and premises", () => {
    const { container } = render(<McpExtensionMap />);
    expect(
      screen.getByTestId("mcp-core-card").getAttribute("aria-pressed"),
    ).toBe("true");
    expect(detail().textContent).toContain("MCP コア（2026-07-28）");
    expect(detail().textContent).toContain("上段はコアが前提とする性質");

    const chips = Array.from(container.querySelectorAll("[data-premise]")).map(
      (el) => el.textContent,
    );
    expect(chips).toEqual([...CORE_PREMISES]);
    expect(chips).toHaveLength(5);
  });

  it("shows the selected stage's 'if in core' and connection texts", () => {
    const { container } = render(<McpExtensionMap />);
    const button = stageButton(container, "auth");
    fireEvent.click(button);

    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(
      screen.getByTestId("mcp-core-card").getAttribute("aria-pressed"),
    ).toBe("false");
    expect(screen.getByTestId("mcp-stage-if-in-core").textContent).toBe(
      stage("auth").ifInCore,
    );
    expect(screen.getByTestId("mcp-stage-connection").textContent).toBe(
      stage("auth").connection,
    );
    expect(detail().textContent).toContain(
      "io.modelcontextprotocol/oauth-client-credentials",
    );
  });

  it("notes that tools/call is the core actor of the execution stage", () => {
    const { container } = render(<McpExtensionMap />);
    fireEvent.click(stageButton(container, "execution"));
    expect(detail().textContent).toContain(
      "コアに含めた場合（Tasks について）",
    );
    expect(screen.getByTestId("mcp-stage-note").textContent).toContain(
      "Elicitation",
    );
    expect(detail().textContent).toContain("Beta → Core");
  });

  it("returns to the core guide when the core card is clicked", () => {
    const { container } = render(<McpExtensionMap />);
    fireEvent.click(stageButton(container, "apps"));
    expect(detail().textContent).not.toContain("上段はコアが前提とする性質");
    fireEvent.click(screen.getByTestId("mcp-core-card"));
    expect(detail().textContent).toContain("上段はコアが前提とする性質");
  });

  it("shows all four group names in the legend", () => {
    const { container } = render(<McpExtensionMap />);
    const legend = Array.from(
      container.querySelectorAll("[data-legend-group]"),
    ).map((el) => el.textContent);
    expect(legend).toEqual([
      "接続の前",
      "行為者と信頼",
      "媒体と宛先",
      "状態と時間",
    ]);
  });

  it("draws Files as a dashed gap without an official extension", () => {
    const { container } = render(<McpExtensionMap />);
    const files = stageButton(container, "files");
    expect(files.getAttribute("data-dashed")).toBe("true");
    expect(files.textContent).toContain("公式拡張はまだない");
    expect(files.textContent).toContain("公式ではない");
    expect(
      container.querySelectorAll("[data-stage-id][data-dashed='true']"),
    ).toHaveLength(1);
  });

  it("renders stages as keyboard-operable buttons", () => {
    const { container } = render(<McpExtensionMap />);
    const buttons = container.querySelectorAll("button[data-stage-id]");
    expect(buttons).toHaveLength(7);
    for (const b of buttons) expect(b.getAttribute("type")).toBe("button");
  });

  it("wraps the map in an island mount point", () => {
    const { container } = render(<McpExtensionMapIsland />);
    expect(
      container.querySelector("[data-island='mcp-extension-map']"),
    ).not.toBeNull();
  });
});

describe("Post/McpExtensionMap i18n", () => {
  const KANA = /[぀-んァ-ヶ]/;

  function expectNoJapanese(container: HTMLElement) {
    expect(container.textContent).not.toMatch(KANA);
    for (const el of container.querySelectorAll("[aria-label]")) {
      expect(el.getAttribute("aria-label")).not.toMatch(KANA);
    }
  }

  function expectNoJapaneseInAnyStage(container: HTMLElement) {
    expectNoJapanese(container);
    for (const s of STAGES) {
      fireEvent.click(stageButton(container, s.id));
      expectNoJapanese(container);
    }
  }

  it("renders English without Japanese UI strings", () => {
    const { container } = render(<McpExtensionMap lang="en" />);
    expect(
      screen.getAllByText("Medium and destination").length,
    ).toBeGreaterThan(0);
    expectNoJapaneseInAnyStage(container);
    expect(detail().textContent).toContain("Presentation");
  });

  it("renders Spanish without Japanese UI strings", () => {
    const { container } = render(<McpExtensionMap lang="es" />);
    expect(screen.getAllByText("Medio y destino").length).toBeGreaterThan(0);
    expectNoJapaneseInAnyStage(container);
    expect(detail().textContent).toContain("Presentación");
  });
});
