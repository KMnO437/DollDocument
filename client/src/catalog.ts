import { Capacitor, CapacitorHttp } from "@capacitor/core";
import { useQuery } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";

export const kinds = {
  doll: "人偶",
  project: "企划",
  brand: "品牌",
  part: "部件",
};
export type Kind = keyof typeof kinds;
export const symbols = {
  doll: "smile",
  project: "layers",
  brand: "store",
  part: "box",
};
export interface Entry {
  key: string;
  kind: Kind;
  name: string;
  type?: string;
  image?: string;
  parents: string[];
  extra?: boolean | null;
  fields: Record<string, string | string[] | number>;
  sources: Record<string, string>;
  variants?: string[];
}
export interface CommunityTag {
  id: number;
  name: string;
  category: { id: number; name: string };
  supports: number;
  is_recommended: boolean;
}
export interface Detail {
  description?: string;
  related_part_ids?: number[];
  detail_images?: { image_url: string }[];
  tags?: CommunityTag[];
  accounts?: { platform: string; url: string }[];
  established_at?: string;
  favorite_count?: number;
  disclosed_at?: string;
  sale_at?: string;
  is_extra?: boolean | null;
  is_secret?: boolean | null;
  secret_tier?: "big" | "small" | "";
  is_carded?: boolean | null;
  is_blind_box?: boolean | null;
  probability?: string;
  extra_type?: string;
  measurements?: Measurement[];
  spec?: { measurements?: Measurement[] };
}
type Measurement = { metric_code: string; note: string };
interface Index {
  metrics: Record<string, string>;
  items: Entry[];
}
const native = Capacitor.isNativePlatform();
export const serverKey = "dd.native-server";
export const customServer = native && !import.meta.env.VITE_API_ORIGIN;
const origin =
  import.meta.env.VITE_API_ORIGIN?.replace(/\/$/, "") ||
  (customServer ? localStorage.getItem(serverKey) : "") ||
  "";
export const needsServer = customServer && !origin;
export const asset = (path: string) => origin + path;
const prefix = "dd.1." + origin;
function read<T>(key: string): T | undefined {
  try {
    return (
      JSON.parse(localStorage.getItem(prefix + key) || "null") ?? undefined
    );
  } catch {
    return undefined;
  }
}
function save(key: string, data: unknown) {
  try {
    localStorage.setItem(prefix + key, JSON.stringify(data));
  } catch {
    /* Browsing still works when storage is full or unavailable. */
  }
}
export function clearCatalogCache() {
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith(prefix)) continue;
    const suffix = key.slice(prefix.length);
    if (suffix === "index" || /^(brand|project|doll|part)\/\d+$/.test(suffix))
      localStorage.removeItem(key);
  }
}
class Missing extends Error {}
async function get<T>(path: string): Promise<T> {
  if (native && !origin) throw Error("需要配置资料服务地址");
  const url = origin + "/api/v1/" + path + "/";
  const response = native
    ? await CapacitorHttp.get({ url, connectTimeout: 8000, readTimeout: 12000 })
    : await fetch(url, {
        credentials: "omit",
        signal: AbortSignal.timeout(12000),
      });
  if (response.status === 404) throw new Missing("这条资料已下架");
  if (response.status !== 200) throw Error("暂时无法连接资料库");
  const data = "data" in response ? response.data : await response.json();
  if (
    !data ||
    typeof data !== "object" ||
    (path === "catalog" && (!Array.isArray(data.items) || !data.metrics))
  )
    throw Error("无法读取资料");
  return data as T;
}
// Only the public index and explicitly visited public details may enter this cache.
export function useIndex() {
  return useQuery({
    queryKey: ["index"],
    queryFn: async () => {
      const data = await get<Index>("catalog");
      save("index", data);
      return data;
    },
    initialData: () => read<Index>("index"),
    initialDataUpdatedAt: 0,
    // The derived search Map is keyed by Entry identity. Don't reuse an old
    // items array alongside a freshly built Map after publishing a revision.
    structuralSharing: false,
    select: build,
  });
}
export function useDetail(key: string) {
  const [kind, id] = key.split("/");
  return useQuery({
    queryKey: ["entry", key],
    queryFn: async () => {
      try {
        const result = await get<Detail>(kind + "s/" + id);
        save(key, result);
        return result;
      } catch (e) {
        if (e instanceof Missing) save(key, null);
        throw e;
      }
    },
    initialData: () => read<Detail>(key),
    initialDataUpdatedAt: 0,
    retry: false,
  });
}
export function build({ items, metrics }: Index) {
  const map = new Map(items.map((item) => [item.key, item]));
  const resolve = (keys: string[]) => keys.flatMap((key) => map.get(key) ?? []);
  const children = new Map<string, Entry[]>();
  for (const item of items)
    for (const key of item.parents) {
      const list = children.get(key) ?? [];
      list.push(item);
      children.set(key, list);
    }
  const below = (item: Entry) => children.get(item.key) ?? [];
  const ancestors = (item: Entry): Entry[] => {
    const direct = resolve(item.parents);
    return [...new Set([...direct, ...direct.flatMap(ancestors)])];
  };
  const descendants = (item: Entry): Entry[] => {
    const direct = below(item);
    return [...new Set([...direct, ...direct.flatMap(descendants)])];
  };
  const search = new Map(
    items.map((item) => [
      item,
      normalize(
        [
          item.name,
          item.type,
          ...ancestors(item).map((x) => x.name),
          ...Object.values(item.fields).filter((x) => typeof x !== "number"),
        ].join(" "),
      ),
    ]),
  );
  return {
    items,
    metrics,
    map,
    resolve,
    below,
    ancestors,
    descendants,
    search,
  };
}
export type Catalog = ReturnType<typeof build>;
export function normalize(s: string) {
  return s.normalize("NFKC").toLocaleLowerCase().replace(/\s/g, "");
}
export interface Range {
  metric: string;
  min: string;
  max: string;
}
export function find(c: Catalog, kind: string, text: string, r: Range) {
  const words = text.trim().split(/\s+/).map(normalize);
  const results = c.items.filter((item) => {
    if (kind && item.kind !== kind) return false;
    const n = item.fields[r.metric];
    if (
      r.metric &&
      (typeof n !== "number" ||
        (r.min !== "" && n < Number(r.min)) ||
        (r.max !== "" && n > Number(r.max)))
    )
      return false;
    return words.every((w) => c.search.get(item)!.includes(w));
  });
  const score = (item: Entry) =>
    normalize(item.name) === normalize(text)
      ? 0
      : words.every((word) => normalize(item.name).includes(word))
        ? 1
        : 2;
  return text ? results.sort((a, b) => score(a) - score(b)) : results;
}
const stored = {
  recent: read<string[]>("recent") ?? [],
  compare: read<string[]>("compare") ?? [],
};
const listeners = new Set<() => void>();
export function update(k: keyof typeof stored, keys: string[]) {
  stored[k] = [...new Set(keys)].slice(0, k === "recent" ? 40 : 4);
  save(k, stored[k]);
  listeners.forEach((fn) => fn());
}
export function visit(key: string) {
  const keys = [key, ...stored.recent];
  update("recent", keys);
  for (const old of keys.slice(40))
    if (!stored.recent.includes(old)) save(old, null);
}
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export function useKeys(k: keyof typeof stored) {
  return useSyncExternalStore(subscribe, () => stored[k]);
}
