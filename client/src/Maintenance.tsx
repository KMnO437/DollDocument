import {
  variants,
  variantValue,
  variantLabel,
  type Variant,
} from "./dollVariants";
import {
  BatchTools,
  Prefill,
  QuickTools,
  UndoNotice,
  useTemplates,
} from "./ReuseTools";
import { createPortal } from "react-dom";
import { relationContext, relationKinds } from "./relations";
import {
  RelationList,
  RelationPreview,
  relationOption,
} from "./RelationPreview";
import { RelatedPreview, relatedSources } from "./RelatedReuse";
import { BatchStrip } from "./BatchStrip";
import {
  applyPatch,
  capture,
  groups,
  type Patch,
  type ReuseKind,
} from "./workReuse";
import { createDraft, uuid, drafts, prefix, type Draft } from "./workDraft";
import { SaveBar } from "./ui/SaveBar";
import { Loading } from "./ui/Loading";
import {
  ChoiceSheet,
  choices as makeChoices,
  type Choice,
} from "./ui/ChoiceSheet";
import { Thumb } from "./Browse";
import { Capacitor } from "@capacitor/core";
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
  draftSlot?: HTMLSpanElement | null;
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
  secret_tier: "隐藏款类型",
  is_carded: "吊卡",
  is_blind_box: "盲盒款",
  probability: "概率",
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
    is_extra: boolean | null;
    extra_type: string;
    is_secret: boolean | null;
    secret_tier: "big" | "small" | "";
    is_carded: boolean | null;
    is_blind_box: boolean | null;
    probability: string;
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
  file,
}: {
  id: number;
  title: string;
  request: Request;
  file?: File;
}) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!file) return;
    const src = URL.createObjectURL(file);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [file]);
  function show({ src }: { src: string }) {
    return (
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
    );
  }
  if (file) return url ? show({ src: url }) : <Loading inline />;
  return (
    <Load<{ src: string }>
      key={id}
      path={`edits/images/${id}/`}
      request={request}
    >
      {show}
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

function RelatedPicker({
  kind,
  row,
  c,
  request,
  target,
  apply,
  close,
}: Pick<Props, "c" | "request" | "target"> & {
  kind: ReuseKind;
  row: Draft;
  apply: (patch: Patch, name: string) => void;
  close: () => void;
}) {
  const options = relatedSources(c, kind, target, row.data);
  const [key, choose] = useState("");
  const selected = options.find((o) => o.value === key);
  if (!options.length)
    return (
      <p className="empty">
        {kind === "part"
          ? "请先关联人偶或企划"
          : kind === "doll"
            ? "请先关联企划或部件"
            : "还没有关联的人偶或部件"}
      </p>
    );
  return (
    <div className="maintenance stack related-picker">
      <ChoiceSheet
        label="资料来源"
        placeholder="选择关联词条"
        value={key}
        options={options}
        onChange={choose}
      />
      {selected && (
        <Load<Source> key={key} path={`edits/source/${key}/`} request={request}>
          {(source) => (
            <RelatedPreview
              {...{ source, kind, c, row, labels }}
              status={specStatus}
              apply={(patch) => {
                apply(patch, selected.label);
                close();
              }}
            />
          )}
        </Load>
      )}
    </div>
  );
}

function Editor({
  draftSlot,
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
    if (saved)
      return saved.rows.map((r) => ({ ...r, data: { ...blank, ...r.data } }));
    const data = { ...blank };
    if (resume) {
      for (const field of keys(resume.data)) {
        if (
          field === "secret_tier" || field === "is_secret"
            ? variantValue(resume.data, "is_secret") !==
              variantValue(resume.before ?? {}, "is_secret")
            : JSON.stringify(resume.data[field]) !==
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
  const countLabel = batch ? ` (${rows.length})` : "";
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
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!dirty || sent) return;
    // Persist immediately; only the indicator has a short minimum display time.
    setSaving(true);
    const timer = window.setTimeout(() => setSaving(false), 450);
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify({ rows, base, target, search, updated: Date.now() }),
      );
      warn("");
    } catch {
      warn("本地草稿保存失败，请检查存储空间");
    }
    return () => window.clearTimeout(timer);
  }, [rows, dirty, storageKey, base, target, search, sent]);
  const store = useTemplates(owner, kind);
  const reusable = kind === "part" || kind === "doll" || kind === "project";
  const [notice, notify] = useState<{
    label: string;
    before?: Draft[];
    after: Draft[];
  }>();
  function apply(
    patch: Patch,
    label: string,
    targets = [current],
    onlyEmpty = false,
  ) {
    if (!reusable) return;
    try {
      const ids = new Set(targets);
      const after = rows.map((r, i) =>
        ids.has(i) ? applyPatch(kind, r, patch, onlyEmpty, choices) : r,
      );
      const count = after.filter((r, i) => r !== rows[i]).length;
      if (!count) {
        notify({ label: "没有需要修改的资料", after: rows });
        return;
      }
      mark(true);
      setRows(after);
      notify({
        label: label + (batch ? " · " + count + " 条" : ""),
        before: rows,
        after,
      });
    } catch (e) {
      notify({ label: (e as Error).message, after: rows });
    }
  }
  function changed(key: keyof Fields) {
    const before = notice?.before?.[current];
    return before &&
      notice?.after === rows &&
      JSON.stringify(before.data[key]) !== JSON.stringify(data[key])
      ? "reuse-changed"
      : "";
  }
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
  const [prefill, selectPrefill] = useState<string[]>(() =>
    reusable ? Object.keys(groups[kind]) : [],
  );
  function clone(
    name: string,
    image: number | null = null,
    duplicate = false,
  ): Draft {
    if (reusable && !duplicate) {
      const fresh = createDraft({ ...source.data, name, image }, summary);
      return applyPatch(
        kind,
        fresh,
        capture(kind, row, prefill),
        false,
        choices,
      );
    }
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
      rows.length === 1 &&
      !data.name &&
      !data.image &&
      !data.detail_images?.length &&
      items[0].data.name
        ? []
        : rows;
    setRows([...keep, ...items]);
    focus(keep.length);
  }
  const localFiles = useRef(new Map<number, File>());
  async function uploadImage(file: File): Promise<number> {
    if (file.size > 10 * 1024 * 1024) throw Error("请选择 10 MB 以内的图片");
    const form = new FormData();
    form.append("image", file);
    const { id } = await request(
      "edits/images/",
      Capacitor.isNativePlatform() ? { content: await readImage(file) } : form,
    );
    localFiles.current.set(id, file);
    return id;
  }
  async function upload(files: File[]) {
    if (!files.length) return;
    setError("");
    const errors: string[] = [];
    const items: Draft[] = [];
    let next = 0,
      done = 0;
    setBusy(`上传中 0/${files.length}`);
    async function worker() {
      while (next < files.length) {
        const index = next++;
        const file = files[index];
        try {
          const id = await uploadImage(file);
          items[index] = clone(file.name.replace(/\.[^.]+$/, ""), id);
        } catch (e) {
          errors[index] = file.name + "：" + (e as Error).message;
        }
        setBusy(`上传中 ${++done}/${files.length}`);
      }
    }
    await Promise.all(
      Array.from({ length: Math.min(3, files.length) }, worker),
    );
    add(items.filter(Boolean));
    setBusy("");
    setError(errors.filter(Boolean).join("；"));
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
    notify(undefined);
    setBusy(approve ? "提交并通过" : "提交审核");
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
  function flag(field: Variant) {
    return (
      <label>
        {labels[field]}
        <ChoiceSheet
          triggerClass={
            changed(field) ||
            (field === "is_secret" ? changed("secret_tier") : "")
          }
          label={labels[field]}
          value={variantValue(data, field)}
          options={makeChoices(variants[field])}
          onChange={(v) => {
            const tier = v === "big" || v === "small" ? v : "";
            const value = v ? v !== "false" : null;
            if (field === "is_secret")
              update({ is_secret: value, secret_tier: tier });
            else if (field === "is_blind_box")
              update({
                is_blind_box: value,
                probability: value ? data.probability : "",
              });
            else if (field === "is_extra")
              update({
                is_extra: value,
                extra_type: value ? data.extra_type : "",
              });
            else update({ [field]: value });
          }}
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
      return {
        value: String(id),
        label: item.name,
        ...relationContext(c, item),
        image: <Thumb item={item} />,
        search: c.search.get(item),
        type: item.type,
      };
    });
    if (multi)
      for (const id of selected)
        if (!list.some((item) => item.id === id))
          rows.push({ value: String(id), label: "#" + id });
    const common = {
      triggerClass: changed(field),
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
    if (multi) {
      if (!rows.length) return null;
      const multiProps = {
        ...common,
        multiple: true as const,
        value: selected.map(String),
        onChange: (ids: string[]) => update({ [field]: ids.map(Number) }),
      };
      const map = new Map(rows.map((o) => [o.value, o]));
      const items = selected.map((id) => map.get(String(id))!);
      const label = labels[field];
      if (field in terms)
        return (
          <div className="edit-choice" key={field}>
            <label>
              {label}
              <ChoiceSheet
                {...multiProps}
                placeholder="待补充"
                triggerText={
                  items.length
                    ? items[0].label +
                      (items.length > 1 ? " +" + (items.length - 1) : "")
                    : undefined
                }
              />
            </label>
          </div>
        );
      if (!items.length)
        return (
          <div className="edit-choice" key={field}>
            <label>
              {label}
              <ChoiceSheet
                {...multiProps}
                placeholder={field === "tags" ? "选择固定标签" : "添加" + label}
              />
            </label>
          </div>
        );
      return (
        <div
          className="edit-choice compact"
          key={field}
          role="group"
          aria-label={label + "已选"}
        >
          <div className="choice-title">
            <span>{label}</span>
            <ChoiceSheet {...multiProps} />
            {items.length > (entity ? 2 : 3) && (
              <ChoiceSheet
                {...multiProps}
                selectedOnly
                triggerClass="relation-all"
                triggerLabel={"全部" + label}
                triggerText="全部"
              />
            )}
          </div>
          <RelationPreview
            items={items}
            remove={(id) =>
              update({ [field]: selected.filter((n) => String(n) !== id) })
            }
          />
        </div>
      );
    }
    return (
      <div className="edit-choice" key={field}>
        <label>
          {labels[field]}
          {field === "part_type" && " *"}
          <ChoiceSheet
            {...common}
            required={field === "part_type"}
            clearable={field !== "part_type"}
            value={String(selected ?? "")}
            onChange={(v) => update({ [field]: Number(v) || null })}
          />
        </label>
      </div>
    );
  }
  const coverInput = useRef<HTMLInputElement>(null);
  const specs = useRef<HTMLHeadingElement>(null);
  function images(field: "image" | "detail_images") {
    const main = field === "image";
    const ids = main ? (data.image ? [data.image] : []) : data.detail_images;
    const label = labels[field];
    const action = (main && ids.length ? "更换" : "上传") + label;
    const input = (
      <input
        ref={main ? coverInput : undefined}
        hidden={!!(main && ids.length)}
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
            const id = await uploadImage(file);
            if (field === "image") update({ image: id });
            else if (!ids.includes(id)) update({ detail_images: [...ids, id] });
          } catch (e) {
            setUploadError({ field, message: (e as Error).message });
          } finally {
            setBusy("");
          }
        }}
      />
    );
    return (
      <div className={main ? "edit-images edit-cover" : "edit-images"}>
        {ids.map((id, i) => (
          <div className="lineup" key={id}>
            <Preview
              id={id}
              title={label}
              request={request}
              file={localFiles.current.get(id)}
            />
            {main ? (
              <Sheet
                title="编辑主图"
                trigger={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="编辑主图"
                  >
                    {busy === label ? (
                      <Loading inline label="上传中" />
                    ) : (
                      <I name="pencil" size={16} />
                    )}
                  </Button>
                }
              >
                {(close) => (
                  <div className="stack">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        coverInput.current?.click();
                        close();
                      }}
                    >
                      <I name="image-plus" />
                      更换主图
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => {
                        update({ image: null });
                        setUploadError(undefined);
                        close();
                      }}
                    >
                      <I name="trash-2" />
                      移除主图
                    </Button>
                  </div>
                )}
              </Sheet>
            ) : (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`移除${label} ${i + 1}`}
                onClick={() =>
                  update({ detail_images: ids.filter((_, j) => i !== j) })
                }
              >
                <I name="x" size={17} />
              </Button>
            )}
          </div>
        ))}
        {main && ids.length ? (
          input
        ) : (
          <label
            className={
              main ? "edit-upload cover-picker" : "edit-upload outlined"
            }
          >
            {main &&
              (busy === label ? (
                <Loading inline label="上传中" />
              ) : (
                <I name="image-plus" size={24} />
              ))}
            <span>{action}</span>
            {input}
          </label>
        )}
        {!main && busy === label && <Loading inline label="上传中" />}
        {!main && uploadError?.field === field && (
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
      className="entry-editor"
      noValidate={batch}
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) void submit();
      }}
    >
      <fieldset disabled={!!busy}>
        <section className="stack">
          {busy.startsWith("上传中") && <Loading inline label={busy} />}
          {draftSlot &&
            dirty &&
            !saveError &&
            createPortal(
              saving ? (
                <Loading inline label="正在保存草稿" />
              ) : (
                <span role="img" aria-label="草稿已保存">
                  <I name="check" size={19} />
                </span>
              ),
              draftSlot,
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
            <div className={batch ? "batch-panel" : "single-add"}>
              {batch && (
                <BatchStrip
                  rows={rows}
                  current={current}
                  files={localFiles.current}
                  request={request}
                  select={(i) => {
                    focus(i);
                    setUploadError(undefined);
                  }}
                  actions={
                    reusable && (
                      <Sheet
                        title="批量操作"
                        trigger={
                          <Button type="button" variant="ghost">
                            批量操作
                            <I name="chevron-right" size={15} />
                          </Button>
                        }
                      >
                        {(close) => (
                          <BatchTools
                            {...{
                              kind,
                              store,
                              row,
                              rows,
                              current,
                              apply,
                              close,
                            }}
                          />
                        )}
                      </Sheet>
                    )
                  }
                />
              )}
              <div className="batch-actions">
                <Sheet
                  title="批量新增"
                  trigger={
                    <Button type="button" variant="ghost" aria-label="批量新增">
                      <I name="plus" size={16} /> {batch ? "新增" : "批量新增"}
                    </Button>
                  }
                >
                  {(close) => (
                    <div className="stack maintenance">
                      {reusable ? (
                        <Prefill
                          kind={kind}
                          row={row}
                          value={prefill}
                          change={selectPrefill}
                        />
                      ) : (
                        <p>沿用当前条目的资料，不复制名称和图片。</p>
                      )}
                      <label>
                        每行一个名称
                        <textarea
                          rows={5}
                          value={names}
                          onChange={(e) => setNames(e.target.value)}
                        />
                      </label>
                      <Button
                        type="button"
                        disabled={!names.trim()}
                        onClick={() => {
                          try {
                            add(
                              names
                                .split(/\r?\n/)
                                .map((v) => v.trim())
                                .filter(Boolean)
                                .map((name) => clone(name)),
                            );
                            setNames("");
                          } catch (e) {
                            setError((e as Error).message);
                          }
                          close();
                        }}
                      >
                        按名称添加
                      </Button>
                      <label className="edit-upload cover-picker">
                        <I name="image-plus" size={32} />
                        <span>批量上传主图</span>
                        <small>每张主图新建一条，以文件名命名</small>
                        <small>JPG、PNG、WebP · 每张 10 MB 以内</small>
                        <input
                          aria-label="批量上传主图"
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
                {batch && (
                  <>
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => add([clone("", null, true)])}
                    >
                      <I name="copy" size={16} />
                      复制
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => {
                        mark(true);
                        setRows(rows.filter((_, i) => i !== current));
                        focus(Math.max(0, current - 1));
                        setUploadError(undefined);
                      }}
                    >
                      <I name="trash-2" size={16} />
                      移除
                    </Button>
                  </>
                )}
              </div>
            </div>
          )}
          {row.error && <p role="alert">{row.error}</p>}
          {reusable && (
            <QuickTools
              kind={kind}
              row={row}
              store={store}
              apply={(t) => apply(t, "已应用" + t.name)}
            >
              <Sheet
                title="套用关联资料"
                trigger={
                  <button type="button" className="related-apply">
                    <I name="layers" size={15} />
                    套用关联资料
                  </button>
                }
              >
                {(close) => (
                  <RelatedPicker
                    {...{ kind, row, c, request, target, close }}
                    apply={(patch, name) =>
                      apply(patch, "已套用「" + name + "」的资料")
                    }
                  />
                )}
              </Sheet>
            </QuickTools>
          )}
          <div className="between">
            <h2>基础资料</h2>
            {reusable && (
              <button
                className="more spec-jump"
                type="button"
                onClick={() => {
                  specs.current?.focus({ preventScroll: true });
                  specs.current?.scrollIntoView({ block: "start" });
                }}
              >
                编辑规格
                <I name="chevron-right" size={15} />
              </button>
            )}
          </div>
          <div className="entry-identity">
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
          </div>
          {uploadError?.field === "image" && (
            <small role="alert">{uploadError.message}</small>
          )}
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
          {kind === "part" && pick("part_type")}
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
              <h2 className="entry-subgroup">款式信息</h2>
              <div className="edit-grid">
                {flag("is_secret")}
                {flag("is_carded")}
                {flag("is_blind_box")}
                {data.is_blind_box && (
                  <label>
                    概率
                    <input
                      type="text"
                      maxLength={100}
                      className={changed("probability")}
                      placeholder="例如 1/6"
                      value={data.probability}
                      onChange={(e) => update({ probability: e.target.value })}
                    />
                  </label>
                )}
                {flag("is_extra")}
                {(data.is_extra || data.extra_type) && (
                  <label>
                    额外款类型
                    <input
                      maxLength={100}
                      value={data.extra_type}
                      onChange={(e) => update({ extra_type: e.target.value })}
                    />
                  </label>
                )}
              </div>
            </>
          )}
          {kind === "doll" && images("detail_images")}
          {pick("tags")}
        </section>
        {reusable && (
          <section className="stack edit-relations">
            <h2>关联资料</h2>
            {kind === "doll" && pick("project")}
            {kind === "part" && (
              <>
                {pick("projects")}
                {pick("dolls")}
              </>
            )}
            {pick(kind === "part" ? "related_part_ids" : "parts")}
          </section>
        )}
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
            <section className="stack edit-specs">
              <h2 ref={specs} tabIndex={-1}>
                规格
              </h2>
              <div className="edit-grid">
                {keys(states).map((key) => (
                  <label key={key}>
                    {states[key]}
                    <ChoiceSheet
                      triggerClass={changed(key)}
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
        {notice?.after === rows && (
          <UndoNotice
            label={notice.label}
            clear={() => notify(undefined)}
            undo={
              notice.before
                ? () => {
                    setRows(notice.before!);
                    notify(undefined);
                  }
                : undefined
            }
          />
        )}
        <SaveBar error={[saveError, error].filter(Boolean).join("；")}>
          {staff && (
            <Button
              type="button"
              onClick={(e) => {
                if (batch || e.currentTarget.form?.reportValidity())
                  void submit(true);
              }}
              variant="outline"
            >
              {busy === "提交并通过" ? (
                <Loading inline label="提交并通过中" />
              ) : (
                "提交并通过" + countLabel
              )}
            </Button>
          )}
          <Button type="submit">
            {busy === "提交审核" ? (
              <Loading inline label="提交中" />
            ) : (
              <>
                <I name="send" size={18} />
                提交审核{countLabel}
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
    if (field in variants) return variantLabel(values, field as Variant);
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
    if (field in relationKinds && Array.isArray(value)) {
      const kind = relationKinds[field as keyof typeof relationKinds];
      const items = (value as number[]).map((id) => {
        const item = c.map.get(kind + "/" + id);
        return item
          ? relationOption(c, item)
          : { value: String(id), label: "#" + id };
      });
      return (
        <>
          <RelationPreview items={items} />
          {items.length > 2 && (
            <RelationList title={labels[field]} items={items} />
          )}
        </>
      );
    }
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
        if (field === "secret_tier") return null;
        if (
          field === "is_secret"
            ? variantValue(before ?? {}, field) === variantValue(data, field)
            : JSON.stringify(before?.[field]) === JSON.stringify(data[field])
        )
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
