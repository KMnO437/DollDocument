import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Actions } from "./Actions";
import { Thumb, href } from "./Browse";
import { kinds, type Catalog, type Entry, type Kind } from "./catalog";
import { I, Sheet } from "./ui/elements";
import "./related.css";

function subtitle(c: Catalog, item: Entry) {
  if (item.kind === "brand")
    return (
      c.descendants(item).filter((x) => x.kind === "project").length + " 个企划"
    );
  if (item.kind === "part") return item.type || "部件";
  if (item.kind !== "project")
    return (
      c
        .ancestors(item)
        .filter((p) => p.kind === "project" && p.name !== "标签未定义")
        .map((p) => p.name)
        .join("、") || "暂无所属企划"
    );
  const dolls = c.descendants(item).filter((x) => x.kind === "doll");
  const extra = dolls.filter((d) => d.extra).length;
  return `${dolls.length - extra}${extra ? "+" + extra : ""} 人偶`;
}

export function EntityCard({
  c,
  item,
  close,
  priority,
}: {
  c: Catalog;
  item: Entry;
  close?: () => void;
  priority?: boolean;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  return (
    <div className="card-wrap" ref={wrap}>
      <Link
        className={"related-card card-" + item.kind}
        to={href(item)}
        onClick={close}
        onContextMenu={(e) => {
          e.preventDefault();
          wrap.current
            ?.querySelector<HTMLButtonElement>(".quick-trigger")
            ?.click();
        }}
      >
        <Thumb item={item} size={384} priority={priority} />
        <strong>{item.name}</strong>
        <small>{subtitle(c, item)}</small>
      </Link>
      <Actions quick item={item} c={c} />
    </div>
  );
}
export function RelatedCarousel({
  source,
  heading,
  more,
  c,
  kind,
  rows,
  priority,
}: {
  c: Catalog;
  kind: Kind;
  source?: Entry;
  heading?: string;
  more?: string;
  rows: Entry[];
  priority?: boolean;
}) {
  const title = heading || "关联" + kinds[kind];
  const track = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: true, end: true });
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const sync = () => {
      const start = el.scrollLeft <= 1,
        end = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1;
      setEdges((old) =>
        old.start === start && old.end === end ? old : { start, end },
      );
    };
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    el.addEventListener("scroll", sync, { passive: true });
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", sync);
    };
  }, [rows.length]);
  function move(direction: number) {
    const el = track.current;
    if (el) el.scrollBy({ left: direction * el.clientWidth * 0.85 });
  }
  function cards(close?: () => void) {
    return rows.map((item, index) => (
      <EntityCard
        key={item.key}
        item={item}
        c={c}
        close={close}
        priority={priority && index === 0}
      />
    ));
  }
  return (
    <section className="related" aria-label={title}>
      <div className="between">
        <h2>{title}</h2>
        <span>
          {more
            ? more === "/recent"
              ? ""
              : c.items.filter((i) => i.kind === kind).length
            : rows.length}
        </span>
        {!(edges.start && edges.end) && (
          <div className="related-arrows">
            <button
              disabled={edges.start}
              aria-label={"上一组" + kinds[kind]}
              onClick={() => move(-1)}
            >
              <I name="chevron-left" size={18} />
            </button>
            <button
              disabled={edges.end}
              aria-label={"下一组" + kinds[kind]}
              onClick={() => move(1)}
            >
              <I name="chevron-right" size={18} />
            </button>
          </div>
        )}
        {more ? (
          <Link className="more" to={more}>
            全部
            <I name="chevron-right" size={16} />
          </Link>
        ) : (
          rows.length > 0 && (
            <Sheet
              title={title}
              trigger={
                <button className="more" aria-label={"全部" + kinds[kind]}>
                  全部
                  <I name="chevron-right" size={16} />
                </button>
              }
            >
              {(close) => <div className="related-grid">{cards(close)}</div>}
            </Sheet>
          )
        )}
      </div>
      {rows.length || source ? (
        <div ref={track} className="related-track">
          {cards()}
          {source && (
            <Link
              className="related-add"
              to={`/work/${kind}/0?from=${encodeURIComponent(source.key)}`}
            >
              <span className="thumb">
                <I name="plus" size={32} />
              </span>
              <strong>添加{kinds[kind]}</strong>
            </Link>
          )}
        </div>
      ) : (
        <p className="related-empty">暂无{title}</p>
      )}
    </section>
  );
}
