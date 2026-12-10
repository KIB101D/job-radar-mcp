# Job Radar MCP

[![CI](https://github.com/KIB101D/job-radar-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/KIB101D/job-radar-mcp/actions/workflows/ci.yml)

An [MCP](https://modelcontextprotocol.io) server that lets an AI assistant (Claude, Cursor, any MCP client) search IT vacancies from [DOU.ua](https://jobs.dou.ua) through [Job Radar](https://github.com/KIB101D/job-radar).

Ask in plain words, and the model turns the request into filters, calls the tools and answers with links:

> **You:** Find remote junior or middle React vacancies from the last week, nothing with PHP.
>
> **Claude:** calls `search_vacancies` with `keywords: ["react"], remote_only: true, levels: ["junior", "middle"], exclude: ["php"], published_within_days: 7`, then `get_vacancy` for the best matches, and replies with a short list and links.

<p align="center">
  <img src="docs/demo.gif" alt="Claude Desktop searching DOU vacancies through the job-radar MCP server" width="720">
</p>

Stack: TypeScript, Node.js, `@modelcontextprotocol/sdk`, zod, Jest.

## Tools

| Tool | What it does |
| --- | --- |
| `search_vacancies` | Keywords (whole words, so "java" never matches "javascript"), excluded words, DOU categories, remote or cities, level, minimum salary in USD, freshness, pagination |
| `get_vacancy` | Full description of one vacancy by id |
| `list_filters` | Exact category names, levels, common cities and when vacancies were last fetched |

All three are read-only (`readOnlyHint`). Each result comes back twice: as short text for the model to read and quote, and as `structuredContent` for clients that render data themselves.

## How it fits together

```mermaid
flowchart LR
    U((User)) --> A[Claude / Cursor / any MCP client]
    A -- "stdio or Streamable HTTP" --> M[job-radar-mcp<br/>3 tools]
    M -- "GET /api/vacancies/" --> J[Job Radar<br/>Django on Vercel]
    J --> DB[(Neon Postgres)]
    G[GitHub Actions<br/>every 30 min] -- DOU RSS --> DB
```

The server holds no data and no secrets. It calls Job Radar's public read-only API, which reuses the same matching code as the Job Radar website and Telegram bot, so the assistant gets exactly what the same filters show on the site.

## Decisions worth explaining

- **Errors the model can act on.** A failure is returned as a tool result with `isError: true` and a sentence, not as a protocol error that ends the turn. A bad filter names the parameter ("Job Radar rejected the parameter `category`: Unknown category: Cobol. Fix it and call the tool again."), so the model corrects itself; an outage tells it to inform the user instead of retrying forever.
- **Validation at both ends.** zod schemas reject malformed arguments before any HTTP call, with descriptions that double as instructions for the model; the API validates again and answers `400` with the parameter name.
- **Retries only where they can help.** Network errors, timeouts (10 s by default) and 5xx are retried with backoff (300 ms, 600 ms); a 4xx never is, because the same request would fail the same way.
- **Stateless HTTP mode.** Every request to `POST /mcp` gets a fresh server and transport. With read-only tools there is no session state to keep, so the server can run on serverless hosting and scale without sticky sessions.
- **Text for the model, data for the client.** The text form is short and scannable (title, company, id, remote/city, salary, level, date, link, one-line snippet), which keeps tokens down and makes the model quote links instead of inventing them.

## Use it

Requires Node.js 20+.

### Claude Desktop

Add to `claude_desktop_config.json` (Settings → Developer → Edit Config) and restart Claude:

```json
{
  "mcpServers": {
    "job-radar": {
      "command": "npx",
      "args": ["-y", "github:KIB101D/job-radar-mcp"]
    }
  }
}
```

### Claude Code

```bash
claude mcp add job-radar -- npx -y github:KIB101D/job-radar-mcp
```

### From a local clone

```bash
git clone https://github.com/KIB101D/job-radar-mcp.git
cd job-radar-mcp
npm ci            # also builds into dist/
npm run inspect   # opens the MCP Inspector to try the tools by hand
```

Then point the client at `node /absolute/path/to/job-radar-mcp/dist/stdio.js`.

### Remote (Streamable HTTP)

```bash
PORT=3000 npm run start:http   # MCP endpoint: POST http://localhost:3000/mcp, health: /healthz
```

### Settings

| Variable | Default | |
| --- | --- | --- |
| `JOB_RADAR_URL` | `https://job-radar-drab-omega.vercel.app` | Job Radar instance to query, e.g. `http://localhost:8000` for a local one |
| `JOB_RADAR_TIMEOUT_MS` | `10000` | Timeout of one API call |
| `PORT` | `3000` | HTTP mode only |

## Tests

```bash
npm test
```

Jest covers the argument-to-query mapping, retries and backoff, timeouts, error mapping, and the tools end to end through an in-memory MCP client (listing tools, rendering results, invalid arguments rejected before any HTTP call, API errors turned into actionable tool errors). The HTTP API itself is tested in Job Radar (`tests/test_api.py`). CI runs type checking, tests and the build on every push.

## Project layout

```
src/client.ts   Job Radar API client: query mapping, timeouts, retries, typed errors
src/server.ts   MCP server: the three tools, their schemas and error handling
src/format.ts   text renderings of results for the model
src/stdio.ts    local mode (the client starts the process)
src/http.ts     remote mode (Streamable HTTP, stateless)
tests/          Jest suite with a fake fetch and an in-memory MCP client
```
