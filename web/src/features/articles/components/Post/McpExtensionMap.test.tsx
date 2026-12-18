import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  CLIENT_FORMS,
  CORE_PREMISES,
  FEEDBACK_ARCS,
  GROUP_IDS,
  McpExtensionMap,
  STAGES,
  stagesFor,
} from "./McpExtensionMap";
import type { ClientForm, StageId } from "./McpExtensionMap";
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

function formButton(container: HTMLElement, form: ClientForm): HTMLElement {
  const el = container.querySelector<HTMLElement>(
    `[data-client-form='${form}']`,
  );
  if (!el) throw new Error(`form button ${form} not found`);
  return el;
}

function fitChip(container: HTMLElement, id: StageId): HTMLElement {
  const el = stageButton(container, id).querySelector<HTMLElement>(
    "[data-testid='mcp-stage-fit-chip']",
  );
  if (!el) throw new Error(`fit chip for ${id} not found`);
  return el;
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

  it("gives every stage a language-neutral short label", () => {
    expect(Object.fromEntries(STAGES.map((s) => [s.id, s.shortLabel]))).toEqual(
      {
        cards: "Server Cards",
        auth: "EMA · OAuth CC",
        skills: "Skills over MCP",
        execution: "Tasks",
        events: "Events",
        files: "Files",
        apps: "MCP Apps",
      },
    );
    for (const lang of ["en", "es"] as const) {
      expect(stagesFor(lang).map((s) => s.shortLabel)).toEqual(
        STAGES.map((s) => s.shortLabel),
      );
    }
  });

  it("gives every stage use cases of four to five non-empty steps", () => {
    for (const lang of ["ja", "en", "es"] as const) {
      for (const s of stagesFor(lang)) {
        expect(s.useCases.length).toBeGreaterThanOrEqual(1);
        for (const u of s.useCases) {
          expect(u.title.trim()).not.toBe("");
          expect(u.steps.length).toBeGreaterThanOrEqual(4);
          expect(u.steps.length).toBeLessThanOrEqual(5);
          for (const step of u.steps) {
            expect(step.actor.trim()).not.toBe("");
            expect(step.text.trim()).not.toBe("");
          }
        }
      }
    }
  });

  it("has two use cases for authorization and execution only", () => {
    expect(
      Object.fromEntries(STAGES.map((s) => [s.id, s.useCases.length])),
    ).toEqual({
      cards: 1,
      auth: 2,
      skills: 1,
      execution: 2,
      events: 1,
      files: 1,
      apps: 1,
    });
  });

  it("fixes the revised use-case steps", () => {
    const cards = stage("cards").useCases[0].steps;
    expect(cards[0].actor).toBe("MCPサーバー");
    expect(cards[0].text).toContain("静的な Server Card");
    expect(cards[2].text).toContain("ツール一覧は接続後に取得する");

    const [ema, oauthCc] = stage("auth").useCases;
    expect(ema.steps[2].actor).toBe("MCP側の認可サーバー");
    expect(ema.steps[2].text).toContain("ID-JAG を検証");
    expect(oauthCc.steps.map((s) => s.actor)).toEqual([
      "夜間バッチ / CI",
      "夜間バッチ / CI",
      "MCPサーバー",
      "夜間バッチ / CI",
    ]);
    expect(oauthCc.steps[1].text).toContain("ツールを呼び出す");
    expect(oauthCc.steps[2].text).toContain("トークンを検証");

    const skills = stage("skills").useCases[0].steps;
    expect(skills[1].text).toContain("オンデマンド");

    const [tasks, elicitation] = stage("execution").useCases;
    expect(tasks.steps[1].text).toContain("taskId");
    expect(tasks.steps[3].text).toContain("tasks/get");
    expect(elicitation.steps[1].text).toContain("input_required");
    expect(elicitation.steps[3].actor).toBe("クライアント");

    const files = stage("files").useCases[0].steps;
    expect(files[2].actor).toBe("MCPサーバー（コード実行環境）");
    expect(files[3].actor).toBe("クライアント");

    const apps = stage("apps").useCases[0].steps;
    expect(apps[4].actor).toBe("アプリ / 人間");
  });

  it("keeps the revised steps aligned in English and Spanish", () => {
    for (const lang of ["en", "es"] as const) {
      const localized = Object.fromEntries(
        stagesFor(lang).map((s) => [s.id, s]),
      );
      const oauthCc = localized.auth.useCases[1].steps;
      expect(oauthCc[1].text).toMatch(
        /^(Calls tools|Llama a las herramientas)/,
      );
      expect(oauthCc[2].text).toMatch(/^(Validates the token|Valida el token)/);
      expect(localized.execution.useCases[0].steps[3].text).toContain(
        "tasks/get",
      );
      expect(localized.execution.useCases[1].steps[1].text).toContain(
        "input_required",
      );
      expect(localized.cards.useCases[0].steps[0].actor).toBe(
        lang === "en" ? "MCP server" : "Servidor MCP",
      );
    }
  });

  it("defines feedback arcs from reaction and presentation back to execution", () => {
    expect(FEEDBACK_ARCS.map((a) => [a.from, a.to])).toEqual([
      ["events", "execution"],
      ["apps", "execution"],
    ]);
    for (const a of FEEDBACK_ARCS) {
      // 中心コア（半径約19）の外側、外周の環（半径36）の内側。
      expect(a.radius).toBeGreaterThan(19);
      expect(a.radius).toBeLessThan(36);
    }
    expect(FEEDBACK_ARCS.filter((a) => a.labeled).map((a) => a.from)).toEqual([
      "apps",
    ]);
  });

  it("classifies the consequence of not supporting each stage", () => {
    expect(
      Object.fromEntries(STAGES.map((s) => [s.id, s.consequenceKind])),
    ).toEqual({
      cards: "degradation",
      auth: "exclusion",
      skills: "degradation",
      execution: "exclusion",
      events: "depends-on-use",
      files: "depends-on-scale",
      apps: "degradation",
    });
    for (const lang of ["en", "es"] as const) {
      expect(stagesFor(lang).map((s) => s.consequenceKind)).toEqual(
        STAGES.map((s) => s.consequenceKind),
      );
    }
  });

  it("gives every stage a fit level for all five client forms", () => {
    expect(CLIENT_FORMS).toEqual(["desktop", "web", "mobile", "tui", "sdk"]);
    for (const s of STAGES) {
      expect(Object.keys(s.formFit).sort()).toEqual([...CLIENT_FORMS].sort());
    }
    expect(stage("apps").formFit.sdk).toBe("meaningless");
    expect(stage("auth").formFit.sdk).toBe("required");
    expect(
      Object.fromEntries(
        STAGES.map((s) => [s.id, CLIENT_FORMS.map((f) => s.formFit[f])]),
      ),
    ).toEqual({
      cards: ["possible", "possible", "possible", "possible", "possible"],
      auth: ["possible", "possible", "possible", "possible", "required"],
      skills: ["possible", "possible", "possible", "possible", "possible"],
      execution: ["possible", "possible", "degraded", "possible", "possible"],
      events: ["possible", "possible", "degraded", "degraded", "possible"],
      files: ["possible", "possible", "degraded", "possible", "possible"],
      apps: ["possible", "possible", "degraded", "degraded", "meaningless"],
    });
    for (const lang of ["en", "es"] as const) {
      stagesFor(lang).forEach((s, i) => {
        expect(s.formFit).toEqual(STAGES[i].formFit);
      });
    }
  });

  it("localizes use cases with the same shape as Japanese", () => {
    for (const lang of ["en", "es"] as const) {
      stagesFor(lang).forEach((s, i) => {
        const ja = STAGES[i].useCases;
        expect(s.useCases.map((u) => u.steps.length)).toEqual(
          ja.map((u) => u.steps.length),
        );
        expect(s.useCases.map((u) => Boolean(u.source))).toEqual(
          ja.map((u) => Boolean(u.source)),
        );
      });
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
    expect(detail().textContent).toContain("中央はコアが前提とする性質");
    expect(detail().textContent).toContain("ループ");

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
    expect(detail().textContent).not.toContain("中央はコアが前提とする性質");
    fireEvent.click(screen.getByTestId("mcp-core-card"));
    expect(detail().textContent).toContain("中央はコアが前提とする性質");
  });

  it("draws a closed loop ring with an arrow between every pair of stages", () => {
    render(<McpExtensionMap />);
    const ring = screen.getByTestId("mcp-loop-ring");
    expect(ring.getAttribute("aria-hidden")).toBe("true");
    expect(ring.querySelector("svg")?.getAttribute("viewBox")).toBe(
      "0 0 100 100",
    );
    const arrows = Array.from(ring.querySelectorAll("[data-loop-arrow]")).map(
      (el) => [el.getAttribute("data-from"), el.getAttribute("data-to")],
    );
    expect(arrows).toEqual([
      ["cards", "auth"],
      ["auth", "skills"],
      ["skills", "execution"],
      ["execution", "events"],
      ["events", "files"],
      ["files", "apps"],
      ["apps", "cards"],
    ]);
  });

  it("draws two inner feedback arcs back to execution with arrowheads", () => {
    render(<McpExtensionMap />);
    const ring = screen.getByTestId("mcp-loop-ring");
    const arcs = Array.from(ring.querySelectorAll("[data-feedback-arrow]"));
    expect(arcs).toHaveLength(2);
    expect(
      arcs.map((el) => [
        el.tagName.toLowerCase(),
        el.getAttribute("data-feedback-from"),
        el.getAttribute("data-feedback-to"),
      ]),
    ).toEqual([
      ["path", "events", "execution"],
      ["path", "apps", "execution"],
    ]);
    for (const el of arcs) {
      expect(el.getAttribute("d")).toMatch(/^M [\d.]+ [\d.]+ A /);
      expect(el.getAttribute("stroke-dasharray")).not.toBeNull();
    }
    expect(ring.querySelectorAll("[data-feedback-head]")).toHaveLength(2);
    // 外周の順方向の矢印7本はそのまま。
    expect(ring.querySelectorAll("[data-loop-arrow]")).toHaveLength(7);

    const labels = Array.from(
      ring.querySelectorAll("[data-feedback-label]"),
    ).map((el) => el.textContent);
    expect(labels).toEqual(["実行へ戻る"]);
    expect(
      ring.querySelector(
        "[data-feedback='apps-execution'] [data-feedback-label]",
      )?.textContent,
    ).toBe("実行へ戻る");
  });

  it("localizes the feedback arc label", () => {
    const { unmount } = render(<McpExtensionMap lang="en" />);
    expect(
      screen.getByTestId("mcp-loop-ring").querySelector("[data-feedback-label]")
        ?.textContent,
    ).toBe("Back to execution");
    unmount();
    render(<McpExtensionMap lang="es" />);
    expect(
      screen.getByTestId("mcp-loop-ring").querySelector("[data-feedback-label]")
        ?.textContent,
    ).toBe("Volver a la ejecución");
  });

  it("places the stages clockwise on the ring starting from the top", () => {
    const { container } = render(<McpExtensionMap />);
    const pos = (id: StageId) => {
      const item = stageButton(container, id).parentElement as HTMLElement;
      return {
        x: Number.parseFloat(item.style.left),
        y: Number.parseFloat(item.style.top),
      };
    };
    expect(pos("cards")).toEqual({ x: 50, y: 14 });
    // 時計回り: 右上 → 右 → 右下 → 左下 → 左 → 左上
    expect(pos("auth").x).toBeGreaterThan(50);
    expect(pos("skills").x).toBeGreaterThan(pos("auth").x);
    expect(pos("execution").y).toBeGreaterThan(pos("skills").y);
    expect(pos("events").x).toBeLessThan(50);
    expect(pos("files").x).toBeLessThan(pos("events").x);
    expect(pos("apps").y).toBeLessThan(pos("files").y);
    expect(pos("execution").y).toBeCloseTo(pos("events").y);
  });

  it("keeps stage buttons concise with the short label, badge and group", () => {
    const { container } = render(<McpExtensionMap />);
    const auth = stageButton(container, "auth");
    expect(auth.textContent).toContain("認可");
    expect(auth.textContent).toContain("EMA · OAuth CC");
    expect(auth.querySelectorAll("[data-maturity='Stable']")).toHaveLength(1);
    expect(auth.querySelector("[data-group='trust']")).not.toBeNull();
    expect(auth.textContent).not.toContain("io.modelcontextprotocol");
  });

  it("opens the selected stage's use cases as flow diagrams", () => {
    const { container } = render(<McpExtensionMap />);
    expect(screen.queryAllByTestId("mcp-usecase")).toHaveLength(0);

    fireEvent.click(stageButton(container, "execution"));
    expect(detail().textContent).toContain("ユースケース");
    const useCases = screen.getAllByTestId("mcp-usecase");
    expect(useCases).toHaveLength(2);

    const first = useCases[0];
    expect(first.textContent).toContain("数時間かかる調査をタスクとして返す");
    expect(first.textContent).toContain("ZoomInfo");
    const steps = first.querySelectorAll("[data-testid='mcp-usecase-step']");
    expect(steps).toHaveLength(4);
    expect(
      Array.from(steps).map((el) =>
        el.querySelector("[data-actor]")?.getAttribute("data-actor"),
      ),
    ).toEqual(["エージェント", "MCPサーバー", "MCPサーバー", "エージェント"]);
    expect(steps[0].textContent).toContain(
      "tools/call で深いアカウント調査を依頼する",
    );
    expect(useCases[1].textContent).toContain("Elicitation");

    fireEvent.click(stageButton(container, "apps"));
    const appSteps = screen.getAllByTestId("mcp-usecase-step");
    expect(appSteps).toHaveLength(5);
    expect(appSteps[4].textContent).toContain("ループに戻る");
  });

  it("does not use list or code elements in the panel", () => {
    const { container } = render(<McpExtensionMap />);
    for (const s of STAGES) {
      fireEvent.click(stageButton(container, s.id));
      expect(container.querySelectorAll("ol, ul, code")).toHaveLength(0);
    }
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

  it("shows the consequence badge of the selected stage in the panel", () => {
    const { container } = render(<McpExtensionMap />);
    const expected = {
      cards: "劣化型",
      auth: "排除型",
      skills: "劣化型",
      execution: "排除型",
      events: "用途依存",
      files: "規模依存",
      apps: "劣化型",
    } satisfies Record<StageId, string>;
    for (const s of STAGES) {
      fireEvent.click(stageButton(container, s.id));
      const line = screen.getByTestId("mcp-stage-consequence");
      expect(line.textContent).toContain("非対応の帰結");
      const badge = line.querySelector("[data-consequence]");
      expect(badge?.getAttribute("data-consequence")).toBe(s.consequenceKind);
      expect(badge?.textContent).toBe(expected[s.id]);
    }
  });

  it("does not show the consequence or form fit lines for the core", () => {
    render(<McpExtensionMap />);
    expect(screen.queryByTestId("mcp-stage-consequence")).toBeNull();
    expect(screen.queryByTestId("mcp-stage-form-fit")).toBeNull();
  });

  it("renders five client form buttons with desktop selected initially", () => {
    const { container } = render(<McpExtensionMap />);
    const switcher = screen.getByTestId("mcp-form-switch");
    expect(switcher.textContent).toContain("クライアントの形態");
    const buttons = Array.from(
      switcher.querySelectorAll<HTMLElement>("button[data-client-form]"),
    );
    expect(buttons.map((b) => b.getAttribute("data-client-form"))).toEqual([
      ...CLIENT_FORMS,
    ]);
    expect(buttons.map((b) => b.textContent)).toEqual([
      "デスクトップ",
      "Web",
      "モバイル",
      "TUI",
      "SDK・ヘッドレス",
    ]);
    for (const b of buttons) expect(b.getAttribute("type")).toBe("button");
    expect(formButton(container, "desktop").getAttribute("aria-pressed")).toBe(
      "true",
    );
    for (const s of STAGES) {
      expect(fitChip(container, s.id).getAttribute("data-fit")).toBe(
        "possible",
      );
      expect(fitChip(container, s.id).textContent).toBe("可能");
    }
  });

  it("updates the fit chips and the panel when the client form changes", () => {
    const { container } = render(<McpExtensionMap />);
    fireEvent.click(stageButton(container, "execution"));
    const fitLine = () => screen.getByTestId("mcp-stage-form-fit");
    expect(fitLine().textContent).toContain("デスクトップ");
    expect(fitLine().textContent).toContain("可能");

    fireEvent.click(formButton(container, "mobile"));
    expect(formButton(container, "mobile").getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(formButton(container, "desktop").getAttribute("aria-pressed")).toBe(
      "false",
    );
    expect(fitChip(container, "execution").getAttribute("data-fit")).toBe(
      "degraded",
    );
    expect(fitChip(container, "execution").textContent).toBe("劣化する");
    expect(fitChip(container, "auth").textContent).toBe("可能");
    expect(fitLine().textContent).toContain("モバイル");
    expect(fitLine().textContent).toContain("劣化する");
    // 形態を変えても段の選択は保たれる。
    expect(
      stageButton(container, "execution").getAttribute("aria-pressed"),
    ).toBe("true");

    fireEvent.click(formButton(container, "sdk"));
    expect(fitChip(container, "apps").getAttribute("data-fit")).toBe(
      "meaningless",
    );
    expect(fitChip(container, "apps").textContent).toBe("意味を持たない");
    expect(fitChip(container, "auth").getAttribute("data-fit")).toBe(
      "required",
    );
    expect(fitChip(container, "auth").textContent).toBe("対応が前提");

    fireEvent.click(stageButton(container, "apps"));
    expect(fitLine().textContent).toContain("SDK・ヘッドレス");
    expect(
      fitLine().querySelector("[data-fit]")?.getAttribute("data-fit"),
    ).toBe("meaningless");
    expect(fitLine().textContent).toContain("意味を持たない");
  });

  it("does not use list or code elements in any client form", () => {
    const { container } = render(<McpExtensionMap />);
    for (const f of CLIENT_FORMS) {
      fireEvent.click(formButton(container, f));
      for (const s of STAGES) {
        fireEvent.click(stageButton(container, s.id));
        expect(container.querySelectorAll("ol, ul, code")).toHaveLength(0);
      }
    }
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

  function expectNoJapaneseInAnyForm(container: HTMLElement) {
    for (const f of CLIENT_FORMS) {
      fireEvent.click(formButton(container, f));
      expectNoJapaneseInAnyStage(container);
    }
  }

  it("localizes the consequence and client form labels in English", () => {
    const { container } = render(<McpExtensionMap lang="en" />);
    expect(screen.getByTestId("mcp-form-switch").textContent).toContain(
      "Client form",
    );
    expect(
      CLIENT_FORMS.map((f) => formButton(container, f).textContent),
    ).toEqual(["Desktop", "Web", "Mobile", "TUI", "SDK / headless"]);

    fireEvent.click(stageButton(container, "files"));
    const consequence = screen.getByTestId("mcp-stage-consequence");
    expect(consequence.textContent).toContain("If unsupported");
    expect(consequence.textContent).toContain("Depends on scale");

    fireEvent.click(formButton(container, "mobile"));
    expect(screen.getByTestId("mcp-stage-form-fit").textContent).toContain(
      "Degraded",
    );
    fireEvent.click(formButton(container, "sdk"));
    expect(fitChip(container, "apps").textContent).toBe("Not applicable");
    expect(fitChip(container, "auth").textContent).toBe("Assumed");
    expect(fitChip(container, "cards").textContent).toBe("Possible");

    expectNoJapaneseInAnyForm(container);
  });

  it("localizes the consequence and client form labels in Spanish", () => {
    const { container } = render(<McpExtensionMap lang="es" />);
    expect(screen.getByTestId("mcp-form-switch").textContent).toContain(
      "Tipo de cliente",
    );
    expect(
      CLIENT_FORMS.map((f) => formButton(container, f).textContent),
    ).toEqual(["Escritorio", "Web", "Móvil", "TUI", "SDK / sin interfaz"]);

    fireEvent.click(stageButton(container, "events"));
    const consequence = screen.getByTestId("mcp-stage-consequence");
    expect(consequence.textContent).toContain("Si no se admite");
    expect(consequence.textContent).toContain("Depende del uso");

    fireEvent.click(formButton(container, "tui"));
    expect(screen.getByTestId("mcp-stage-form-fit").textContent).toContain(
      "Degradado",
    );
    fireEvent.click(formButton(container, "sdk"));
    expect(fitChip(container, "apps").textContent).toBe("No aplica");
    expect(fitChip(container, "auth").textContent).toBe("Se asume");
    expect(fitChip(container, "cards").textContent).toBe("Posible");

    expectNoJapaneseInAnyForm(container);
  });

  it("renders English without Japanese UI strings", () => {
    const { container } = render(<McpExtensionMap lang="en" />);
    expect(
      screen.getAllByText("Medium and destination").length,
    ).toBeGreaterThan(0);
    expectNoJapaneseInAnyStage(container);
    expect(detail().textContent).toContain("Presentation");
    expect(detail().textContent).toContain("Use cases");
    expect(detail().textContent).toContain("(back to the loop)");
  });

  it("renders Spanish without Japanese UI strings", () => {
    const { container } = render(<McpExtensionMap lang="es" />);
    expect(screen.getAllByText("Medio y destino").length).toBeGreaterThan(0);
    expectNoJapaneseInAnyStage(container);
    expect(detail().textContent).toContain("Presentación");
    expect(detail().textContent).toContain("Casos de uso");
    expect(detail().textContent).toContain("(vuelve al bucle)");
  });
});
