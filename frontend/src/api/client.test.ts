import { describe, expect, it } from "vitest";

import { hasSessionCookie } from "./client";

describe("hasSessionCookie", () => {
  it("is false for an anonymous browser", () => {
    document.cookie = "hqms_csrf=; max-age=0; path=/";
    expect(hasSessionCookie()).toBe(false);
  });

  it("is true when a session CSRF cookie is present", () => {
    document.cookie = "hqms_csrf=demo-token; path=/";
    expect(hasSessionCookie()).toBe(true);
    document.cookie = "hqms_csrf=; max-age=0; path=/";
  });
});
