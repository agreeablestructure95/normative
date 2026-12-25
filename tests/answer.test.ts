import { afterEach, describe, expect, it, vi } from "vitest";
import { answer, check, locate, type Source } from "../lib/answer.ts";
import type { Index } from "../lib/index.ts";

const text = `Although request message framing is independent of the method used,
content received in a GET request has no generally defined semantics,
cannot alter the meaning or target of the request, and might lead some
implementations to reject the request.  A client SHOULD NOT generate
content in a GET request unless it is made directly to an origin
server.`;
const src: Source[] = [{ n: 1, rfc: 9110, sec: "9.3.1", title: "GET", path: ["Methods"], text }, { n: 2, rfc: 9112, sec: "6", title: "Message Body", path: [], text: "The presence of a message body in a request is signaled by a\nContent-Length or Transfer-Encoding header field." }];

describe("quotes", () => {
  it("are found across line breaks, whatever the spacing or quote marks", () => {
    const at = locate(text, "“A client should not generate content in a  GET request unless it is made”")!;
    expect(text.slice(...at)).toBe("A client SHOULD NOT generate\ncontent in a GET request unless it is made");
  });
  it("must really be there", () => {
    for (const q of ["A client MUST NOT generate content in a GET request", "has no semantics", "", "request.", "reject the request ... unless it is made directly"]) expect(locate(text, q)).toBeNull();
  });
});

describe("claims", () => {
  const claim = { text: "Avoid it [1].", source: 1, quote: "A client SHOULD NOT generate content in a GET request" };
  it("with an invented quote are dropped and counted", () => {
    const r = check({ covered: true, claims: [claim, { ...claim, quote: "GET requests MUST NOT contain a body under any circumstances" }] }, src);
    expect(r).toMatchObject({ covered: true, dropped: 1 });
    expect(r.claims).toHaveLength(1);
    expect(r.claims[0]).toMatchObject({ text: "Avoid it", source: 1 });
  });
  it("keep the source the quote really came from", () => {
    expect(check({ covered: true, claims: [{ text: "x", source: 1, quote: "is signaled by a Content-Length or Transfer-Encoding header field" }] }, src).claims[0].source).toBe(2);
  });
  it("don't count as an answer when none survive, or when the model says it isn't covered", () => {
    expect(check({ covered: true, claims: [{ ...claim, quote: "made up from nothing at all" }] }, src)).toEqual({ covered: false, claims: [], dropped: 1 });
    expect(check({ covered: false, claims: [claim] }, src).covered).toBe(false);
    for (const junk of [null, 3, "x", {}, { covered: true, claims: "no" }, { covered: true, claims: [null, {}, { text: 1 }] }]) expect(check(junk, src).covered).toBe(false);
  });
});

describe("the language model", () => {
  afterEach(() => vi.unstubAllGlobals());
  const ix = { meta: { docs: { 9110: { title: "HTTP Semantics", year: 2022 }, 9112: { title: "HTTP/1.1", year: 2022 } } } } as unknown as Index;
  const good = JSON.stringify({ covered: true, claims: [{ text: "Clients should avoid it.", source: 1, quote: "A client SHOULD NOT generate content in a GET request" }] });
  it("falls back to the second model when the first is out of quota", async () => {
    const used: string[] = [];
    vi.stubGlobal("fetch", async (_: string, init: RequestInit) => { const b = JSON.parse(String(init.body)); used.push(b.model); return used.length === 1 ? new Response("slow down", { status: 429 }) : Response.json({ choices: [{ message: { content: good } }], usage: { total_tokens: 900 } }); });
    const a = await answer(ix, "q", src, "key", ["one", "two"]);
    expect(used).toEqual(["one", "two"]);
    expect(a).toMatchObject({ covered: true, model: "two", tokens: 900 });
  });
  it("says so when every model is out", async () => {
    vi.stubGlobal("fetch", async () => new Response("", { status: 429 }));
    await expect(answer(ix, "q", src, "key", ["one", "two"])).rejects.toThrow("two: 429");
  });
});
