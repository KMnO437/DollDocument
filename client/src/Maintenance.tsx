import { createDraft, uuid, drafts, prefix, type Draft } from "./workDraft";
import { SaveBar } from "./ui/SaveBar";
import { Loading } from "./ui/Loading";
import {
  ChoiceSheet,
  choices as makeChoices,
  type Choice,
} from "./ui/ChoiceSheet";
import { Thumb } from "./Browse";
import { readImage } from "./readImage";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Workbench, ReviewPage } from "./Workbench";
import { useLocation } from "react-router-dom";
import { kinds, type Catalog, type Kind } from "./catalog";
import { Button } from "./ui/button";
import { I, Sheet } from "./ui/elements";
import "./maintenance.css";

type Request = (path: string, body?: unknown) => Promise<any>;
export interface Props {
  owner: string;
  c: Catalog;
  target: string;
  staff: boolean;
  request: Request;
  refreshed: () => void;
}
type Choices = Record<string, { id: number; name: string }[]>;
const states = {
  open_eyes: "开眼",
  rooted_hair: "植发",
  special_body: "特体",
  makeup: "有妆",
  complex_eye_color: "复杂瞳色",
  complex_hair_color: "复杂发色",
};
const terms = {
  body_type: "体型",
  joint: "关节",
  eye_color: "瞳色",
  hair_color: "发色",
  body_material: "主体材质",
  eye_material: "眼珠材质",
  hair_material: "头发材质",
  clothing_material: "服饰材质",
};
const specStatus = {
  pending: "待补充",
  yes: "是",
  no: "否",
  na: "不可用",
  other: "其他",
};
const labels = {
  ...states,
  ...terms,
  name: "名称",
  image: "主图",
  tags: "固定标签",
  established_at: "成立时间",
  accounts: "官方账号",
  brand: "所属品牌",
  disclosed_at: "披露时间",
  sale_at: "开售时间",
  project: "所属企划",
  description: "简介",
  is_extra: "额外款",
  extra_type: "额外款类型",
  is_secret: "隐藏款",
  is_carded: "吊卡",
  detail_images: "详情图",
  projects: "所属企划",
  dolls: "所属人偶",
  parts: "关联部件",
  part_type: "部件类型",
  related_part_ids: "相关版本",
  measurements: "尺寸",
  extra_params: "其他参数",
};
export const statuses = {
  withdrawn: "已撤回",
  pending: "待审核",
  approved: "已通过",
  rejected: "已驳回",
  conflict: "版本冲突",
};
const keys = <T extends object>(obj: T) => Object.keys(obj) as (keyof T)[];
type Measurement = {
  metric_code: string;
  value_tenth_mm: number;
  note: string;
};
type Fields = Record<keyof typeof states, keyof typeof specStatus> &
  Record<keyof typeof terms, number[]> & {
    name: string;
    image: number | null;
    tags: number[];
    established_at: string | null;
    accounts: { platform: string; url: string }[];
    brand: number | null;
    disclosed_at: string | null;
    sale_at: string | null;
    project: number | null;
    description: string;
    is_extra: boolean;
    extra_type: string;
    is_secret: boolean | null;
    is_carded: boolean | null;
    detail_images: number[];
    projects: number[];
    dolls: number[];
    parts: number[];
    part_type: number | null;
    related_part_ids: number[];
    measurements: Measurement[];
    extra_params: { label: string; value: string }[];
  };
export type Source = { base: string; data: Fields; choices: Choices };
type TagEdit = Omit<Edit, "kind" | "data"> & {
  kind: "tag";
  data: { name: string; kind: Kind; target: string; category: string };
};
export type Revision = Edit | TagEdit;
interface Edit {
  mine: boolean;
  id: number;
  kind: Kind;
  target_id: number;
  before: Partial<Fields> | null;
  data: Fields;
  summary: string;
  author: string;
  reviewer: string | null;
  created_at: string;
  reviewed_at: string | null;
  status: keyof typeof statuses;
  comment: string;
}

// Private drafts, previews and reviews stay local to the mounted panel.
export function Load<T>({
  path,
  request,
  children,
}: {
  path: string;
  request: Request;
  children: (data: T) => ReactNode;
}) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let current = true;
    request(path).then(
      (value) => {
        if (current) setData(value);
      },
      (e) => {
        if (current) setError(e.message);
      },
    );
    return () => {
      current = false;
    };
  }, [path, request, attempt]);
  if (error)
    return (
      <button
        type="button"
        className="notice"
        onClick={() => {
          setError("");
          retry(attempt + 1);
        }}
      >
        {error} · 重试
      </button>
    );
  return data === undefined ? <Loading /> : children(data);
}

function options(c: Catalog, choices: Choices, target: string): Choices {
  const entries = (kind: Kind) =>
    c.items
      .filter((item) => item.kind === kind && item.key !== target)
      .map((item) => {
        const id = Number(item.key.split("/")[1]);
        const context = [
          item.type,
          ...c.resolve(item.parents).map((p) => p.name),
        ]
          .filter(Boolean)
          .join(" / ");
        return { id, name: context ? `${item.name} · ${context}` : item.name };
      });
  const parts = entries("part");
  return {
    ...choices,
    brand: entries("brand"),
    project: entries("project"),
    projects: entries("project"),
    dolls: entries("doll"),
    parts,
    related_part_ids: parts,
  };
}

function Preview({
  id,
  title,
  request,
}: {
  id: number;
  title: string;
  request: Request;
}) {
  return (
    <Load<{ src: string }>
      key={id}
      path={`edits/images/${id}/`}
      request={request}
    >
      {({ src }) => (
        <Sheet
          title={title}
          trigger={
            <button
              className="edit-thumb"
              type="button"
              aria-label={`预览${title}`}
            >
              <img src={src} alt={title} />
            </button>
          }
        >
          {() => <img className="full" src={src} alt={title} />}
        </Sheet>
      )}
    </Load>
  );
}

function Rows<T extends object>({
  title,
  items,
  blank,
  change,
  children,
}: {
  title: string;
  items: T[];
  blank: T;
  change: (items: T[]) => void;
  children: (row: T, update: (patch: Partial<T>) => void) => ReactNode;
}) {
  return (
    <section className="stack">
      <div className="between">
        <h2>{title}</h2>
        <Button
          type="button"
          variant="outline"
          onClick={() => change([...items, blank])}
        >
          添加{title}
        </Button>
      </div>
      {items.map((row, i) => (
        <div className="edit-row" key={i}>
          {children(row, (patch) =>
            change(
              items.map((item, j) => (j === i ? { ...row, ...patch } : item)),
            ),
          )}
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label={`移除${title} ${i + 1}`}
            onClick={() => change(items.filter((_, j) => i !== j))}
          >
            <I name="trash-2" size={18} />
          </Button>
        </div>
      ))}
    </section>
  );
}

function localTime(iso: string | null) {
  if (!iso) return "";
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 19);
}

function Editor({
  c,
  target,
  request,
  source,
  staff,
  owner,
  refreshed,
  resume,
}: Props & { source: Source; resume?: Edit }) {
  const [kind, id] = target.split("/");
  const { search } = useLocation();
  const [storageKey] = useState(() => prefix(owner) + target + search);
  const [saved] = useState(
    () => drafts(owner).find((d) => d.key === storageKey)?.value,
  );
  const [base] = useState(saved?.base ?? source.base);
  const [blank] = useState(() => {
    const data = source.data;
    if (id !== "0") return data;
    const from = new URLSearchParams(search).get("from");
    const [entry] = from ? c.resolve([from]) : [];
    if (!entry) return data;
    const lineage = [entry, ...c.ancestors(entry)];
    const idsFor = (type: Kind) =>
      lineage
        .filter((item) => item.kind === type && item.name !== "标签未定义")
        .map((item) => Number(item.key.split("/")[1]));
    const draft = { ...data };
    const brands = idsFor("brand");
    const projects = idsFor("project");
    // A shared part can have multiple lineages. Never guess a single owner.
    if (kind !== "brand" && brands.length === 1) draft.brand = brands[0];
    if (kind === "doll" && projects.length === 1) draft.project = projects[0];
    if (kind === "part") {
      draft.projects = projects;
      draft.dolls = idsFor("doll");
    }
    if (entry.kind === "part") {
      const pk = Number(entry.key.split("/")[1]);
      if (kind === "part") draft.related_part_ids = [pk];
      if (kind === "project" || kind === "doll") draft.parts = [pk];
    }
    return draft;
  });
  // Never restore untouched fields over changes published by another editor.
  const [rows, setRows] = useState<Draft[]>(() => {
    if (saved) return saved.rows;
    const data = { ...blank };
    if (resume) {
      for (const field of keys(resume.data)) {
        if (
          JSON.stringify(resume.data[field]) !==
          JSON.stringify(resume.before?.[field])
        )
          Object.assign(data, { [field]: resume.data[field] });
      }
    }
    return [createDraft(data, resume?.summary)];
  });
  const [current, focus] = useState(0);
  const [names, setNames] = useState("");
  const [dirty, mark] = useState(!!saved);
  const [saveError, warn] = useState("");
  const [receipt, setReceipt] = useState("");
  const row = rows[current];
  const { data, summary, measures } = row;
  const batch = rows.length > 1;
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [sent, setSent] = useState(false);
  const [uploadError, setUploadError] = useState<{
    field: string;
    message: string;
  }>();
  const choices = useMemo(
    () => options(c, source.choices, target),
    [c, source.choices, target],
  );
  useEffect(() => {
    if (!dirty || sent) return;
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify({ rows, base, target, search, updated: Date.now() }),
      );
      warn("");
    } catch {
      warn("本地草稿保存失败，请检查存储空间");
    }
  }, [rows, dirty, storageKey, base, target, search, sent]);
  function patchRow(patch: Partial<Draft>) {
    mark(true);
    setRows((prev) =>
      prev.map((r, i) =>
        i === current
          ? { ...r, ...patch, client_id: uuid(), error: undefined }
          : r,
      ),
    );
  }
  const setMeasures = (measures: Draft["measures"]) => patchRow({ measures });
  const setSummary = (summary: string) => patchRow({ summary });
  const update = (patch: Partial<Fields>) =>
    patchRow({ data: { ...data, ...patch } });
  function clone(name: string, image: number | null = null): Draft {
    return {
      ...createDraft(
        {
          ...data,
          name,
          image,
          ...(kind === "doll" ? { detail_images: [] } : {}),
        },
        summary,
      ),
      measures,
    };
  }
  function add(items: Draft[]) {
    if (!items.length) return;
    mark(true);
    const keep =
      rows.length === 1 && !data.name && !data.image && items[0].data.name
        ? []
        : rows;
    setRows([...keep, ...items]);
    focus(keep.length);
  }
  async function upload(files: File[]) {
    setError("");
    const errors: string[] = [];
    const items: Draft[] = [];
    for (const file of files) {
      setBusy("上传中…");
      try {
        if (file.size > 10 * 1024 * 1024) throw Error("超过 10 MB");
        const { id } = await request("edits/images/", {
          content: await readImage(file),
        });
        items.push(clone(file.name.replace(/\.[^.]+$/, ""), id));
      } catch (e) {
        errors.push(file.name + "：" + (e as Error).message);
      }
    }
    add(items);
    setBusy("");
    setError(errors.join("；"));
  }
  function payload(r: Draft) {
    const data = { ...r.data };
    if (kind !== "brand")
      data.measurements = r.measures.map(({ metric_code, mm, note }) => ({
        metric_code,
        value_tenth_mm: Math.round(Number(mm) * 10),
        note,
      }));
    return {
      kind,
      target_id: Number(id),
      base,
      data,
      summary: r.summary.trim(),
      client_id: r.client_id,
    };
  }
  async function submit(approve = false) {
    if (busy) return;
    setBusy("提交中…");
    setError("");
    const failed: Draft[] = [];
    try {
      if (!batch) await request("edits/", { ...payload(row), approve });
      else
        for (let i = 0; i < rows.length; i += 50) {
          const group = rows.slice(i, i + 50);
          try {
            const { results } = await request("edits/submit-batch/", {
              items: group.map(payload),
              approve,
            });
            group.forEach((r, j) => {
              if (!results[j]?.ok)
                failed.push({ ...r, error: results[j]?.error || "未确认提交" });
            });
          } catch (e) {
            failed.push(
              ...rows
                .slice(i)
                .map((r) => ({ ...r, error: (e as Error).message })),
            );
            break;
          }
        }
      const count = rows.length - failed.length;
      if (approve && count) refreshed();
      if (failed.length) {
        focus(0);
        setRows(failed);
        mark(true);
        setError(
          "已提交 " + count + " 条，剩余 " + failed.length + " 条待处理",
        );
        return;
      }
      setReceipt(
        (batch ? rows.length + " 条资料" : data.name) +
          (approve ? " 已提交并通过。" : " 已提交，等待审核。"),
      );
      setSent(true);
      mark(false);
      try {
        localStorage.removeItem(storageKey);
      } catch {
        warn("请手动清除本地草稿");
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  function date(field: "established_at" | "disclosed_at" | "sale_at") {
    return (
      <label>
        {labels[field]}
        <input
          type="datetime-local"
          step="1"
          value={localTime(data[field])}
          onChange={(e) =>
            update({
              [field]: e.target.value
                ? new Date(e.target.value).toISOString()
                : null,
            })
          }
        />
      </label>
    );
  }
  function flag(field: "is_secret" | "is_carded" | "is_extra") {
    return (
      <label>
        {labels[field]}
        <ChoiceSheet
          label={labels[field]}
          value={String(data[field] ?? "")}
          options={makeChoices({
            ...(field === "is_extra" ? {} : { "": "待补充" }),
            true: "是",
            false: "否",
          })}
          onChange={(v) => update({ [field]: v ? v === "true" : null })}
        />
      </label>
    );
  }
  function pick(
    field:
      | "brand"
      | "project"
      | "part_type"
      | "projects"
      | "dolls"
      | "parts"
      | "related_part_ids"
      | "tags"
      | keyof typeof terms,
  ) {
    const selected = data[field];
    const list = choices[field] ?? [];
    const multi = Array.isArray(selected);
    const entity =
      field === "brand" || field === "project"
        ? field
        : field === "projects"
          ? "project"
          : field === "dolls"
            ? "doll"
            : field === "parts" || field === "related_part_ids"
              ? "part"
              : undefined;
    const rows: Choice[] = list.map(({ id, name }) => {
      const item = entity && c.map.get(entity + "/" + id);
      if (!item) return { value: String(id), label: name };
      const parents = c.ancestors(item);
      return {
        value: String(id),
        label: item.name,
        detail: [item.type, ...parents.map((p) => p.name)]
          .filter(Boolean)
          .join(" · "),
        image: <Thumb item={item} />,
        search: c.search.get(item),
        type: item.type,
        brands: parents.filter((p) => p.kind === "brand").map((p) => p.key),
      };
    });
    if (multi)
      for (const id of selected)
        if (!list.some((item) => item.id === id))
          rows.push({ value: String(id), label: "#" + id });
    const common = {
      label: labels[field],
      options: rows,
      entity,
      brands:
        entity && entity !== "brand"
          ? c.items
              .filter((i) => i.kind === "brand")
              .map((i) => ({
                value: i.key,
                label: i.name,
                image: <Thumb item={i} />,
              }))
          : undefined,
    } as const;
    if (multi && !rows.length) return null;
    return (
      <div className="edit-choice" key={field}>
        <label>
          {labels[field]}
          {field === "part_type" && " *"}
          {multi ? (
            <ChoiceSheet
              multiple
              {...common}
              value={selected.map(String)}
              placeholder={
                field === "tags" ? "选择固定标签" : "添加" + labels[field]
              }
              onChange={(ids: string[]) => update({ [field]: ids.map(Number) })}
            />
          ) : (
            <ChoiceSheet
              {...common}
              required={field === "part_type"}
              clearable={field !== "part_type"}
              value={String(selected ?? "")}
              onChange={(v: string) => update({ [field]: Number(v) || null })}
            />
          )}
        </label>
        {multi &&
          selected.map((id) => {
            const name = list.find((item) => item.id === id)?.name ?? `#${id}`;
            return (
              <button
                type="button"
                className="chip lineup"
                key={id}
                aria-label={`移除${name}`}
                onClick={() =>
                  update({ [field]: selected.filter((n) => n !== id) })
                }
              >
                {name}
                <I name="x" size={16} />
              </button>
            );
          })}
      </div>
    );
  }
  function images(field: "image" | "detail_images") {
    const ids =
      field === "image" ? (data.image ? [data.image] : []) : data.detail_images;
    const label = labels[field];
    const main = field === "image";
    const action = (main && ids.length ? "更换" : "上传") + label;
    return (
      <div className={main ? "edit-images edit-cover" : "edit-images"}>
        {ids.map((id, i) => (
          <div className="lineup" key={id}>
            <Preview id={id} title={label} request={request} />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`移除${label} ${i + 1}`}
              onClick={() =>
                update(
                  field === "image"
                    ? { image: null }
                    : { detail_images: ids.filter((_, j) => i !== j) },
                )
              }
            >
              <I name="x" size={17} />
            </Button>
          </div>
        ))}
        <label
          className={main ? "edit-upload cover-picker" : "edit-upload outlined"}
        >
          {main &&
            (busy === label ? (
              <Loading inline label="上传中" />
            ) : (
              <I name="image-plus" size={ids.length ? 22 : 32} />
            ))}
          <span>{action}</span>
          {main && !ids.length && <small>JPG、PNG、WebP · 10 MB 以内</small>}
          <input
            aria-label={action}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              e.target.value = "";
              setBusy(label);
              setUploadError(undefined);
              try {
                if (file.size > 10 * 1024 * 1024)
                  throw Error("请选择 10 MB 以内的图片");
                const { id } = await request("edits/images/", {
                  content: await readImage(file),
                });
                if (field === "image") update({ image: id });
                else if (!ids.includes(id))
                  update({ detail_images: [...ids, id] });
              } catch (e) {
                setUploadError({ field, message: (e as Error).message });
              } finally {
                setBusy("");
              }
            }}
          />
        </label>
        {!main && busy === label && <Loading inline label="上传中" />}
        {uploadError?.field === field && (
          <small role="alert">{uploadError.message}</small>
        )}
      </div>
    );
  }
  if (sent)
    return (
      <p className="empty edit-receipt" role="status">
        <span>
          <I name="clock-3" size={32} />
        </span>
        {receipt}
        {id === "0" && (
          <Button
            variant="outline"
            onClick={() => {
              setRows([createDraft(blank)]);
              focus(0);
              setSent(false);
            }}
          >
            继续新增
          </Button>
        )}
      </p>
    );
  return (
    <form
      noValidate={batch}
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) void submit();
      }}
    >
      <fieldset disabled={!!busy}>
        <section className="stack">
          {saveError ? (
            <p role="alert">{saveError}</p>
          ) : (
            dirty && <small>草稿已保存在本机</small>
          )}
          {base !== source.base && (
            <p role="alert">词条已更新，请核对最新版后重新编辑。</p>
          )}
          {resume && (
            <div className="edit-note">
              已带入上次修改，请核对后再提交。
              {resume.before?.name && (
                <details open={resume.status === "conflict"}>
                  <summary>与最新资料对比</summary>
                  <Difference
                    edit={{
                      ...resume,
                      before: source.data,
                      data: payload(row).data,
                    }}
                    c={c}
                    choices={source.choices}
                    request={request}
                  />
                </details>
              )}
            </div>
          )}
          {id === "0" && (
            <>
              <div className="between">
                <Sheet
                  title="批量新增"
                  trigger={
                    <Button type="button" variant="outline">
                      批量新增
                    </Button>
                  }
                >
                  {(close) => (
                    <div className="stack maintenance">
                      <p>沿用当前条目的资料，不复制名称和图片。</p>
                      <label>
                        每行一个名称
                        <textarea
                          rows={5}
                          value={names}
                          onChange={(e) => setNames(e.target.value)}
                        />
                      </label>
                      <Button
                        disabled={!names.trim()}
                        onClick={() => {
                          add(
                            names
                              .split(/\r?\n/)
                              .map((v) => v.trim())
                              .filter(Boolean)
                              .map((name) => clone(name)),
                          );
                          setNames("");
                          close();
                        }}
                      >
                        按名称添加
                      </Button>
                      <label>
                        每张主图新建一条
                        <input
                          multiple
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          onChange={(e) => {
                            const files = Array.from(e.target.files ?? []);
                            close();
                            void upload(files);
                          }}
                        />
                      </label>
                    </div>
                  )}
                </Sheet>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => add([clone("")])}
                >
                  复制新增
                </Button>
              </div>
              {batch && (
                <div className="between">
                  <ChoiceSheet
                    label="批量条目"
                    value={String(current)}
                    onChange={(value) => focus(Number(value))}
                    options={rows.map((r, i) => ({
                      value: String(i),
                      label: `${i + 1}/${rows.length} ${r.data.name || "未命名"}`,
                      detail: r.error,
                    }))}
                  />
                  <Button
                    variant="ghost"
                    type="button"
                    onClick={() => {
                      mark(true);
                      setRows(rows.filter((_, i) => i !== current));
                      focus(Math.max(0, current - 1));
                    }}
                  >
                    移除
                  </Button>
                </div>
              )}
            </>
          )}
          {row.error && <p role="alert">{row.error}</p>}
          {images("image")}
          <label>
            名称 *
            <input
              required
              maxLength={200}
              value={data.name}
              onChange={(e) => update({ name: e.target.value })}
            />
          </label>
          {kind === "brand" && date("established_at")}
          {kind === "project" && (
            <>
              {pick("brand")}
              <div className="edit-grid">
                {date("disclosed_at")}
                {date("sale_at")}
              </div>
            </>
          )}
          {(kind === "doll" || kind === "part") && pick("brand")}
          {kind === "part" && (
            <>
              {pick("part_type")}
              {pick("projects")}
              {pick("dolls")}
            </>
          )}
          {kind === "doll" && pick("project")}
          {(kind === "brand" || kind === "doll") && (
            <label>
              {kind === "brand" ? "品牌简介" : "简介"}
              <textarea
                rows={3}
                maxLength={50000}
                value={data.description}
                onChange={(e) => update({ description: e.target.value })}
              />
            </label>
          )}
          {kind === "doll" && (
            <>
              <div className="edit-grid">
                {flag("is_secret")}
                {flag("is_carded")}
                {flag("is_extra")}
                <label>
                  额外款类型
                  <input
                    maxLength={100}
                    value={data.extra_type}
                    onChange={(e) => update({ extra_type: e.target.value })}
                  />
                </label>
              </div>
            </>
          )}
          {kind === "doll" && images("detail_images")}
          {pick("tags")}
          {kind !== "brand" &&
            pick(kind === "part" ? "related_part_ids" : "parts")}
        </section>
        {kind === "brand" ? (
          <Rows
            title="官方账号"
            items={data.accounts}
            blank={{ platform: "", url: "" }}
            change={(accounts) => update({ accounts })}
          >
            {(item, change) => (
              <>
                <label>
                  平台
                  <input
                    required
                    maxLength={60}
                    value={item.platform}
                    onChange={(e) => change({ platform: e.target.value })}
                  />
                </label>
                <label>
                  链接
                  <input
                    required
                    type="url"
                    maxLength={200}
                    value={item.url}
                    onChange={(e) => change({ url: e.target.value })}
                  />
                </label>
              </>
            )}
          </Rows>
        ) : (
          <>
            <Rows
              title="尺寸"
              items={measures}
              blank={{ metric_code: "", mm: "", note: "" }}
              change={setMeasures}
            >
              {(item, change) => (
                <>
                  <label>
                    测量项
                    <ChoiceSheet
                      label="测量项"
                      required
                      value={item.metric_code}
                      options={makeChoices(c.metrics).map((o) => ({
                        ...o,
                        disabled: measures.some(
                          (m) => m !== item && m.metric_code === o.value,
                        ),
                      }))}
                      onChange={(v) => change({ metric_code: v })}
                    />
                  </label>
                  <label>
                    数值 (mm)
                    <input
                      type="number"
                      required
                      inputMode="decimal"
                      step="0.1"
                      min="0"
                      max="214748364.7"
                      value={item.mm}
                      onChange={(e) => change({ mm: e.target.value })}
                    />
                  </label>
                  <label>
                    备注
                    <input
                      maxLength={2000}
                      value={item.note}
                      onChange={(e) => change({ note: e.target.value })}
                    />
                  </label>
                </>
              )}
            </Rows>
            <section>
              <h2>规格</h2>
              <div className="edit-grid">
                {keys(states).map((key) => (
                  <label key={key}>
                    {states[key]}
                    <ChoiceSheet
                      label={states[key]}
                      value={data[key]}
                      options={makeChoices(specStatus)}
                      onChange={(v) => update({ [key]: v })}
                    />
                  </label>
                ))}
                {keys(terms).map(pick)}
              </div>
            </section>
            <Rows
              title="其他参数"
              items={data.extra_params}
              blank={{ label: "", value: "" }}
              change={(extra_params) => update({ extra_params })}
            >
              {(item, change) => (
                <>
                  <label>
                    参数名
                    <input
                      required
                      maxLength={200}
                      value={item.label}
                      onChange={(e) => change({ label: e.target.value })}
                    />
                  </label>
                  <label>
                    参数值
                    <input
                      required
                      maxLength={2000}
                      value={item.value}
                      onChange={(e) => change({ value: e.target.value })}
                    />
                  </label>
                </>
              )}
            </Rows>
          </>
        )}
        <label>
          修改说明
          <textarea
            rows={2}
            maxLength={500}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
          />
        </label>
        <SaveBar error={error}>
          {staff && (
            <Button
              type="button"
              onClick={(e) => {
                if (batch || e.currentTarget.form?.reportValidity())
                  void submit(true);
              }}
              variant="outline"
            >
              提交并通过
            </Button>
          )}
          <Button type="submit">
            {busy === "提交中…" ? (
              <Loading inline label="提交中" />
            ) : (
              <>
                <I name="send" size={18} />
                提交审核{batch ? " (" + rows.length + ")" : ""}
              </>
            )}
          </Button>
        </SaveBar>
      </fieldset>
    </form>
  );
}

function formatDate(value: string) {
  return new Date(value).toLocaleString("zh-CN", { hour12: false });
}

export function Difference({
  edit,
  choices,
  c,
  request,
}: Pick<Props, "c" | "request"> & { edit: Edit; choices: Choices }) {
  const { data, before } = edit;
  const lists = options(c, choices, `${edit.kind}/${edit.target_id}`);
  function render(field: keyof Fields, values: Partial<Fields>) {
    const value = values[field];
    if (
      value == null ||
      value === "" ||
      (Array.isArray(value) && !value.length)
    )
      return "—";
    if (field === "image" || field === "detail_images") {
      const ids = field === "image" ? [values.image!] : values.detail_images!;
      return (
        <div className="edit-images">
          {ids.map((id) => (
            <Preview key={id} id={id} title={labels[field]} request={request} />
          ))}
        </div>
      );
    }
    if (field === "accounts")
      return values.accounts?.map((a) => `${a.platform}：${a.url}`).join("\n");
    if (field === "extra_params")
      return values.extra_params
        ?.map((p) => `${p.label}：${p.value}`)
        .join("\n");
    if (field in states) return specStatus[value as keyof typeof specStatus];
    if (field.endsWith("_at")) return formatDate(String(value));
    if (typeof value === "boolean") return value ? "是" : "否";
    if (typeof value === "string") return value;
    const ids = Array.isArray(value) ? value : [value];
    return ids
      .map(
        (id) =>
          lists[field]?.find((option) => option.id === id)?.name ?? `#${id}`,
      )
      .join("、");
  }
  function line(label: string, oldValue: ReactNode, newValue: ReactNode) {
    return (
      <div className="edit-diff" key={label}>
        <dt>{label}</dt>
        <dd>
          <small>修改前</small>
          {oldValue}
        </dd>
        <dd>
          <small>修改后</small>
          {newValue}
        </dd>
      </div>
    );
  }
  function size(item?: Measurement) {
    return item
      ? `${item.value_tenth_mm / 10} mm${item.note ? ` · ${item.note}` : ""}`
      : "—";
  }
  return (
    <dl>
      {keys(data).map((field) => {
        if (JSON.stringify(before?.[field]) === JSON.stringify(data[field]))
          return null;
        if (field === "measurements")
          return Object.entries(c.metrics).map(([code, name]) => {
            const oldValue = size(
              before?.measurements?.find((m) => m.metric_code === code),
            );
            const newValue = size(
              data.measurements.find((m) => m.metric_code === code),
            );
            return oldValue === newValue
              ? null
              : line(name, oldValue, newValue);
          });
        return line(
          labels[field],
          render(field, before ?? {}),
          render(field, data),
        );
      })}
    </dl>
  );
}

function Resume(props: Props & { source: Source }) {
  const id = new URLSearchParams(useLocation().search).get("resume");
  if (!id || !/^\d+$/.test(id)) return <Editor {...props} />;
  return (
    <Load<Revision> path={"edits/" + id + "/"} request={props.request}>
      {(r) =>
        r.kind !== "tag" &&
        r.mine &&
        props.target === r.kind + "/" + r.target_id ? (
          <Editor {...props} resume={r} />
        ) : (
          <p>无法恢复此提交</p>
        )
      }
    </Load>
  );
}
export function Maintenance(props: Props) {
  return (
    <div className="maintenance">
      {props.target.startsWith("review/") ? (
        <ReviewPage {...props} />
      ) : props.target ? (
        <Load<Source>
          path={`edits/source/${props.target}/`}
          request={props.request}
        >
          {(source) => <Resume {...props} source={source} />}
        </Load>
      ) : (
        <Workbench {...props} />
      )}
    </div>
  );
}
