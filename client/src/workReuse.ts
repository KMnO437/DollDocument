import type { Draft } from "./workDraft";
import { uuid } from "./workDraft";
import type { Source } from "./Maintenance";
import { variantLabel } from "./dollVariants";

type Fields = Draft["data"];
export type ReuseKind = "project" | "doll" | "part";
export type Patch = { data: Partial<Fields>; measures?: Draft["measures"] };
export type Template = Patch & { id: string; name: string };
export const shared = {
  规格属性: [
    "open_eyes",
    "rooted_hair",
    "special_body",
    "makeup",
    "complex_eye_color",
    "complex_hair_color",
    "body_type",
    "joint",
    "eye_color",
    "hair_color",
    "body_material",
    "eye_material",
    "hair_material",
    "clothing_material",
  ],
  尺寸数据: ["measurements"],
  其他参数: ["extra_params"],
} as const;
export const groups: Record<
  ReuseKind,
  Record<string, readonly (keyof Fields)[]>
> = {
  project: {
    所属品牌: ["brand"],
    披露时间: ["disclosed_at"],
    开售时间: ["sale_at"],
    ...shared,
    关联部件: ["parts"],
  },
  doll: {
    款式信息: [
      "is_secret",
      "secret_tier",
      "is_carded",
      "is_extra",
      "extra_type",
      "is_blind_box",
    ],
    盲盒概率: ["probability"],
    所属品牌与企划: ["brand", "project"],
    ...shared,
    关联部件: ["parts"],
    简介: ["description"],
  },
  part: {
    部件类型: ["part_type"],
    所属品牌: ["brand"],
    所属企划: ["projects"],
    所属人偶: ["dolls"],
    ...shared,
    相关版本: ["related_part_ids"],
  },
};
const regular = {
  is_secret: false,
  secret_tier: "",
  is_carded: false,
  is_blind_box: true,
  is_extra: false,
  extra_type: "",
} as const;
export const builtins: Template[] = [
  { id: "regular", name: "常规", data: regular },
  { id: "six", name: "6款企划常规", data: { ...regular, probability: "1/6" } },
  ...(["big", "small"] as const).map((tier) => ({
    id: tier,
    name: tier === "big" ? "大隐藏" : "小隐藏",
    data: { ...regular, is_secret: true, secret_tier: tier },
  })),
  {
    id: "card",
    name: "标准吊卡款",
    data: { ...regular, is_carded: true, is_blind_box: false },
  },
];
const states = new Set([
  "open_eyes",
  "rooted_hair",
  "special_body",
  "makeup",
  "complex_eye_color",
  "complex_hair_color",
]);
function empty(key: string, v: unknown) {
  return (
    v == null ||
    v === "" ||
    (states.has(key) && v === "pending") ||
    (Array.isArray(v) && !v.length)
  );
}
export function capture(
  kind: ReuseKind,
  row: Draft,
  selected: string[],
): Patch {
  const patch: Patch = { data: {} };
  for (const group of selected)
    for (const key of groups[kind][group] ?? []) {
      if (key === "measurements") {
        if (row.measures.length) patch.measures = row.measures;
        continue;
      }
      const v = row.data[key];
      if (!empty(key, v)) Object.assign(patch.data, { [key]: v });
    }
  return patch;
}
export function describe(patch: Patch, kind: ReuseKind) {
  const d = patch.data;
  const parts = ["is_secret", "is_carded", "is_extra", "is_blind_box"] as const;
  const labels = parts
    .filter((k) => d[k] != null)
    .map((k) => variantLabel(d, k));
  if (d.probability) labels.push(d.probability);
  for (const [label, keys] of Object.entries(groups[kind])) {
    if (label === "款式信息" || label === "盲盒概率") continue;
    if (
      keys.some((k) => (k === "measurements" ? patch.measures?.length : k in d))
    )
      labels.push(label);
  }
  return labels.join(" · ");
}
export function applyPatch(
  kind: ReuseKind,
  row: Draft,
  patch: Patch,
  onlyEmpty: boolean,
  choices: Source["choices"],
): Draft {
  const data = { ...row.data };
  // Only keys declared for this entity can be restored from local storage.
  for (const key of Object.values(groups[kind]).flat()) {
    if (key === "measurements" || !(key in patch.data)) continue;
    if (onlyEmpty && !empty(key, data[key])) continue;
    if (
      (key === "secret_tier" &&
        (!data.is_secret || (onlyEmpty && row.data.is_secret != null))) ||
      (key === "extra_type" && !data.is_extra)
    )
      continue;
    const v = patch.data[key];
    if (
      choices[key] &&
      v != null &&
      (Array.isArray(v) ? v : [v]).some(
        (id) => !choices[key].some((o) => o.id === id),
      )
    )
      throw Error("关联资料已不可用，请重新选择");
    Object.assign(data, { [key]: v });
    if (key === "is_secret") data.secret_tier = "";
    if (key === "is_extra") data.extra_type = "";
    if (key === "is_blind_box" && !v) data.probability = "";
    if (key === "probability" && v && !data.is_blind_box) {
      if (onlyEmpty && data.is_blind_box === false) {
        data.probability = "";
        continue;
      }
      data.is_blind_box = true;
    }
  }
  let measures = row.measures;
  if (patch.measures)
    measures = onlyEmpty
      ? [
          ...measures,
          ...patch.measures.filter(
            (m) => !measures.some((old) => old.metric_code === m.metric_code),
          ),
        ]
      : patch.measures;
  if (
    JSON.stringify(data) === JSON.stringify(row.data) &&
    JSON.stringify(measures) === JSON.stringify(row.measures)
  )
    return row;
  return { ...row, data, measures, client_id: uuid(), error: undefined };
}
