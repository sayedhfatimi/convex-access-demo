/// <reference types="vite/client" />
import { describe, expect, test, vi } from "vitest";
import { api, components } from "./_generated/api";
import { access } from "./access";
import { setup, signUp } from "./test.setup";

describe("sign-up", () => {
  test("sign-up creates a user with a generated name", async () => {
    const t = setup();
    const { id, as } = await signUp(t);
    const me = await as.query(api.users.me, {});
    expect(me?.id).toBe(id);
    expect(me?.name).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
    const rows = await t.run((ctx) => ctx.db.query("users").collect());
    expect(rows).toHaveLength(1);
  });

  test("me is null when signed out", async () => {
    const t = setup();
    expect(await t.query(api.users.me, {})).toBeNull();
  });

  test("the access caller is the user, not the session", async () => {
    const t = setup();
    const { id, as } = await signUp(t);
    const caller = await as.run((ctx) => access.caller(ctx));
    expect(caller?.subject).toBe(id);
    expect(caller?.sessionId).not.toBe(id);
  });

  test("sign-up is refused past signUpBurst and creates nothing", async () => {
    vi.useFakeTimers();
    try {
      const t = setup();
      for (let i = 0; i < 10; i++) await signUp(t);
      const username = "p-refusedburstaccount";
      await expect(
        t.mutation(api.auth.signUpWithUsernamePassword, {
          username,
          password: "a-long-enough-password-0123456789",
        }),
      ).rejects.toMatchObject({ data: { code: "BUSY" } });
      const rows = await t.run((ctx) => ctx.db.query("users").collect());
      expect(rows).toHaveLength(10);
      const stored = await t.run((ctx) =>
        ctx.runQuery(components.authUsername.public.getUserIdByUsername, {
          username,
        }),
      );
      expect(stored).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  test("a burst refusal spends no daily budget", async () => {
    vi.useFakeTimers();
    try {
      const t = setup();
      for (let i = 0; i < 10; i++) await signUp(t);
      const daily = () =>
        t.run((ctx) =>
          ctx.runQuery(components.rateLimiter.lib.getValue, {
            name: "signUpDaily",
            config: {
              kind: "fixed window",
              rate: 1000,
              period: 86_400_000,
              start: 0,
            },
          }),
        );
      const before = await daily();
      for (let i = 0; i < 3; i++) {
        await expect(
          t.mutation(api.auth.signUpWithUsernamePassword, {
            username: `p-refused${i}`,
            password: "a-long-enough-password-0123456789",
          }),
        ).rejects.toMatchObject({ data: { code: "BUSY" } });
      }
      expect((await daily()).value).toBe(before.value);
    } finally {
      vi.useRealTimers();
    }
  });

  test("only sign-up is exported", async () => {
    const modules = import.meta.glob("./auth.ts");
    const loaded = (await modules["./auth.ts"]?.()) as Record<string, unknown>;
    expect(Object.keys(loaded).sort()).toEqual(
      [
        "isAuthenticated",
        "refreshSession",
        "signOut",
        "signUpWithUsernamePassword",
      ].sort(),
    );
  });
});
