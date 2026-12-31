import { Link } from "react-router-dom";
import { href } from "./Browse";
import { type Catalog, type Entry } from "./catalog";
import { grouped, relationContext } from "./relations";
import { type Choice } from "./ui/ChoiceSheet";
import { I, Sheet } from "./ui/elements";
import "./relation-preview.css";

export function RelationPreview({
  items,
  remove,
}: {
  items: Choice[];
  remove?: (id: string) => void;
}) {
  const groups = grouped(items);
  const visible = groups.slice(0, 2);
  const limit = visible.length === 1 ? 3 : 2;
  return (
    <div className="relation-preview">
      {visible.map(({ key, title, items }) => (
        <div key={key} className="relation-cluster">
          {title && (
            <div className="relation-caption">
              <span>{title}</span>
              {items.length > 1 && <span> · {items.length}</span>}
            </div>
          )}
          <div className="relation-names">
            {items.slice(0, limit).map((o) =>
              remove ? (
                <button
                  key={o.value}
                  type="button"
                  aria-label={"移除" + o.label}
                  className="chip lineup"
                  onClick={() => remove(o.value)}
                >
                  <span>{o.label}</span>
                  <I name="x" size={14} />
                </button>
              ) : (
                <span key={o.value}>{o.label}</span>
              ),
            )}
            {items.length > limit && (
              <span className="relation-more">+{items.length - limit}</span>
            )}
          </div>
        </div>
      ))}
      {groups.length > visible.length && (
        <div className="relation-more">
          另有 {groups.length - visible.length} 组
        </div>
      )}
    </div>
  );
}

// Read-only counterparts for review diffs and the compact detail header.
export function RelationList({
  title,
  items,
  links = false,
}: {
  title: string;
  items: (Choice & { entry?: Entry })[];
  links?: boolean;
}) {
  return (
    <Sheet
      title={`${title} · ${items.length}`}
      trigger={
        <button
          type="button"
          className="relation-all"
          aria-label={"全部" + title}
        >
          全部 {items.length}
          <I name="chevron-right" size={14} />
        </button>
      }
    >
      {(close) => (
        <div className="relation-list">
          {grouped(items).map((group) => (
            <div key={group.key}>
              {group.title && (
                <div className="relation-caption">
                  {group.title} · {group.items.length}
                </div>
              )}
              {group.items.map((o) =>
                links && o.entry ? (
                  <Link key={o.value} to={href(o.entry)} onClick={close}>
                    {o.label}
                    <I name="chevron-right" size={15} />
                  </Link>
                ) : (
                  <div key={o.value}>{o.label}</div>
                ),
              )}
            </div>
          ))}
        </div>
      )}
    </Sheet>
  );
}
export function relationOption(c: Catalog, item: Entry) {
  return {
    value: item.key,
    label: item.name,
    entry: item,
    ...relationContext(c, item),
  };
}
