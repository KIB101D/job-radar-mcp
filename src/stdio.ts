#!/usr/bin/env node
/**
 * Local mode: the client (Claude Desktop, Claude Code, Cursor...) starts this
 * process and talks to it over stdin/stdout. stdout belongs to the protocol,
 * so diagnostics go to stderr.
 */

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import { clientFromEnv, createServer } from "./server.js";

async function main() {
  const server = createServer(clientFromEnv());
  await server.connect(new StdioServerTransport());
  console.error("job-radar MCP server running on stdio");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
