import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { InputFrame } from "../src/index.js";
import { isQueuedSeq, parseInputFrame, parseInputFrameHot } from "../src/index.js";

const validFrame: InputFrame = {
  seq: 4,
  moveX: 0.5,
  moveY: -1,
  aimX: 0,
  aimY: -1,
  fire: true,
  dash: false,
  interact: false,
  viewTick: 12,
};

describe("InputFrame schemas", () => {
  it("accepts a valid frame", () => {
    expect(parseInputFrame(validFrame)).toEqual(validFrame);
    expect(parseInputFrameHot(validFrame)).toEqual(validFrame);
  });

  it.each([
    ["missing field", { ...validFrame, aimY: undefined }],
    ["extra field", { ...validFrame, extra: 1 }],
    ["negative seq", { ...validFrame, seq: -1 }],
    ["fractional seq", { ...validFrame, seq: 1.5 }],
    ["unsafe seq", { ...validFrame, seq: Number.MAX_SAFE_INTEGER + 1 }],
    ["negative viewTick", { ...validFrame, viewTick: -1 }],
    ["fractional viewTick", { ...validFrame, viewTick: 2.5 }],
    ["move out of range", { ...validFrame, moveX: 1.01 }],
    ["aim out of range", { ...validFrame, aimY: -1.01 }],
    ["NaN move", { ...validFrame, moveX: Number.NaN }],
    ["Infinity aim", { ...validFrame, aimX: Number.POSITIVE_INFINITY }],
    ["string number", { ...validFrame, seq: "4" }],
    ["string boolean", { ...validFrame, fire: "true" }],
    ["null", null],
    ["array", [validFrame]],
    ["number", 3],
  ])("rejects %s in both parsers", (_label, candidate) => {
    expect(parseInputFrame(candidate)).toBeNull();
    expect(parseInputFrameHot(candidate)).toBeNull();
  });

  it("hot guard accepts null-prototype plain objects and ignores prototype fields", () => {
    const frame = Object.assign(Object.create(null), validFrame);
    expect(parseInputFrameHot(frame)).toEqual(validFrame);

    const polluted = Object.create({ extra: true });
    Object.assign(polluted, validFrame);
    expect(parseInputFrameHot(polluted)).toEqual(validFrame);
  });

  it("checks input sequence windows", () => {
    expect(isQueuedSeq(1, -1)).toBe(true);
    expect(isQueuedSeq(8, 0)).toBe(true);
    expect(isQueuedSeq(9, 0)).toBe(false);
    expect(isQueuedSeq(0, 0)).toBe(false);
    expect(isQueuedSeq(4, 5)).toBe(false);
  });

  it("hot guard and Zod parser agree on arbitrary values and near-valid mutations", () => {
    const weird = fc.anything({ maxDepth: 3, maxKeys: 12 });
    const check = (value: unknown): void => {
      const zodResult = parseInputFrame(value);
      const hotResult = parseInputFrameHot(value);
      expect(hotResult === null).toBe(zodResult === null);
      if (zodResult !== null && hotResult !== null) expect(hotResult).toEqual(zodResult);
    };

    fc.assert(fc.property(weird, check), { numRuns: 500 });

    const axis = fc.oneof(
      fc.double({ min: -1.5, max: 1.5, noNaN: false }),
      fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY),
    );
    const nearValid = fc.record({
      seq: fc.oneof(fc.integer({ min: -2, max: 1000 }), fc.double({ noNaN: false })),
      moveX: axis,
      moveY: axis,
      aimX: axis,
      aimY: axis,
      fire: fc.oneof(fc.boolean(), fc.constantFrom("true", 1, null)),
      dash: fc.oneof(fc.boolean(), fc.constantFrom(0, "false")),
      interact: fc.oneof(fc.boolean(), fc.constantFrom(1, null)),
      viewTick: fc.oneof(fc.integer({ min: -2, max: 1000 }), fc.double({ noNaN: false })),
    });
    fc.assert(
      fc.property(
        nearValid,
        fc.constantFrom("keep", "add-extra", "drop-one"),
        (frame, mutation) => {
          let candidate: unknown = frame;
          if (mutation === "add-extra") candidate = { ...frame, extra: true };
          if (mutation === "drop-one") {
            const { aimY: _dropped, ...rest } = frame;
            candidate = rest;
          }
          check(candidate);
        },
      ),
      { numRuns: 500 },
    );
  });
});
