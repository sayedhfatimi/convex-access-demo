import { ConvexError } from "convex/values";
import { describe, expect, test } from "vitest";
import { refusalOf } from "./refusal";

const FALLBACK = "Something went wrong. Try again in a moment.";

describe("refusalOf", () => {
  test("a ConvexError with a code and a message keeps both", () => {
    const error = new ConvexError({
      code: "FORBIDDEN",
      message: "Not allowed.",
    });
    expect(refusalOf(error)).toEqual({
      code: "FORBIDDEN",
      message: "Not allowed.",
    });
  });

  test("a ConvexError carrying a string gets the generic message", () => {
    expect(refusalOf(new ConvexError("a string"))).toEqual({
      message: FALLBACK,
    });
  });

  test("a ConvexError whose data has no message keeps the code and the generic message", () => {
    expect(refusalOf(new ConvexError({ code: "CONFLICT" }))).toEqual({
      code: "CONFLICT",
      message: FALLBACK,
    });
  });

  test("a plain Error gets the generic message and never leaks its own", () => {
    expect(refusalOf(new Error("secret internals"))).toEqual({
      message: FALLBACK,
    });
  });
});
