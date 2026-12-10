/**
 * HTTP client for the Job Radar public API (read-only vacancy search).
 *
 * Network failures, timeouts and 5xx answers are retried with backoff; a 4xx is
 * never retried, because the same request would fail the same way. Errors carry
 * a kind and, for a bad parameter, its name, so the MCP layer can tell the model
 * exactly what to fix.
 */

export const LEVELS = ["intern", "junior", "middle", "senior", "lead"] as const;
export type Level = (typeof LEVELS)[number];

export interface SearchParams {
  keywords?: string[];
  exclude?: string[];
  categories?: string[];
  remoteOnly?: boolean;
  cities?: string[];
  levels?: Level[];
  salaryMinUsd?: number;
  includeUnknownSalary?: boolean;
  publishedWithinDays?: number;
  limit?: number;
  offset?: number;
}

export interface VacancySummary {
  id: number;
  title: string;
  company: string;
  url: string;
  location: string;
  is_remote: boolean;
  salary: string | null;
  levels: Level[];
  categories: string[];
  published_at: string;
  snippet: string;
}

export interface SearchResult {
  total: number;
  has_more: boolean;
  next_offset: number | null;
  results: VacancySummary[];
}

export interface VacancyDetail extends Omit<VacancySummary, "snippet"> {
  description: string;
  is_active: boolean;
  first_seen_at: string;
}

export interface Meta {
  categories: string[];
  levels: Level[];
  cities: string[];
  max_limit: number;
  max_days: number;
  last_fetched_at: string | null;
}

export type ErrorKind = "bad_request" | "not_found" | "unavailable";

export class JobRadarError extends Error {
  constructor(
    message: string,
    readonly kind: ErrorKind,
    readonly param?: string,
  ) {
    super(message);
    this.name = "JobRadarError";
  }
}

export interface ClientOptions {
  baseUrl: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  retries?: number;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class JobRadarClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly retries: number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(options: ClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.fetchImpl = options.fetch ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.retries = options.retries ?? 2;
    this.sleep = options.sleep ?? defaultSleep;
  }

  search(params: SearchParams = {}): Promise<SearchResult> {
    return this.get<SearchResult>("/api/vacancies/", searchQuery(params));
  }

  vacancy(id: number): Promise<VacancyDetail> {
    return this.get<VacancyDetail>(`/api/vacancies/${id}/`);
  }

  meta(): Promise<Meta> {
    return this.get<Meta>("/api/meta/");
  }

  private async get<T>(path: string, query?: URLSearchParams): Promise<T> {
    const url = `${this.baseUrl}${path}${query && [...query].length ? `?${query}` : ""}`;
    let lastError: JobRadarError | undefined;

    for (let attempt = 0; attempt <= this.retries; attempt++) {
      if (attempt > 0) await this.sleep(300 * 2 ** (attempt - 1));

      let response: Response;
      try {
        response = await this.fetchImpl(url, {
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(this.timeoutMs),
        });
      } catch (err) {
        // AbortSignal.timeout rejects with a DOMException, which is not always an Error.
        const timedOut = (err as { name?: string } | null)?.name === "TimeoutError";
        lastError = new JobRadarError(
          timedOut ? `Job Radar did not answer in ${this.timeoutMs} ms.` : "Job Radar is unreachable.",
          "unavailable",
        );
        continue;
      }

      if (response.status >= 500) {
        lastError = new JobRadarError(`Job Radar answered ${response.status}.`, "unavailable");
        continue;
      }

      const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      if (response.status === 404) {
        throw new JobRadarError(String(body.error ?? "Not found."), "not_found", "id");
      }
      if (!response.ok) {
        throw new JobRadarError(
          String(body.error ?? `Job Radar answered ${response.status}.`),
          "bad_request",
          typeof body.param === "string" ? body.param : undefined,
        );
      }
      return body as T;
    }

    throw lastError ?? new JobRadarError("Job Radar is unreachable.", "unavailable");
  }
}

/** Maps camelCase tool arguments to the API's query parameters. */
export function searchQuery(p: SearchParams): URLSearchParams {
  const q = new URLSearchParams();
  const list = (name: string, values?: string[]) => {
    if (values?.length) q.set(name, values.join(","));
  };
  list("q", p.keywords);
  list("exclude", p.exclude);
  list("category", p.categories);
  list("city", p.cities);
  list("level", p.levels);
  if (p.remoteOnly) q.set("remote", "1");
  if (p.salaryMinUsd) q.set("salary_min", String(p.salaryMinUsd));
  if (p.includeUnknownSalary === false) q.set("salary_unknown", "0");
  if (p.publishedWithinDays) q.set("days", String(p.publishedWithinDays));
  if (p.limit) q.set("limit", String(p.limit));
  if (p.offset) q.set("offset", String(p.offset));
  return q;
}
