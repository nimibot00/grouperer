import { describe, expect, it } from "vitest";
import { PACKAGE_NAME } from "../src/index.js";

describe("@grouperer/sim skeleton", () => {
  it("exposes its package marker", () => {
    expect(PACKAGE_NAME).toBe("@grouperer/sim");
  });
});
