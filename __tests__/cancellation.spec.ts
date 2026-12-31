import { once } from "node:events";
import { createServer as createHttpServer } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { expect, it, vi } from "vitest";
import { callTool } from "../src/sdk";
import { createServer } from "../src/server";

it("rejects an already cancelled SDK call with the caller's reason", async () => {
  const reason = new Error("cancelled by caller");
  await expect(
    callTool("generate_line_chart", {}, AbortSignal.abort(reason)),
  ).rejects.toBe(reason);
});

it.each([
  ["generate_line_chart", [{ time: "2020", value: 1 }]],
  ["generate_pin_map", ["Shanghai"]],
] as const)(
  "cancelling %s closes its pending HTTP request",
  async (name, data) => {
    const renderer = createHttpServer();
    renderer.listen(0, "127.0.0.1");
    await once(renderer, "listening");
    const address = renderer.address();
    if (!address || typeof address === "string") throw new Error("No port");
    vi.stubEnv("VIS_REQUEST_SERVER", `http://127.0.0.1:${address.port}`);
    vi.stubEnv("NO_PROXY", "127.0.0.1");
    const server = createServer();
    const client = new Client({ name: "test", version: "1" });
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    try {
      await server.connect(serverTransport);
      await client.connect(clientTransport);
      const controller = new AbortController();
      const request = once(renderer, "request");
      const pending = client.callTool(
        { name, arguments: { data } },
        undefined,
        { signal: controller.signal },
      );
      const [incoming, response] = await request;
      incoming.resume();
      const closed = once(response, "close", {
        signal: AbortSignal.timeout(1500),
      });
      const next = once(renderer, "request");
      const other = client.callTool({
        name: "generate_line_chart",
        arguments: { data: [{ time: "2021", value: 2 }] },
      });
      const [otherRequest, otherResponse] = await next;
      otherRequest.resume();

      controller.abort();
      await expect(pending).rejects.toBeDefined();
      await closed;
      expect(response.writableEnded).toBe(false);

      otherResponse.setHeader("Content-Type", "application/json");
      otherResponse.end(JSON.stringify({ success: true, resultObj: "ok" }));
      expect((await other).content).toEqual([{ type: "text", text: "ok" }]);
    } finally {
      await client.close();
      await server.close();
      renderer.closeAllConnections();
      renderer.close();
      vi.unstubAllEnvs();
    }
  },
);
