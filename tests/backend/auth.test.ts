import { describe, expect, it } from "vitest";
import {
  readSessionCookie,
  sessionCookieHeader,
  sessionCookieOptions,
} from "@/lib/backend/auth";

function responseWith(...cookies: string[]) {
  const headers = new Headers();
  for (const cookie of cookies) headers.append("set-cookie", cookie);
  return new Response(null, { headers });
}

describe("backend session cookie", () => {
  it("takes the copy that carries a value and keeps its lifetime", () => {
    const cookie = readSessionCookie(
      responseWith(
        "__Host-amplifygen3.session_token=; Max-Age=0; Path=/; Secure",
        "__Host-amplifygen3.session_token=abc%2Edef; Max-Age=604800; Path=/; HttpOnly; Secure",
      ),
    );
    expect(cookie).toEqual({
      name: "__Host-amplifygen3.session_token",
      value: "abc.def",
      maxAge: 604800,
    });
    expect(sessionCookieOptions(cookie!)).toMatchObject({ httpOnly: true, secure: true, path: "/" });
  });

  it("forwards only the backend's own cookie", () => {
    expect(
      sessionCookieHeader([
        { name: "theme", value: "dark" },
        { name: "amplifygen3.session_token", value: "a b" },
      ]),
    ).toBe("amplifygen3.session_token=a%20b");
  });
});
