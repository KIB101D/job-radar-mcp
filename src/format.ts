/**
 * Plain-text renderings of API results for the model. Short and scannable:
 * the model reads these, quotes them to the user and picks ids from them.
 */

import type { Meta, SearchResult, VacancyDetail, VacancySummary } from "./client.js";

function date(iso: string): string {
  return iso.slice(0, 10);
}

function facts(v: Pick<VacancySummary, "is_remote" | "location" | "salary" | "levels" | "published_at">): string {
  // DOU writes remote work into the location ("Київ, віддалено"); say it once.
  const place = v.location
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part && part.toLowerCase() !== "віддалено")
    .join(", ");
  const where = v.is_remote ? (place ? `Remote · ${place}` : "Remote") : place || "Location not given";
  return [
    where,
    v.salary ?? "salary not given",
    v.levels.length ? v.levels.join("/") : null,
    `published ${date(v.published_at)}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function formatSearch(result: SearchResult, offset = 0): string {
  if (result.total === 0) {
    return "No active vacancies match these filters. Try fewer keywords, more categories or a longer period.";
  }
  const from = offset + 1;
  const to = offset + result.results.length;
  const lines = [`Found ${result.total} vacancies, showing ${from}–${to}.`];
  if (result.has_more && result.next_offset !== null) {
    lines.push(`More results: call again with offset=${result.next_offset}.`);
  }
  result.results.forEach((v, i) => {
    lines.push(
      "",
      `${from + i}. ${v.title}${v.company ? ` · ${v.company}` : ""} [id ${v.id}]`,
      `   ${facts(v)}`,
      `   ${v.url}`,
    );
    if (v.snippet) lines.push(`   ${v.snippet}`);
  });
  return lines.join("\n");
}

export function formatVacancy(v: VacancyDetail): string {
  return [
    `${v.title}${v.company ? ` · ${v.company}` : ""} [id ${v.id}]`,
    facts(v),
    `Categories: ${v.categories.join(", ") || "none"}`,
    v.is_active ? "Status: open" : "Status: closed on DOU",
    v.url,
    "",
    v.description || "No description.",
  ].join("\n");
}

export function formatMeta(m: Meta): string {
  return [
    `Categories (use these exact names): ${m.categories.join(", ")}`,
    `Levels: ${m.levels.join(", ")}`,
    `Cities with the most vacancies: ${m.cities.join(", ")}`,
    `Max results per call: ${m.max_limit}; max period: ${m.max_days} days`,
    `Vacancies last fetched from DOU: ${m.last_fetched_at ?? "unknown"}`,
  ].join("\n");
}
