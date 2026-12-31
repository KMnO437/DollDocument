import * as D from "@radix-ui/react-dialog";
import { grouped } from "../relations";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { normalize } from "../catalog";
import { I } from "./elements";
import "./choices.css";

export type Choice = {
  value: string;
  label: string;
  disabled?: boolean;
  detail?: string;
  group?: string;
  groupKey?: string;
  image?: ReactNode;
  search?: string;
  brands?: string[];
  type?: string;
};
export const choices = (values: Record<string, string>): Choice[] =>
  Object.entries(values).map(([value, label]) => ({ value, label }));
export const visibility = choices({ public: "公开", private: "仅自己可见" });
let nextMarker = 0;
type Props = {
  label: string;
  options: Choice[];
  placeholder?: string;
  triggerClass?: string;
  triggerText?: string;
  bulkActions?: boolean;
  selectedOnly?: boolean;
  triggerLabel?: string;
  required?: boolean;
  clearable?: boolean;
  entity?: "brand" | "project" | "doll" | "part";
  brands?: Choice[];
} & (
  | { multiple?: false; value: string; onChange: (value: string) => void }
  | { multiple: true; value: string[]; onChange: (value: string[]) => void }
);

export function ChoiceSheet(props: Props) {
  const [open, setOpen] = useState(false);
  const { label, value, options, required, placeholder = "请选择" } = props;
  const multi = Array.isArray(value);
  const current = multi ? undefined : options.find((o) => o.value === value);
  const trigger = useRef<HTMLButtonElement>(null);
  const marker = useRef("");
  // Return to the original history entry before a filter updates its URL.
  const commit = useRef<(() => void) | undefined>(undefined);
  function dismiss(apply?: () => void) {
    if (marker.current && history.state?.choice === marker.current) {
      commit.current = apply;
      history.back();
    } else {
      setOpen(false);
      apply?.();
    }
  }
  function toggle(next: boolean) {
    if (next) {
      marker.current = String(++nextMarker);
      history.pushState({ ...history.state, choice: marker.current }, "");
      setOpen(true);
    } else dismiss();
  }
  useEffect(() => {
    if (!open) return;
    function back(event: PopStateEvent) {
      if (event.state?.choice === marker.current) return;
      event.stopImmediatePropagation();
      setOpen(false);
      const apply = commit.current;
      commit.current = undefined;
      apply?.();
    }
    const hardware = (event: Event) => {
      if (history.state?.choice === marker.current)
        (event as CustomEvent).detail.register(1000, () => history.back());
    };
    window.addEventListener("popstate", back, true);
    document.addEventListener("ionBackButton", hardware);
    return () => {
      window.removeEventListener("popstate", back, true);
      document.removeEventListener("ionBackButton", hardware);
    };
  }, [open]);
  return (
    <D.Root open={open} onOpenChange={toggle}>
      <D.Trigger asChild>
        <button
          ref={trigger}
          type="button"
          className={
            "choice-trigger" +
            (props.triggerClass ? " " + props.triggerClass : "")
          }
          aria-label={props.triggerLabel ?? label}
        >
          {current?.image}
          <span>
            {props.triggerText ??
              (multi
                ? value.length
                  ? `已选 ${value.length} 项`
                  : placeholder
                : current?.label || (value ? `#${value}` : placeholder))}
          </span>
          <I name="chevron-right" size={16} />
        </button>
      </D.Trigger>
      {required && !value && (
        <input
          className="choice-validation"
          tabIndex={-1}
          aria-label={`${label}必填`}
          required
          value=""
          onChange={() => {}}
          onInvalid={(e) => {
            e.preventDefault();
            if (
              e.currentTarget.form?.querySelector(
                "input:invalid,textarea:invalid",
              ) === e.currentTarget
            )
              trigger.current?.click();
          }}
        />
      )}
      <D.Portal>
        <D.Overlay className="overlay choice-overlay" />
        <D.Content
          aria-describedby={undefined}
          className={
            "sheet choice-panel" + (props.entity ? " entity-panel" : "")
          }
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            (e.target as HTMLElement).focus({ preventScroll: true });
          }}
        >
          <Panel {...props} close={dismiss} />
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
function Panel(props: Props & { close: (apply?: () => void) => void }) {
  const { label, options, value, close, entity, brands } = props;
  const [picked, setPicked] = useState(Array.isArray(value) ? value : [value]);
  const [query, search] = useState("");
  const [only, showOnly] = useState(!!props.selectedOnly);
  const [brand, setBrand] = useState("");
  const [type, setType] = useState("");
  const start = useRef(0);
  const multi = Array.isArray(value);
  const pickedIds = new Set(picked);
  const words = query.trim().split(/\s+/).map(normalize);
  const rows = options.filter(
    (row) =>
      (only
        ? pickedIds.has(row.value)
        : (!brand || row.brands?.includes(brand)) &&
          (!type || row.type === type)) &&
      words.every((w) => (row.search ?? normalize(row.label)).includes(w)),
  );
  const types = [
    ...new Set(options.map((o) => o.type).filter((v): v is string => !!v)),
  ];
  function select(id: string) {
    if (props.multiple)
      setPicked((old) =>
        old.includes(id) ? old.filter((v) => v !== id) : [...old, id],
      );
    else {
      close(() => props.onChange(id));
    }
  }
  return (
    <>
      <div
        className="choice-head"
        onTouchStart={(e) => (start.current = e.touches[0].clientY)}
        onTouchEnd={(e) => {
          if (!entity && e.changedTouches[0].clientY - start.current > 65)
            close();
        }}
      >
        {entity && (
          <D.Close aria-label="返回">
            <I name="arrow-left" />
          </D.Close>
        )}
        <D.Title>{label}</D.Title>
        {props.multiple && (
          <button
            type="button"
            className="choice-done"
            onClick={() => {
              close(() => props.onChange(picked));
            }}
          >
            完成 ({picked.length})
          </button>
        )}
        {!entity && (
          <D.Close aria-label="关闭">
            <I name="x" />
          </D.Close>
        )}
      </div>
      {props.multiple && props.bulkActions && (
        <div className="choice-bulk">
          <button
            type="button"
            onClick={() =>
              setPicked(options.filter((o) => !o.disabled).map((o) => o.value))
            }
          >
            全选
          </button>
          <button
            type="button"
            onClick={() =>
              setPicked(
                options
                  .filter((o) => !o.disabled && !picked.includes(o.value))
                  .map((o) => o.value),
              )
            }
          >
            反选
          </button>
        </div>
      )}
      {(entity || options.length > 20) && (
        <div className="choice-search">
          <I name="search" size={18} />
          <input
            type="search"
            placeholder={`搜索${label.replace(/^所属/, "")}`}
            aria-label={`搜索${label}`}
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </div>
      )}
      {!only && brands && (
        <div className="choice-filters">
          {entity === "part" && (
            <ChoiceSheet
              label="部件类型"
              value={type}
              onChange={setType}
              options={[
                { value: "", label: "全部类型" },
                ...types.map((t) => ({ value: t, label: t })),
              ]}
            />
          )}
          <ChoiceSheet
            label="品牌筛选"
            entity="brand"
            value={brand}
            onChange={setBrand}
            options={[{ value: "", label: "全部品牌" }, ...brands]}
          />
        </div>
      )}
      <div
        className="choice-list"
        key={JSON.stringify([query, type, brand, only])}
      >
        {props.clearable && value && !query && !brand && !type && (
          <button
            type="button"
            className="choice-row"
            onClick={() => select("")}
          >
            清除选择
          </button>
        )}
        {grouped(rows).map((group) => {
          const ids = new Set(
            group.items
              .filter((item) => !item.disabled)
              .map((item) => item.value),
          );
          const count = [...ids].filter((id) => pickedIds.has(id)).length;
          const all = count === ids.size;
          const action = all ? "取消全选" : "全选";
          return (
            <Fragment key={group.key}>
              {group.title && (
                <div className="choice-group">
                  <strong>{group.title}</strong>
                  <span>
                    {multi ? count + "/" + ids.size : group.items.length}
                  </span>
                  {multi && ids.size > 0 && (
                    <button
                      type="button"
                      aria-label={action + " · " + group.title}
                      onClick={() =>
                        setPicked((old) =>
                          all
                            ? old.filter((id) => !ids.has(id))
                            : [...new Set([...old, ...ids])],
                        )
                      }
                    >
                      {action}
                    </button>
                  )}
                </div>
              )}
              {group.items.map((row) => {
                const checked = pickedIds.has(row.value);
                return (
                  <button
                    type="button"
                    key={row.value}
                    disabled={row.disabled}
                    className="choice-row"
                    aria-pressed={checked}
                    onClick={() => select(row.value)}
                  >
                    {row.image}
                    <span>
                      {row.label}
                      {row.detail && <small>{row.detail}</small>}
                    </span>
                    {checked && <I name="check" />}
                  </button>
                );
              })}
            </Fragment>
          );
        })}
        {!rows.length && (
          <p className="empty">
            {only && !picked.length ? "还没有选择" : "没有匹配的选项"}
          </p>
        )}
      </div>
      {multi && (
        <button
          type="button"
          className="choice-review"
          onClick={() => {
            search("");
            showOnly(!only);
          }}
        >
          {only ? "返回全部" : `查看已选 (${picked.length})`}
        </button>
      )}
    </>
  );
}
