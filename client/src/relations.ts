import type { Catalog, Entry } from "./catalog";

export const relationKinds = {
  projects: "project",
  dolls: "doll",
  parts: "part",
  related_part_ids: "part",
} as const;

// Group by stable parent IDs. Same-named projects need not be the same project.
export function relationContext(c: Catalog, item: Entry) {
  const parents = c.ancestors(item).filter((p) => p.name !== "标签未定义");
  const brands = parents.filter((p) => p.kind === "brand");
  const projects = parents.filter((p) => p.kind === "project");
  const dolls = parents.filter((p) => p.kind === "doll");
  const names = (entries: Entry[], unit: string) =>
    entries.length > 2
      ? `${entries[0].name} 等 ${entries.length} 个${unit}`
      : entries.map((p) => p.name).join("、");
  const context = [...brands, ...projects];
  const label = [names(brands, "品牌"), names(projects, "企划")]
    .filter(Boolean)
    .join(" / ");
  const type = item.kind === "part" ? item.type : undefined;
  const group = label || type || "";
  return {
    group,
    groupKey: context.length
      ? context
          .map((p) => p.key)
          .sort()
          .join("|")
      : group,
    detail: [label && type, dolls.length ? `${dolls.length} 个人偶` : undefined]
      .filter(Boolean)
      .join(" · "),
    brands: brands.map((p) => p.key),
  };
}

export function grouped<T extends { group?: string; groupKey?: string }>(
  items: T[],
) {
  const groups = new Map<string, { key: string; title: string; items: T[] }>();
  for (const item of items) {
    const key = item.groupKey ?? item.group ?? "";
    let group = groups.get(key);
    if (!group) {
      group = { key, title: item.group ?? "", items: [] };
      groups.set(key, group);
    }
    group.items.push(item);
  }
  return [...groups.values()];
}
