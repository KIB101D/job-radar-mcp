/**
 * The MCP server: three read-only tools over Job Radar's vacancy search.
 *
 * Tool results come back twice: as short text for the model to read and quote,
 * and as structuredContent for clients that render data themselves. Failures are
 * returned as tool errors (isError) with a sentence the model can act on, such as
 * which parameter to change, instead of a protocol error that ends the turn.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

import { JobRadarClient, JobRadarError, LEVELS } from "./client.js";
import { formatMeta, formatSearch, formatVacancy } from "./format.js";

export const SERVER_NAME = "job-radar";
export const SERVER_VERSION = "1.0.0";

const keywordList = z.array(z.string().min(1).max(40)).max(15);

const searchInput = {
  keywords: keywordList
    .optional()
    .describe(
      'Words that must appear in the title or description (any one of them). Whole words, case-insensitive: "java" does not match "javascript". Example: ["react", "next.js"].',
    ),
  exclude: keywordList.optional().describe('Words that rule a vacancy out, e.g. ["php", "wordpress"].'),
  categories: z
    .array(z.string())
    .optional()
    .describe('DOU categories, e.g. ["Front End", "Python"]. Call list_filters for the exact names.'),
  remote_only: z.boolean().optional().describe("Only remote vacancies (combined with cities as OR)."),
  cities: z.array(z.string()).optional().describe('Cities as DOU writes them, e.g. ["Київ", "Львів"].'),
  levels: z
    .array(z.enum(LEVELS))
    .optional()
    .describe("Seniority read from the title. Titles without a level always pass."),
  salary_min_usd: z
    .number()
    .int()
    .min(0)
    .max(100_000)
    .optional()
    .describe("Minimum monthly salary in USD. Most DOU vacancies name no salary."),
  include_unknown_salary: z
    .boolean()
    .optional()
    .describe("With salary_min_usd: keep vacancies that name no salary (default true)."),
  published_within_days: z.number().int().min(1).max(60).optional().describe("Only vacancies published in the last N days."),
  limit: z.number().int().min(1).max(50).optional().describe("Results per call, default 10."),
  offset: z.number().int().min(0).optional().describe("For the next page: next_offset from the previous call."),
};

function toolError(err: unknown): CallToolResult {
  let text: string;
  if (err instanceof JobRadarError && err.kind === "bad_request") {
    text = `Job Radar rejected the parameter "${err.param ?? "unknown"}": ${err.message} Fix it and call the tool again.`;
  } else if (err instanceof JobRadarError && err.kind === "not_found") {
    text = `${err.message} Take an id from search_vacancies results.`;
  } else if (err instanceof JobRadarError) {
    text = `${err.message} The search is temporarily unavailable; tell the user and try again later.`;
  } else {
    text = "Unexpected error while calling Job Radar.";
  }
  return { isError: true, content: [{ type: "text", text }] };
}

export function createServer(client: JobRadarClient): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    {
      instructions:
        "Searches active IT vacancies from DOU.ua (the main Ukrainian IT job board), collected every 30 minutes by Job Radar. " +
        "Turn the user's request into filters for search_vacancies; use list_filters when unsure about category names; " +
        "open a vacancy with get_vacancy before judging how well it fits. Always give the user the vacancy links.",
    },
  );

  server.registerTool(
    "search_vacancies",
    {
      title: "Search vacancies",
      description:
        "Search active DOU.ua IT vacancies, newest first. All filters are optional and combine with AND. Returns a page of results with ids, links and short snippets.",
      inputSchema: searchInput,
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => {
      const offset = args.offset ?? 0;
      try {
        const result = await client.search({
          keywords: args.keywords,
          exclude: args.exclude,
          categories: args.categories,
          remoteOnly: args.remote_only,
          cities: args.cities,
          levels: args.levels,
          salaryMinUsd: args.salary_min_usd,
          includeUnknownSalary: args.include_unknown_salary,
          publishedWithinDays: args.published_within_days,
          limit: args.limit ?? 10,
          offset,
        });
        return {
          content: [{ type: "text", text: formatSearch(result, offset) }],
          structuredContent: { ...result },
        };
      } catch (err) {
        return toolError(err);
      }
    },
  );

  server.registerTool(
    "get_vacancy",
    {
      title: "Get vacancy",
      description: "Full description of one vacancy by its id from search_vacancies.",
      inputSchema: { id: z.number().int().positive().describe("Vacancy id from search results.") },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ id }) => {
      try {
        const vacancy = await client.vacancy(id);
        return {
          content: [{ type: "text", text: formatVacancy(vacancy) }],
          structuredContent: { ...vacancy },
        };
      } catch (err) {
        return toolError(err);
      }
    },
  );

  server.registerTool(
    "list_filters",
    {
      title: "List filters",
      description: "Values the search filters accept: DOU category names, levels, common cities, and when vacancies were last fetched.",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async () => {
      try {
        const meta = await client.meta();
        return {
          content: [{ type: "text", text: formatMeta(meta) }],
          structuredContent: { ...meta },
        };
      } catch (err) {
        return toolError(err);
      }
    },
  );

  return server;
}

export function clientFromEnv(env: NodeJS.ProcessEnv = process.env): JobRadarClient {
  return new JobRadarClient({
    baseUrl: env.JOB_RADAR_URL || "https://job-radar-drab-omega.vercel.app",
    timeoutMs: env.JOB_RADAR_TIMEOUT_MS ? Number(env.JOB_RADAR_TIMEOUT_MS) : undefined,
  });
}
