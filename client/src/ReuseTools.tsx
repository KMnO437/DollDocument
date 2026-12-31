import { useEffect, useState } from "react";
import { ChoiceSheet } from "./ui/ChoiceSheet";
import { Button } from "./ui/button";
import { I, Sheet } from "./ui/elements";
import { uuid, type Draft } from "./workDraft";
import {
  builtins,
  capture,
  describe,
  groups,
  type Patch,
  type ReuseKind,
  type Template,
} from "./workReuse";
import "./reuse.css";

type Library = { custom: Template[]; pins: string[] };
export function useTemplates(owner: string, kind: string) {
  const key = `dd.templates.v1:${owner}:${kind}`;
  const defaults = kind === "doll" ? builtins : [];
  const [library, set] = useState<Library>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? "null");
      if (Array.isArray(saved?.custom) && Array.isArray(saved.pins))
        return saved;
    } catch {
      /* storage disabled */
    }
    return { custom: [], pins: defaults.slice(0, 2).map((t) => t.id) };
  });
  const [error, report] = useState("");
  function save(next: Library) {
    try {
      localStorage.setItem(key, JSON.stringify(next));
      set(next);
      report("");
      return true;
    } catch {
      report("模板未保存，请检查本机存储空间");
      return false;
    }
  }
  return { ...library, save, error, all: [...library.custom, ...defaults] };
}
type Store = ReturnType<typeof useTemplates>;
function defaultFields(kind: ReuseKind) {
  if (kind === "doll") return ["款式信息", "盲盒概率"];
  if (kind === "project") return ["所属品牌", "规格属性", "尺寸数据"];
  return ["部件类型", "规格属性", "尺寸数据"];
}
type Context = { kind: ReuseKind; row: Draft; store: Store };
export function FieldsPicker({
  kind,
  row,
  value,
  change,
  label = "复用字段",
}: Pick<Context, "kind" | "row"> & {
  value: string[];
  change: (v: string[]) => void;
  label?: string;
}) {
  return (
    <ChoiceSheet
      multiple
      label={label}
      triggerText={label + " · " + value.length + " 项"}
      value={value}
      onChange={change}
      options={Object.keys(groups[kind]).map((group) => {
        const summary = describe(capture(kind, row, [group]), kind);
        return {
          value: group,
          label: group,
          detail:
            group === "款式信息" || group === "盲盒概率" ? summary : undefined,
        };
      })}
    />
  );
}
function Manage({ kind, row, store, close }: Context & { close: () => void }) {
  const { all, custom, pins, save, error } = store;
  const [name, rename] = useState("");
  const [editing, edit] = useState("");
  const [fields, select] = useState(() => defaultFields(kind));
  const patch = capture(kind, row, fields);
  const summary = describe(patch, kind);
  const taken = all.some((t) => t.name === name.trim() && t.id !== editing);
  return (
    <div className="stack maintenance reuse-manage">
      <label>
        模板名称
        <input
          maxLength={30}
          value={name}
          placeholder="例如：八款企划常规"
          onChange={(e) => rename(e.target.value)}
        />
      </label>
      {!editing && (
        <>
          <label>
            包含的资料
            <FieldsPicker
              kind={kind}
              row={row}
              value={fields}
              change={select}
            />
          </label>
          <small>{summary || "所选资料尚未填写"}</small>
        </>
      )}
      {taken && <small role="alert">模板名称已存在</small>}
      <Button
        type="button"
        disabled={!name.trim() || taken || (!editing && !summary)}
        onClick={() => {
          const next = editing
            ? custom.map((t) =>
                t.id === editing ? { ...t, name: name.trim() } : t,
              )
            : [{ ...patch, id: uuid(), name: name.trim() }, ...custom];
          if (save({ custom: next, pins })) {
            rename("");
            edit("");
          }
        }}
      >
        {editing ? "保存名称" : "将当前资料保存为模板"}
      </Button>
      {editing && (
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            edit("");
            rename("");
          }}
        >
          取消重命名
        </Button>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="between">
        <strong>固定到编辑页 · {pins.length}/3</strong>
        <small>仅本机</small>
      </div>
      {all.map((t) => {
        const pinned = pins.includes(t.id),
          mine = custom.includes(t);
        return (
          <div className="reuse-item" key={t.id}>
            <div>
              <strong>{t.name}</strong>
              <small>{describe(t, kind)}</small>
            </div>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label={(pinned ? "取消固定" : "固定") + t.name}
              aria-pressed={pinned}
              disabled={!pinned && pins.length >= 3}
              onClick={() =>
                save({
                  custom,
                  pins: pinned
                    ? pins.filter((id) => id !== t.id)
                    : [...pins, t.id],
                })
              }
            >
              <I name="pin" size={17} />
            </Button>
            {mine && (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={"重命名" + t.name}
                  onClick={(e) => {
                    rename(t.name);
                    edit(t.id);
                    e.currentTarget
                      .closest(".sheet")
                      ?.querySelector("input")
                      ?.focus();
                  }}
                >
                  <I name="pencil" size={16} />
                </Button>
                <Sheet
                  title={"删除模板「" + t.name + "」？"}
                  trigger={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={"删除" + t.name}
                    >
                      <I name="trash-2" size={16} />
                    </Button>
                  }
                >
                  {(dismiss) => (
                    <Button
                      type="button"
                      onClick={() => {
                        if (
                          save({
                            custom: custom.filter((x) => x !== t),
                            pins: pins.filter((id) => id !== t.id),
                          })
                        ) {
                          if (editing === t.id) {
                            edit("");
                            rename("");
                          }
                          dismiss();
                        }
                      }}
                    >
                      确认删除
                    </Button>
                  )}
                </Sheet>
              </>
            )}
          </div>
        );
      })}
      <Button type="button" variant="outline" onClick={close}>
        完成
      </Button>
    </div>
  );
}
function templateOptions(store: Store, kind: ReuseKind) {
  return store.all.map((t) => ({
    label: t.name,
    value: t.id,
    detail: describe(t, kind),
  }));
}
export function QuickTools({
  store,
  kind,
  row,
  apply,
  children,
}: Context & { apply: (patch: Template) => void; children: React.ReactNode }) {
  return (
    <div className="reuse-tools">
      <div className="between">
        <strong>快捷模板</strong>
        <div className="reuse-actions">
          {!!store.all.length && (
            <ChoiceSheet
              label="全部模板"
              placeholder="全部模板"
              value=""
              options={templateOptions(store, kind)}
              onChange={(id) => {
                const t = store.all.find((t) => t.id === id);
                if (t) apply(t);
              }}
            />
          )}
          <Sheet
            title="我的模板"
            trigger={
              <Button type="button" variant="ghost" aria-label="管理模板">
                <I name="settings" size={17} />
                {!store.all.length ? "保存模板" : ""}
              </Button>
            }
          >
            {(close) => <Manage {...{ store, kind, row, close }} />}
          </Sheet>
        </div>
      </div>
      <div className="reuse-pins">
        {store.pins.map((id) => {
          const t = store.all.find((t) => t.id === id);
          return (
            t && (
              <button type="button" key={id} onClick={() => apply(t)}>
                {t.name}
              </button>
            )
          );
        })}
        {children}
      </div>
    </div>
  );
}
type BatchProps = Context & {
  rows: Draft[];
  current: number;
  apply: (
    patch: Patch,
    label: string,
    targets: number[],
    onlyEmpty: boolean,
  ) => void;
  close: () => void;
};
export function BatchTools({
  kind,
  row,
  rows,
  current,
  store,
  apply,
  close,
}: BatchProps) {
  const [mode, setMode] = useState(store.all.length ? "template" : "copy");
  const copy = mode === "copy";
  const [template, choose] = useState("");
  const [fields, select] = useState(() => defaultFields(kind));
  const [onlyEmpty, protect] = useState(false);
  const [selected, setSelected] = useState(rows.map((_, i) => String(i)));
  const options = rows
    .map((r, i) => ({
      value: String(i),
      label: i + 1 + " · " + (r.data.name || "未命名"),
    }))
    .filter((o) => !copy || Number(o.value) !== current);
  const targets = options
    .filter((o) => selected.includes(o.value))
    .map((o) => o.value);
  const t = store.all.find((t) => t.id === template);
  const patch = copy ? capture(kind, row, fields) : t;
  const summary = patch && describe(patch, kind);
  return (
    <div className="maintenance stack reuse-batch">
      {!!store.all.length && (
        <ChoiceSheet
          label="操作方式"
          options={[
            { value: "template", label: "套用模板" },
            { value: "copy", label: "复制当前条目的部分资料" },
          ]}
          value={mode}
          onChange={setMode}
        />
      )}
      {copy ? (
        <>
          <strong>复制自：{row.data.name || "条目 " + (current + 1)}</strong>
          <FieldsPicker {...{ kind, row }} value={fields} change={select} />
        </>
      ) : (
        <ChoiceSheet
          label="选择模板"
          placeholder="选择模板"
          options={templateOptions(store, kind)}
          value={template}
          onChange={choose}
        />
      )}
      {patch && <small>{summary || "所选资料尚未填写"}</small>}
      <label>
        应用至 · {targets.length}/{options.length}
        <ChoiceSheet
          label="选择目标条目"
          triggerText="选择目标条目"
          multiple
          bulkActions
          value={targets}
          options={options}
          onChange={setSelected}
        />
      </label>
      <button
        type="button"
        className="reuse-toggle"
        role="checkbox"
        aria-checked={onlyEmpty}
        onClick={() => protect(!onlyEmpty)}
      >
        <span>{onlyEmpty && <I name="check" size={15} />}</span>仅填补空白
      </button>
      <Button
        type="button"
        disabled={!targets.length || !summary}
        onClick={() => {
          if (patch) {
            apply(
              patch,
              copy ? "已复制资料" : "已应用" + t?.name,
              targets.map(Number),
              onlyEmpty,
            );
            close();
          }
        }}
      >
        应用至 {targets.length} 个条目
      </Button>
    </div>
  );
}
export function Prefill({
  row,
  kind,
  value,
  change,
}: Pick<Context, "kind" | "row"> & {
  value: string[];
  change: (fields: string[]) => void;
}) {
  const summary = describe(capture(kind, row, value), kind);
  return (
    <div className="reuse-prefill">
      <button
        type="button"
        className="reuse-toggle"
        role="checkbox"
        aria-checked={!!value.length}
        onClick={() => change(value.length ? [] : Object.keys(groups[kind]))}
      >
        <span>{!!value.length && <I name="check" size={15} />}</span>
        沿用当前条目的资料
      </button>
      {value.length > 0 && (
        <>
          <FieldsPicker
            {...{ kind, row }}
            label="调整复用字段"
            value={value}
            change={change}
          />
          <small>{summary || "暂无可复用资料"}</small>
        </>
      )}
    </div>
  );
}
export function UndoNotice({
  label,
  undo,
  clear,
}: {
  label: string;
  undo?: () => void;
  clear: () => void;
}) {
  useEffect(() => {
    const timer = setTimeout(clear, 6500);
    return () => clearTimeout(timer);
  }, [clear]);
  return (
    <div className="reuse-notice" role="status">
      <span>{label}</span>
      {undo && (
        <button type="button" onClick={undo}>
          撤销
        </button>
      )}
    </div>
  );
}
