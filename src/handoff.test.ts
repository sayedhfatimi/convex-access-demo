import { describe, expect, test, vi } from "vitest";
import { createHandoff, readInviteFromHash } from "./handoff";

const TOKEN = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCdE";

const place = (hash: string) => ({
  hash,
  pathname: "/",
  search: "?x=1",
});

describe("readInviteFromHash", () => {
  test("reads the token and clears the fragment", () => {
    const history = { replaceState: vi.fn() };
    expect(readInviteFromHash(place(`#invite=${TOKEN}`), history)).toBe(TOKEN);
    expect(history.replaceState).toHaveBeenCalledWith(null, "", "/?x=1");
  });

  test("reads before clearing, as with the live window.location", () => {
    // The real location changes the moment the fragment is cleared.
    let url = `/?x=1#invite=${TOKEN}`;
    const live = {
      get hash() {
        const i = url.indexOf("#");
        return i === -1 ? "" : url.slice(i);
      },
      get pathname() {
        return "/";
      },
      get search() {
        return "?x=1";
      },
    };
    const history = {
      replaceState: (_state: unknown, _title: string, next?: string | URL) => {
        url = String(next);
      },
    };
    expect(readInviteFromHash(live, history)).toBe(TOKEN);
    expect(live.hash).toBe("");
  });

  test("no fragment: nothing read, nothing cleared", () => {
    const history = { replaceState: vi.fn() };
    expect(readInviteFromHash(place(""), history)).toBeNull();
    expect(readInviteFromHash(place("#about"), history)).toBeNull();
    expect(history.replaceState).not.toHaveBeenCalled();
  });

  test("junk is ignored, and still cleared", () => {
    for (const junk of [
      "#invite=",
      "#invite=short",
      `#invite=${TOKEN}x`,
      `#invite=${TOKEN.slice(0, 42)}!`,
      "#invite=<script>alert(1)</script>",
    ]) {
      const history = { replaceState: vi.fn() };
      expect(readInviteFromHash(place(junk), history)).toBeNull();
      expect(history.replaceState).toHaveBeenCalledOnce();
    }
  });
});

describe("createHandoff", () => {
  test("a token handed to a person is theirs until taken", () => {
    const store = createHandoff();
    const seen = vi.fn();
    store.subscribe(seen);
    expect(store.get("b")).toBeNull();
    store.give("b", TOKEN);
    expect(store.get("b")).toBe(TOKEN);
    expect(store.get("a")).toBeNull();
    expect(seen).toHaveBeenCalledOnce();
    store.take("b");
    expect(store.get("b")).toBeNull();
    expect(seen).toHaveBeenCalledTimes(2);
  });

  test("unsubscribed listeners hear nothing", () => {
    const store = createHandoff();
    const seen = vi.fn();
    const stop = store.subscribe(seen);
    stop();
    store.give("a", TOKEN);
    expect(seen).not.toHaveBeenCalled();
  });
});
