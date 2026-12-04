import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// Vitest does not auto-clean React Testing Library renders between tests
// (unlike Jest with the default test environment). Without this, sequential
// `render(...)` calls leak DOM nodes from previous tests and cause duplicate
// query failures.
afterEach(() => {
  cleanup();
});
