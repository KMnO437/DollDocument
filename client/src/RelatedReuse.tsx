import { useState } from "react";
import { kinds, normalize, type Catalog, type Entry } from "./catalog";
import { relationContext } from "./relations";
import { Thumb } from "./Browse";
import type { Source } from "./Maintenance";
import { createDraft, type Draft } from "./workDraft";
import { capture, shared, type Patch, type ReuseKind } from "./workReuse";
import { ChoiceSheet } from "./ui/ChoiceSheet";
import { Button } from "./ui/button";
import { I } from "./ui/elements";

// Use the in-progress links, not the old catalog links that the editor may have removed.
export function relatedSources(
  c: Catalog,
  kind: ReuseKind,
  target: string,
  data: Draft["data"],
) {
  const found = new Set<Entry>();
  function add(key: string) {
    const item = c.map.get(key);
    if (item && item.name !== "标签未定义") found.add(item);
    return item;
  }
  if (kind === "part") {
    for (const id of data.dolls) add(`doll/${id}`);
    for (const id of data.projects) add(`project/${id}`);
    for (const doll of [...found])
      if (doll.kind === "doll")
        for (const key of doll.parents)
          if (key.startsWith("project/")) add(key);
  } else {
    if (kind === "doll" && data.project) add(`project/${data.project}`);
    for (const id of data.parts) add(`part/${id}`);
    if (kind === "project") {
      const project = c.map.get(target);
      for (const doll of project ? c.below(project) : [])
        if (doll.kind === "doll") {
          found.add(doll);
          for (const part of c.below(doll))
            if (part.kind === "part") add(part.key);
        }
    }
  }
  return [...found].map((item) => ({
    value: item.key,
    label: item.name,
    ...relationContext(c, item),
    detail: [kinds[item.kind], item.type].filter(Boolean).join(" · "),
    image: <Thumb item={item} />,
    search: normalize(kinds[item.kind] + " " + c.search.get(item)),
  }));
}

type Params = {
  kind: ReuseKind;
  row: Draft;
  source: Source;
  c: Catalog;
  labels: Record<string, string>;
  status: Record<string, string>;
  apply: (patch: Patch) => void;
};
export function RelatedPreview({
  kind,
  row,
  source,
  c,
  labels,
  status,
  apply,
}: Params) {
  const [onlyEmpty, protect] = useState(true);
  const [from] = useState(() => createDraft(source.data));
  const patch = capture(kind, from, Object.keys(shared));
  const fields = Object.entries(patch.data).filter(
    ([key]) => key !== "extra_params",
  );
  const measures = patch.measures ?? [];
  const extras = patch.data.extra_params ?? [];
  const choices = fields.map(([key, value]) => {
    const old = row.data[key as keyof Draft["data"]];
    const present = Array.isArray(old) ? old.length > 0 : old !== "pending";
    const detail = Array.isArray(value)
      ? value
          .map(
            (id) =>
              source.choices[key]?.find((opt) => opt.id === id)?.name ??
              `#${id}`,
          )
          .join("、")
      : (status[String(value)] ?? String(value));
    return { value: key, label: labels[key], detail, present };
  });
  for (const m of measures)
    choices.push({
      value: "metric:" + m.metric_code,
      label: c.metrics[m.metric_code] ?? m.metric_code,
      detail: `${m.mm} mm${m.note ? " · " + m.note : ""}`,
      present: row.measures.some((old) => old.metric_code === m.metric_code),
    });
  extras.forEach(({ label, value }, i) =>
    choices.push({
      value: "extra:" + i,
      label,
      detail: value,
      present: row.data.extra_params.some((old) => old.label === label),
    }),
  );
  const [selected, select] = useState(() => choices.map((o) => o.value));
  const available = choices.filter((o) => !onlyEmpty || !o.present);
  const picked = available.filter((o) => selected.includes(o.value));
  if (!choices.length)
    return <small>这条资料还没有直接填写的规格、尺寸或其他参数。</small>;
  function confirm() {
    const include = (key: string) => picked.some((o) => o.value === key);
    const changes: Patch = {
      data: Object.fromEntries(fields.filter(([key]) => include(key))),
    };
    // Replace only selected metric codes / parameter names, preserving unrelated entries.
    const metrics = measures.filter((m) => include("metric:" + m.metric_code));
    if (metrics.length)
      changes.measures = [
        ...row.measures.filter(
          (old) => !metrics.some((m) => m.metric_code === old.metric_code),
        ),
        ...metrics,
      ];
    const params = extras.filter((_, i) => include("extra:" + i));
    if (params.length)
      changes.data.extra_params = [
        ...row.data.extra_params.filter(
          (old) => !params.some((p) => p.label === old.label),
        ),
        ...params,
      ];
    apply(changes);
  }
  return (
    <>
      <button
        type="button"
        className="reuse-toggle"
        role="checkbox"
        aria-checked={onlyEmpty}
        onClick={() => protect(!onlyEmpty)}
      >
        <span>{onlyEmpty && <I name="check" size={15} />}</span>仅填补空白
      </button>
      {available.length ? (
        <ChoiceSheet
          multiple
          bulkActions
          label="套用字段"
          triggerText={`套用字段 · ${picked.length}/${available.length}`}
          options={available}
          value={picked.map((o) => o.value)}
          onChange={(ids) =>
            select([
              ...ids,
              ...choices
                .filter(
                  (o) => !available.includes(o) && selected.includes(o.value),
                )
                .map((o) => o.value),
            ])
          }
        />
      ) : (
        <small>对应字段已填写。取消「仅填补空白」后可选择覆盖。</small>
      )}
      {!!picked.length && (
        <dl className="related-preview">
          {picked.map((o) => (
            <div key={o.value}>
              <dt>{o.label}</dt>
              <dd>
                {o.detail}
                {o.present && <small>覆盖已有值</small>}
              </dd>
            </div>
          ))}
        </dl>
      )}
      <Button type="button" disabled={!picked.length} onClick={confirm}>
        应用 {picked.length} 项
      </Button>
    </>
  );
}
