/// <reference types="vite/client" />
import { v } from "convex/values";
import { describe, expect, test } from "vitest";

const FORBIDDEN_FIELDS = new Set([
  "subject",
  "caller",
  "actor",
  "issuer",
  "userId",
  "reason",
  "metadata",
]);

type Registered = { isPublic?: boolean; exportArgs?: () => string };

/** Every field name in an exported validator, nested objects included. */
function fieldNames(node: unknown, out: string[] = []): string[] {
  if (Array.isArray(node)) {
    for (const n of node) fieldNames(n, out);
  } else if (node && typeof node === "object") {
    const obj = node as Record<string, unknown>;
    if (obj.type === "object" && obj.value && typeof obj.value === "object") {
      for (const [name, field] of Object.entries(obj.value)) {
        out.push(name);
        fieldNames(field, out);
      }
    } else {
      for (const value of Object.values(obj)) fieldNames(value, out);
    }
  }
  return out;
}

const found = import.meta.glob<Record<string, unknown>>("./*.ts");
// Function modules only: not tests, helpers' setup, or the Convex configs.
const files = Object.entries(found).filter(
  ([path]) =>
    !/\.test\.ts$|test\.setup\.ts$|convex\.config\.ts$|auth\.config\.ts$/.test(
      path,
    ),
);

async function publicFunctions() {
  const out: { name: string; args: string[] }[] = [];
  for (const [path, load] of files) {
    const mod = await load();
    for (const [name, fn] of Object.entries(mod)) {
      const reg = fn as Registered;
      if (reg?.isPublic !== true || typeof reg.exportArgs !== "function") {
        continue;
      }
      out.push({
        name: `${path.slice(2, -3)}.${name}`,
        args: fieldNames(JSON.parse(reg.exportArgs())),
      });
    }
  }
  return out;
}

describe("safety", () => {
  test("no public function takes a caller field", async () => {
    const fns = await publicFunctions();
    // Sanity: the scan really sees the app's public surface.
    const names = fns.map((f) => f.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "workspaces.create",
        "members.assign",
        "invitations.accept",
        "auth.signUpWithUsernamePassword",
      ]),
    );
    expect(fns.length).toBeGreaterThan(10);
    for (const fn of fns) {
      const bad = fn.args.filter((a) => FORBIDDEN_FIELDS.has(a));
      expect(bad, `${fn.name} takes ${bad.join(", ")}`).toEqual([]);
    }
  });

  test("the scan catches a forbidden field, nested too", () => {
    const validator = v.object({
      a: v.object({ metadata: v.string() }),
      b: v.string(),
    }) as unknown as { json: unknown };
    const exported = validator.json;
    expect(fieldNames(exported)).toEqual(["a", "metadata", "b"]);
  });

  test("internal functions are not scanned as public", async () => {
    const fns = await publicFunctions();
    expect(fns.map((f) => f.name)).not.toContain("users.create");
    expect(fns.map((f) => f.name)).not.toContain("workspaces.finishDelete");
  });
});
