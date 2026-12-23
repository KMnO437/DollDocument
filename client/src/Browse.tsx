import { EntityCard, RelatedCarousel } from "./RelatedCarousel";
import { useState } from "react";
import { Link, useHistory, useLocation } from "react-router-dom";
import {
  asset,
  find,
  kinds,
  symbols,
  update,
  useKeys,
  type Catalog,
  type Entry,
  type Range,
} from "./catalog";
import { Button } from "./ui/button";
import { I, Sheet } from "./ui/elements";

export const href = (item: Entry) => "/entry/" + item.key;
export function Thumb({ item }: { item: Entry }) {
  const [error, set] = useState(false);
  return (
    <span className="thumb">
      {item.image && !error ? (
        <img src={asset(item.image)} alt="" onError={() => set(true)} />
      ) : (
        <I name={symbols[item.kind]} />
      )}
    </span>
  );
}
export function Rows({
  c,
  items,
  metric,
}: {
  c: Catalog;
  items: Entry[];
  metric?: string;
}) {
  const compare = useKeys("compare");
  return (
    <div className="rows">
      {items.map((item) => {
        const parents = c.ancestors(item);
        const names = [
          ...new Set(
            parents
              .map((p) => p.name)
              .filter((n) => n !== item.name && n !== "标签未定义"),
          ),
        ];
        const children = item.kind === "project" ? c.descendants(item) : [];
        const dolls = children.filter((x) => x.kind === "doll"),
          parts = children.filter((x) => x.kind === "part");
        const extra = dolls.filter((x) => x.extra).length;
        const info = [
          item.type || kinds[item.kind],
          ...names,
          dolls.length
            ? dolls.length - extra + (extra ? "+" + extra : "") + " 款"
            : "",
          parts.length ? parts.length + " 种部件" : "",
        ].filter(Boolean);
        const selected = compare.includes(item.key);
        const measure =
          metric ||
          ["height_without_head", "waist", "chest"].find(
            (k) => k in item.fields,
          );
        return (
          <div className="row" key={item.key}>
            <Link to={href(item)}>
              <Thumb item={item} />
              <div className="min-w-0 flex-1">
                <strong>{item.name}</strong>
                <small>{info.join(" · ")}</small>
              </div>
              {measure && typeof item.fields[measure] === "number" && (
                <div className="metric">
                  <small>{c.metrics[measure]}</small>
                  {item.fields[measure]} mm
                </div>
              )}
              <I name="chevron-right" size={16} />
            </Link>
            {selected && (
              <button
                className="remove"
                onClick={() =>
                  update(
                    "compare",
                    compare.filter((k) => k !== item.key),
                  )
                }
                aria-label={"移出对比 " + item.name}
              >
                <I name="check" size={16} />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
function Search({
  preview,
  value = "",
  change,
}: {
  preview?: (s: string) => void;
  value?: string;
  change?: (s: string) => void;
}) {
  const h = useHistory();
  const [draft, set] = useState(value);
  function submit() {
    h.push("/catalog?q=" + encodeURIComponent(draft.trim()));
  }
  return (
    <form
      className="search lineup"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        if (!change) submit();
        else e.currentTarget.querySelector("input")?.blur();
      }}
    >
      <I name="search" />
      <input
        type="search"
        aria-label="搜索图鉴"
        placeholder="搜索人偶、企划、品牌或部件"
        value={change ? value : draft}
        onChange={(e) => {
          (change || set)(e.target.value);
          preview?.(e.target.value);
        }}
      />
      {!change && (
        <Button size="icon" aria-label="搜索">
          <I name="arrow-up-right" />
        </Button>
      )}
    </form>
  );
}
export function Home({ c }: { c: Catalog }) {
  const recent = c.resolve(useKeys("recent")).slice(0, 8);
  const [text, preview] = useState("");
  const matches = text.trim()
    ? find(c, "", text, { metric: "", min: "", max: "" })
    : [];
  return (
    <div className="home">
      <div className="intro">
        <h1>图鉴</h1>
        <Search preview={preview} />
        <div className="categories">
          {Object.entries(kinds).map(([kind, label]) => (
            <Link key={kind} to={"/catalog/" + kind}>
              <span>
                <I name={symbols[kind as Entry["kind"]]} size={23} />
              </span>
              {label}
            </Link>
          ))}
        </div>
      </div>
      {text.trim() ? (
        <>
          <Rows c={c} items={matches.slice(0, 8)} />
          {matches.length ? (
            <Link
              className="more"
              to={"/catalog?q=" + encodeURIComponent(text)}
            >
              全部结果 · {matches.length} ›
            </Link>
          ) : (
            <p className="empty">没有找到匹配的资料</p>
          )}
        </>
      ) : (
        <>
          {!!recent.length && (
            <RelatedCarousel
              c={c}
              rows={recent}
              kind="doll"
              heading="最近浏览"
              more="/recent"
            />
          )}
          <section>
            <div className="between">
              <h2>按尺寸查找</h2>
              <Link className="more" to="/catalog?filter=1">
                更多尺寸 <I name="chevron-right" size={16} />
              </Link>
            </div>
            <div className="quick">
              {[
                "height_without_head",
                "shoulder_width",
                "chest",
                "waist",
                "hip",
                "foot_length",
              ].map((k) => (
                <Link key={k} to={"/catalog?filter=1&metric=" + k}>
                  {c.metrics[k]}
                </Link>
              ))}
            </div>
          </section>

          {(["brand", "project"] as const).map((kind) => (
            <RelatedCarousel
              key={kind}
              kind={kind}
              heading={kinds[kind]}
              more={"/catalog/" + kind}
              c={c}
              rows={c.items
                .filter((i) => i.kind === kind)
                .sort((a, b) => Number(!!b.image) - Number(!!a.image))
                .slice(0, 10)}
            />
          ))}
        </>
      )}
    </div>
  );
}
function Filter({
  c,
  range,
  apply,
}: {
  c: Catalog;
  range: Range;
  apply: (r: Range) => void;
}) {
  const [r, set] = useState(range);
  const invalid = r.min !== "" && r.max !== "" && Number(r.min) > Number(r.max);
  return (
    <form
      className="filter stack"
      onSubmit={(e) => {
        e.preventDefault();
        if (!invalid) apply(r);
      }}
    >
      <label>
        测量项目
        <select
          value={r.metric}
          onChange={(e) => set({ ...r, metric: e.target.value })}
          required
        >
          <option value="">选择尺寸</option>
          {Object.entries(c.metrics).map(([k, name]) => (
            <option key={k} value={k}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <div className="lineup">
        {(["min", "max"] as const).map((key) => (
          <label key={key}>
            {key === "min" ? "最小值" : "最大值"} · mm
            <input
              type="number"
              min="0"
              step="0.1"
              inputMode="decimal"
              placeholder="不限"
              value={r[key]}
              onChange={(e) => set({ ...r, [key]: e.target.value })}
            />
          </label>
        ))}
      </div>
      {invalid && <small role="alert">最小值不能大于最大值</small>}
      <div className="between">
        <Button
          type="button"
          variant="outline"
          onClick={() => apply({ metric: "", min: "", max: "" })}
        >
          清除
        </Button>
        <Button disabled={invalid} className="flex-1">
          查看结果
        </Button>
      </div>
    </form>
  );
}
export function Library({ c, category }: { c: Catalog; category?: string }) {
  const loc = useLocation(),
    history = useHistory(),
    params = new URLSearchParams(loc.search);
  const get = (k: string) => params.get(k) || "";
  const [limit, setLimit] = useState(32);
  const kind = category || get("kind"),
    q = get("q"),
    range = { metric: get("metric"), min: get("min"), max: get("max") };
  const compare = useKeys("compare");
  const all = find(c, kind, q, range);
  const type = get("type");
  const results = all.filter((i) => !type || i.type === type);
  const grid = category && !range.metric && !get("list");
  function change(data: Record<string, string>) {
    for (const [k, v] of Object.entries(data))
      if (v) params.set(k, v);
      else params.delete(k);
    history.replace({ pathname: loc.pathname, search: params.toString() });
    setLimit(32);
  }
  return (
    <>
      <div className="between">
        <h1>{kinds[kind as Entry["kind"]] || "搜索图鉴"}</h1>
        {!!compare.length && (
          <Link className="more" to="/compare" aria-label="尺寸对比">
            尺寸对比 · {compare.length}
          </Link>
        )}
      </div>
      <div className="lineup">
        <Search value={q} change={(q) => change({ q })} />
        {kind !== "brand" && (
          <Sheet
            title="按尺寸筛选"
            trigger={
              <Button
                aria-label="筛选"
                variant={range.metric ? "default" : "outline"}
                size="icon"
              >
                <I name="sliders-horizontal" />
              </Button>
            }
          >
            {(close) => (
              <Filter
                c={c}
                range={range}
                apply={(r) => {
                  change({ ...r, filter: "" });
                  close();
                }}
              />
            )}
          </Sheet>
        )}
      </div>
      {category ? (
        <div className="category-tools">
          {category === "part" && (
            <select
              aria-label="部件类型"
              value={type}
              onChange={(e) => change({ type: e.target.value })}
            >
              <option value="">全部类型</option>
              {Array.from(
                new Set(
                  c.items.filter((i) => i.kind === "part").map((i) => i.type),
                ),
              )
                .filter(Boolean)
                .map((t) => (
                  <option key={t}>{t}</option>
                ))}
            </select>
          )}
          {!range.metric && (
            <button
              className="more"
              onClick={() => change({ list: grid ? "1" : "" })}
            >
              {grid ? "列表" : "网格"}
            </button>
          )}
        </div>
      ) : (
        <div className="tabs">
          {Object.entries({ "": "全部", ...kinds }).map(([id, label]) => (
            <button
              key={id}
              aria-pressed={id === kind}
              onClick={() => change({ kind: id })}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {get("filter") ? (
        <Filter
          c={c}
          range={range}
          apply={(r) => change({ ...r, filter: "" })}
        />
      ) : (
        range.metric && (
          <button
            className="chip lineup"
            onClick={() => change({ metric: "", min: "", max: "" })}
          >
            {c.metrics[range.metric]} · {range.min || "0"} –{" "}
            {range.max || "不限"} mm <I name="x" size={16} />
          </button>
        )
      )}
      <small className="count" role="status">
        {results.length} 条资料
      </small>
      <div className="results">
        {grid ? (
          <div className={"entity-grid grid-" + kind}>
            {results.slice(0, limit).map((item) => (
              <EntityCard key={item.key} c={c} item={item} />
            ))}
          </div>
        ) : !kind && q && !range.metric ? (
          Object.entries(kinds).map(([k, name]) => {
            const items = results
              .slice(0, limit)
              .filter((item) => item.kind === k);
            return items.length ? (
              <section key={k}>
                <h2>{name}</h2>
                <Rows c={c} items={items} />
              </section>
            ) : null;
          })
        ) : (
          <Rows c={c} items={results.slice(0, limit)} metric={range.metric} />
        )}
      </div>
      {results.length > limit && (
        <Button
          variant="outline"
          className="w-full my-5"
          onClick={() => setLimit(limit + 48)}
        >
          显示更多
        </Button>
      )}
      {!results.length && <p className="empty">没有找到匹配的资料</p>}
    </>
  );
}
export function Recent({ c }: { c: Catalog }) {
  const items = c.resolve(useKeys("recent"));
  return (
    <>
      <div className="between">
        <h1>最近浏览</h1>
        {!!items.length && (
          <Sheet
            title="清空浏览记录？"
            trigger={<Button variant="ghost">清空</Button>}
          >
            {(close) => (
              <Button
                className="w-full mt-5"
                onClick={() => {
                  update("recent", []);
                  close();
                }}
              >
                确认清空
              </Button>
            )}
          </Sheet>
        )}
      </div>
      {items.length ? (
        <Rows c={c} items={items} />
      ) : (
        <p className="empty">还没有浏览记录</p>
      )}
    </>
  );
}
