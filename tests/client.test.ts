import { JobRadarError, searchQuery } from "../src/client";
import { fakeClient, vacancy } from "./fakes";

const page = { total: 1, has_more: false, next_offset: null, results: [vacancy] };

describe("searchQuery", () => {
  it("maps tool arguments to API parameters", () => {
    const q = searchQuery({
      keywords: ["react", "next.js"],
      categories: ["Front End"],
      remoteOnly: true,
      levels: ["junior", "middle"],
      salaryMinUsd: 1500,
      includeUnknownSalary: false,
      publishedWithinDays: 7,
      limit: 10,
      offset: 20,
    });

    expect(Object.fromEntries(q)).toEqual({
      q: "react,next.js",
      category: "Front End",
      remote: "1",
      level: "junior,middle",
      salary_min: "1500",
      salary_unknown: "0",
      days: "7",
      limit: "10",
      offset: "20",
    });
  });

  it("leaves out empty and default values", () => {
    expect([...searchQuery({ keywords: [], remoteOnly: false, includeUnknownSalary: true })]).toEqual([]);
  });
});

describe("JobRadarClient", () => {
  it("calls the API and returns the parsed body", async () => {
    const { client, urls } = fakeClient({ status: 200, body: page });

    await expect(client.search({ keywords: ["react"] })).resolves.toEqual(page);
    expect(urls).toEqual(["https://radar.test/api/vacancies/?q=react"]);
  });

  it("retries network errors and 5xx with backoff", async () => {
    const { client, urls, sleeps } = fakeClient(
      new TypeError("fetch failed"),
      { status: 503, body: {} },
      { status: 200, body: page },
    );

    await expect(client.search()).resolves.toEqual(page);
    expect(urls).toHaveLength(3);
    expect(sleeps).toEqual([300, 600]);
  });

  it("gives up after the retries", async () => {
    const { client, urls } = fakeClient({ status: 502, body: {} }, { status: 502, body: {} }, { status: 502, body: {} });

    await expect(client.search()).rejects.toMatchObject({ kind: "unavailable" });
    expect(urls).toHaveLength(3);
  });

  it("reports a timeout as unavailable", async () => {
    const timeout = new DOMException("The operation timed out.", "TimeoutError");
    const { client } = fakeClient(timeout, timeout, timeout);

    await expect(client.meta()).rejects.toThrow("did not answer");
  });

  it("does not retry a bad parameter and names it", async () => {
    const { client, urls } = fakeClient({ status: 400, body: { error: "Unknown level: guru.", param: "level" } });

    const err = await client.search().catch((e: unknown) => e);

    expect(err).toBeInstanceOf(JobRadarError);
    expect(err).toMatchObject({ kind: "bad_request", param: "level", message: "Unknown level: guru." });
    expect(urls).toHaveLength(1);
  });

  it("maps 404 to not_found", async () => {
    const { client } = fakeClient({ status: 404, body: { error: "Vacancy not found.", param: "id" } });

    await expect(client.vacancy(1)).rejects.toMatchObject({ kind: "not_found" });
  });
});
