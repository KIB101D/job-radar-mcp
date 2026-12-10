import { JobRadarClient } from "../src/client";

export type Reply = { status: number; body: unknown } | Error | DOMException;

/** A fetch that answers from a queue and records requested URLs. */
export function fakeFetch(...replies: Reply[]) {
  const urls: string[] = [];
  const impl = (async (input: string | URL | Request) => {
    urls.push(String(input));
    const reply = replies.shift();
    if (!reply) throw new Error("fakeFetch: no reply queued");
    if (!("status" in reply)) throw reply;
    return new Response(JSON.stringify(reply.body), {
      status: reply.status,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
  return { impl, urls };
}

export function fakeClient(...replies: Reply[]) {
  const fetch = fakeFetch(...replies);
  const sleeps: number[] = [];
  const client = new JobRadarClient({
    baseUrl: "https://radar.test/",
    fetch: fetch.impl,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
  });
  return { client, urls: fetch.urls, sleeps };
}

export const vacancy = {
  id: 7,
  title: "Junior React Developer",
  company: "Acme",
  url: "https://jobs.dou.ua/companies/acme/vacancies/7/",
  location: "Київ",
  is_remote: true,
  salary: "$1500–2000",
  levels: ["junior"],
  categories: ["Front End"],
  published_at: "2026-12-09T10:00:00+00:00",
  snippet: "React, TypeScript, Next.js.",
};
