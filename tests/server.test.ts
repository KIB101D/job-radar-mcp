import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import type { JobRadarClient } from "../src/client";
import { createServer } from "../src/server";
import { fakeClient, type Reply, vacancy } from "./fakes";

async function connect(radar: JobRadarClient) {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer(radar).connect(serverSide);
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(clientSide);
  return client;
}

async function call(name: string, args: Record<string, unknown>, ...replies: Reply[]) {
  const radar = fakeClient(...replies);
  const client = await connect(radar.client);
  const result = await client.callTool({ name, arguments: args });
  await client.close();
  const text = (result.content as { type: string; text: string }[])[0].text;
  return { result, text, urls: radar.urls };
}

describe("MCP server", () => {
  it("lists three read-only tools", async () => {
    const client = await connect(fakeClient().client);

    const { tools } = await client.listTools();

    expect(tools.map((t) => t.name).sort()).toEqual(["get_vacancy", "list_filters", "search_vacancies"]);
    expect(tools.every((t) => t.annotations?.readOnlyHint)).toBe(true);
    await client.close();
  });

  it("search_vacancies passes filters through and renders results", async () => {
    const { result, text, urls } = await call(
      "search_vacancies",
      { keywords: ["react"], remote_only: true, levels: ["junior"] },
      { status: 200, body: { total: 12, has_more: true, next_offset: 10, results: [vacancy] } },
    );

    expect(urls[0]).toBe("https://radar.test/api/vacancies/?q=react&level=junior&remote=1&limit=10");
    expect(text).toContain("Found 12 vacancies");
    expect(text).toContain("offset=10");
    expect(text).toContain("Junior React Developer · Acme [id 7]");
    expect(text).toContain("Remote · Київ · $1500–2000 · junior · published 2026-12-09");
    expect(result.structuredContent).toMatchObject({ total: 12 });
    expect(result.isError).toBeFalsy();
  });

  it("rejects invalid arguments before calling the API", async () => {
    const { result, urls } = await call("search_vacancies", { levels: ["guru"] });

    expect(result.isError).toBe(true);
    expect(urls).toHaveLength(0);
  });

  it("turns an API 400 into an error the model can act on", async () => {
    const { result, text } = await call(
      "search_vacancies",
      { categories: ["Cobol"] },
      { status: 400, body: { error: "Unknown category: Cobol. See /api/meta/.", param: "category" } },
    );

    expect(result.isError).toBe(true);
    expect(text).toContain('rejected the parameter "category"');
    expect(text).toContain("call the tool again");
  });

  it("says when nothing matched", async () => {
    const { text } = await call(
      "search_vacancies",
      { keywords: ["cobol"] },
      { status: 200, body: { total: 0, has_more: false, next_offset: null, results: [] } },
    );

    expect(text).toContain("No active vacancies match");
  });

  it("get_vacancy returns the full description", async () => {
    const { snippet: _, ...rest } = vacancy;
    const { text } = await call(
      "get_vacancy",
      { id: 7 },
      { status: 200, body: { ...rest, description: "Full text.", is_active: true, first_seen_at: "2026-12-09T10:00:00+00:00" } },
    );

    expect(text).toContain("Status: open");
    expect(text).toContain("Full text.");
  });

  it("reports an unavailable API without failing the protocol", async () => {
    const down = { status: 503, body: {} };
    const { result, text } = await call("list_filters", {}, down, down, down);

    expect(result.isError).toBe(true);
    expect(text).toContain("temporarily unavailable");
  });
});
