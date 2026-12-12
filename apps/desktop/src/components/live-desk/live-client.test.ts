import { expect, it, vi } from "vitest";
import type { TransportAdapter } from "@avalon/ipc-client";
import { liveRequest } from "./live-client";

it("sends a single authenticated pause request and reads parity outside the legacy prefix", async () => {
  const mock = vi.fn(async (_url: URL, _options: RequestInit) => new Response("{}"));
  vi.stubGlobal("fetch", mock);
  try {
    const url = "http://127.0.0.1:8766";
    const request = liveRequest({ url, token: "fixture-token" }, {} as TransportAdapter);
    await request("pause_all");
    await request("parity", { strategy: "paper" });
    expect(mock.mock.calls.map(([target, options]) => [target.href, options.method])).toEqual([
      [url + "/api/strategies/pause-all", "POST"],
      [url + "/api/strategies/paper/parity", "GET"],
    ]);
    expect(mock.mock.calls[0]?.[1].headers).toEqual({ Authorization: "Bearer fixture-token" });
  } finally {
    vi.unstubAllGlobals();
  }
});
