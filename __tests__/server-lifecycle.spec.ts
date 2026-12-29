import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";
import { createServer } from "../src/server";

describe("MCP server lifecycle", () => {
  it("does not retain process signal listeners for closed server instances", async () => {
    const originalListeners = new Set(process.listeners("SIGINT"));
    try {
      // Streamable HTTP creates and closes a fresh server for each request.
      // Use linked transports to exercise the MCP lifecycle without network I/O.
      for (let i = 0; i < 5; i++) {
        const server = createServer();
        const client = new Client({
          name: "lifecycle-client",
          version: "1.0.0",
        });
        const [clientTransport, serverTransport] =
          InMemoryTransport.createLinkedPair();
        try {
          await server.connect(serverTransport);
          await client.connect(clientTransport);
          expect((await client.listTools()).tools.length).toBeGreaterThan(0);
        } finally {
          await client.close();
          await server.close();
        }
      }
      expect(process.listeners("SIGINT")).toEqual([...originalListeners]);
    } finally {
      // Isolate other tests even when run against a leaking implementation.
      for (const listener of process.listeners("SIGINT")) {
        if (!originalListeners.has(listener)) {
          process.removeListener("SIGINT", listener);
        }
      }
    }
  });
});
