import { describe, expect, it } from "vitest";
import { PACKAGE_NAME } from "../src/index.js";

describe("@grouperer/protocol skeleton", () => {
  it("exposes its package marker", () => {
    expect(PACKAGE_NAME).toBe("@grouperer/protocol");
  });
});
