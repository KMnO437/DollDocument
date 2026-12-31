export const variants = {
  is_secret: {
    big: "大隐藏",
    small: "小隐藏",
    true: "隐藏款",
    false: "非隐藏款",
    "": "待补充",
  },
  is_extra: { true: "额外款", false: "非额外款", "": "待补充" },
  is_carded: { true: "吊卡款", false: "非吊卡款", "": "待补充" },
  is_blind_box: { true: "盲盒款", false: "非盲盒款", "": "待补充" },
} satisfies Record<string, Record<string, string>>;

export type Variant = keyof typeof variants;
type Values = Partial<Record<Variant, boolean | null>> & {
  secret_tier?: "big" | "small" | "";
};

export function variantValue(data: Values, field: Variant) {
  if (field === "is_secret" && data.is_secret && data.secret_tier)
    return data.secret_tier;
  return String(data[field] ?? "");
}

export function variantLabel(data: Values, field: Variant) {
  const labels: Record<string, string> = variants[field];
  return labels[variantValue(data, field)];
}
