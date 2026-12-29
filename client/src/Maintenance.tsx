import { SaveBar } from "./ui/SaveBar";
import { Loading } from "./ui/Loading";
import {
  ChoiceSheet,
  choices as makeChoices,
  type Choice,
} from "./ui/ChoiceSheet";
import { Thumb } from "./Browse";
import { readImage } from "./readImage";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { kinds, type Catalog, type Kind } from "./catalog";
import { Button } from "./ui/button";
import { I, Sheet } from "./ui/elements";
import "./maintenance.css";

type Request = (path: string, body?: unknown) => Promise<any>;
interface Props {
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
const statuses = {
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
type Source = { base: string; data: Fields; choices: Choices };
type TagEdit = Omit<Edit, "kind" | "data"> & {
  kind: "tag";
  data: { name: string; kind: Kind; target: string; category: string };
};
interface Edit {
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
function Load<T>({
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

function Editor({ c, target, request, source }: Props & { source: Source }) {
  const [kind, id] = target.split("/");
  // A later fetch must never advance the revision underneath an open draft.
  const [base] = useState(source.base);
  const { search } = useLocation();
  const [data, setData] = useState(() => {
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
  const [measures, setMeasures] = useState(() =>
    (source.data.measurements ?? []).map(
      ({ metric_code, value_tenth_mm, note }) => ({
        metric_code,
        mm: String(value_tenth_mm / 10),
        note,
      }),
    ),
  );
  const [summary, setSummary] = useState("");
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
  const update = (patch: Partial<Fields>) =>
    setData((current) => ({ ...current, ...patch }));

  async function submit() {
    setBusy("提交中…");
    setError("");
    try {
      const payload = { ...data };
      if (kind !== "brand")
        payload.measurements = measures.map(({ metric_code, mm, note }) => ({
          metric_code,
          value_tenth_mm: Math.round(Number(mm) * 10),
          note,
        }));
      await request("edits/", {
        kind,
        target_id: Number(id),
        base,
        data: payload,
        summary: summary.trim(),
      });
      setSent(true);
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
        {data.name} 已提交，等待审核。
      </p>
    );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) void submit();
      }}
    >
      <fieldset disabled={!!busy}>
        <section className="stack">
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
          <Button type="submit">
            {busy === "提交中…" ? (
              <Loading inline label="提交中" />
            ) : (
              <>
                <I name="send" size={18} />
                提交审核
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

function Difference({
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

function Review({
  edit,
  request,
  done,
  reload,
}: {
  edit: Edit | TagEdit;
  request: Request;
  done: (notice: string) => void;
  reload: () => void;
}) {
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function decide(decision: "approve" | "reject") {
    if (decision === "reject" && !comment.trim()) {
      setError("请填写驳回原因");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await request(`edits/${edit.id}/`, { decision, comment: comment.trim() });
      done(decision === "approve" ? "已通过" : "已驳回");
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <div className="stack">
      <label>
        审核意见
        <textarea
          rows={2}
          maxLength={500}
          value={comment}
          disabled={busy}
          onChange={(e) => setComment(e.target.value)}
        />
      </label>
      {error && (
        <div role="alert">
          {error}
          <Button variant="ghost" onClick={() => reload()}>
            刷新记录
          </Button>
        </div>
      )}
      <div className="edit-actions">
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => decide("reject")}
        >
          驳回
        </Button>
        <Button disabled={busy} onClick={() => decide("approve")}>
          通过
        </Button>
      </div>
    </div>
  );
}

const tabs = { "": "我的记录", "?queue=1": "待审核", "?all=1": "全部记录" };
function Records({ c, request, staff, refreshed }: Props) {
  const [tab, setTab] = useState<keyof typeof tabs>("");
  const [expanded, expand] = useState<number>();
  const [version, setVersion] = useState(0);
  const [notice, setNotice] = useState("");
  function reload(message = "") {
    setNotice(message);
    expand(undefined);
    setVersion((n) => n + 1);
  }
  return (
    <>
      <div className="between">
        <h2>{staff ? "编辑记录" : "我的记录"}</h2>
        <Button variant="ghost" onClick={() => reload()}>
          刷新记录
        </Button>
      </div>
      {staff && (
        <div className="tabs">
          {keys(tabs).map((key) => (
            <button
              key={key}
              aria-pressed={tab === key}
              onClick={() => {
                setTab(key);
                reload();
              }}
            >
              {tabs[key]}
            </button>
          ))}
        </div>
      )}
      {notice && (
        <p className="low" role="status">
          {notice}
        </p>
      )}
      <Load<(Edit | TagEdit)[]>
        key={version}
        path={`edits/${tab}`}
        request={request}
      >
        {(rows) =>
          !rows.length ? (
            <p className="empty">
              {tab === "?queue=1" ? "没有待审核的修改" : "暂无编辑记录"}
            </p>
          ) : (
            rows.map((edit) => {
              const open = expanded === edit.id;
              const kind = edit.kind === "tag" ? edit.data.kind : edit.kind;
              return (
                <article className="edit-record" key={edit.id}>
                  <button
                    className="between"
                    aria-expanded={open}
                    onClick={() => expand(open ? undefined : edit.id)}
                  >
                    <span className="min-w-0">
                      <small>
                        {edit.before?.name ? "编辑" : "新增"}
                        {edit.kind === "tag" ? "标签" : kinds[edit.kind]} ·{" "}
                        {edit.author}
                      </small>
                      <strong>{edit.data.name}</strong>
                      <small>{formatDate(edit.created_at)}</small>
                    </span>
                    <span
                      className={`lineup shrink-0 ${edit.status === "approved" ? "low" : "high"}`}
                    >
                      {statuses[edit.status]}
                      <I name="chevron-right" size={16} />
                    </span>
                  </button>
                  {open && (
                    <div className="stack pb-5">
                      {edit.summary && (
                        <div className="edit-note">
                          <small>修改说明</small>
                          {edit.summary}
                        </div>
                      )}
                      {edit.kind === "tag" ? (
                        <div className="edit-note">
                          <small>
                            {kinds[kind]} · {edit.data.target}
                          </small>
                          {edit.data.category} · #{edit.data.name}
                        </div>
                      ) : (
                        <Load<Source>
                          path={`edits/source/${edit.kind}/${edit.target_id}/`}
                          request={request}
                        >
                          {({ choices }) => (
                            <Difference
                              edit={edit}
                              c={c}
                              choices={choices}
                              request={request}
                            />
                          )}
                        </Load>
                      )}
                      {staff && edit.status === "pending" && (
                        <Review
                          edit={edit}
                          request={request}
                          reload={reload}
                          done={(message) => {
                            reload(message);
                            refreshed();
                          }}
                        />
                      )}
                      {edit.target_id > 0 && (
                        <Button asChild variant="outline">
                          <Link
                            to={`/${edit.status === "approved" ? "entry" : "work"}/${kind}/${edit.target_id}`}
                          >
                            {edit.status === "approved"
                              ? "查看词条"
                              : "打开最新版本"}
                          </Link>
                        </Button>
                      )}
                      {edit.reviewer && (
                        <div className="edit-note">
                          <small>
                            {edit.reviewer}
                            {edit.reviewed_at &&
                              ` · ${formatDate(edit.reviewed_at)}`}
                          </small>
                          {edit.comment}
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })
          )
        }
      </Load>
    </>
  );
}

export function Maintenance(props: Props) {
  return (
    <div className="maintenance">
      {props.target ? (
        <Load<Source>
          path={`edits/source/${props.target}/`}
          request={props.request}
        >
          {(source) => <Editor {...props} source={source} />}
        </Load>
      ) : (
        <Records {...props} />
      )}
    </div>
  );
}
