import type { Source } from "./Maintenance";
export type Draft = {
  data: Source["data"];
  summary: string;
  measures: { metric_code: string; mm: string; note: string }[];
  client_id: string;
  error?: string;
};
export type Bundle = {
  base: string;
  target: string;
  rows: Draft[];
  search: string;
  updated: number;
};
export const prefix = (owner: string) => `dd.work.v1:${owner}:`;
export function drafts(owner: string) {
  const list: { key: string; value: Bundle }[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)!;
      if (!key.startsWith(prefix(owner))) continue;
      const value = JSON.parse(localStorage.getItem(key)!);
      if (value?.rows?.length) list.push({ key, value });
    }
  } catch {
    /* Storage can be disabled. The editor reports failed saves. */
  }
  return list.sort((a, b) => b.value.updated - a.value.updated);
}
export function uuid() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  return Array.from(
    bytes,
    (v, i) =>
      ([4, 6, 8, 10].includes(i) ? "-" : "") + v.toString(16).padStart(2, "0"),
  ).join("");
}
export function createDraft(data: Source["data"], summary = ""): Draft {
  return {
    data,
    summary,
    client_id: uuid(),
    measures: (data.measurements ?? []).map(
      ({ metric_code, value_tenth_mm, note }) => ({
        metric_code,
        mm: String(value_tenth_mm / 10),
        note,
      }),
    ),
  };
}
