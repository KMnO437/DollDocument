import { useEffect } from "react";
import { Link } from "react-router-dom";
import { useIonViewDidEnter } from "@ionic/react";
import { Rows, href } from "./Browse";
import {
  asset,
  kinds,
  update,
  useDetail,
  useKeys,
  visit,
  type Catalog,
  type Entry,
} from "./catalog";
import { Button } from "./ui/button";
import { I, Sheet } from "./ui/elements";

const labels: Record<string, string> = {
  body_type: "体型",
  joint: "关节",
  body_material: "主体材质",
  eye_color: "瞳色",
  hair_color: "发色",
  eye_material: "眼珠材质",
  hair_material: "头发材质",
  clothing_material: "服饰材质",
  open_eyes: "开眼",
  rooted_hair: "植发",
  special_body: "特体",
  makeup: "有妆",
  complex_eye_color: "复杂瞳色",
  complex_hair_color: "复杂发色",
};
// Show the measured differences without treating any one component as the parent's default.
function PartSpecs({ c, rows }: { c: Catalog; rows: Entry[] }) {
  const types = [...new Set(rows.map((r) => r.type))];
  return (
    <>
      {types.map((type) => {
        const group = rows.filter(
          (r) => r.type === type && Object.keys(r.fields).length,
        );
        if (group.length < 2) return null;
        const different = [
          ...new Set(group.flatMap((r) => Object.keys(r.fields))),
        ].filter(
          (k) =>
            new Set(
              group.map((r) => JSON.stringify(r.fields[k])).filter(Boolean),
            ).size > 1,
        );
        if (!different.length) return null;
        return (
          <div key={type} className="tableWrap">
            <h3>{type}规格</h3>
            <table>
              <thead>
                <tr>
                  <th>项目</th>
                  {group.map((r) => (
                    <th key={r.key}>
                      <Link to={href(r)}>{r.name}</Link>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {different.map((k) => (
                  <tr key={k}>
                    <th>
                      {c.metrics[k]
                        ? c.metrics[k] + " · mm"
                        : labels[k] || k.replace(/^extra:/, "")}
                    </th>
                    {group.map((r) => (
                      <td key={r.key}>
                        {Array.isArray(r.fields[k])
                          ? r.fields[k].join("、")
                          : (r.fields[k] ?? "—")}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </>
  );
}
function Specs({
  c,
  item,
  notes = {},
}: {
  c: Catalog;
  item: Entry;
  notes?: Record<string, string>;
}) {
  const keys = Object.keys(item.fields);
  const dims = Object.keys(c.metrics).filter((k) => k in item.fields);
  const attr = keys.filter((k) => !(k in c.metrics));
  function field(k: string) {
    const raw = item.fields[k],
      value = Array.isArray(raw) ? raw.join("、") : raw,
      source = c.map.get(item.sources[k]);
    return (
      <div key={k}>
        <dt>{c.metrics[k] || labels[k] || k.replace(/^extra:/, "")}</dt>
        <dd>
          {value}
          {source && <Link to={href(source)}>继承至{source.name}</Link>}
          {notes[k] && <small>{notes[k]}</small>}
        </dd>
      </div>
    );
  }
  return (
    <>
      {!!dims.length && (
        <section>
          <div className="between">
            <h2>尺寸</h2>
            <small>mm</small>
          </div>
          <dl className="fields numbers">{dims.map(field)}</dl>
        </section>
      )}
      {!!attr.length && (
        <section>
          <h2>规格</h2>
          <dl className="fields">
            {attr.filter((k) => String(item.fields[k]) !== "不可用").map(field)}
          </dl>
          {attr.some((k) => String(item.fields[k]) === "不可用") && (
            <details>
              <summary>不适用的属性</summary>
              <dl className="fields">
                {attr
                  .filter((k) => String(item.fields[k]) === "不可用")
                  .map(field)}
              </dl>
            </details>
          )}
        </section>
      )}
    </>
  );
}
function Photo({ url, name }: { url: string; name: string }) {
  return (
    <Sheet
      title={name}
      trigger={
        <button className="photo" aria-label={"查看原图 " + name}>
          <img src={asset(url)} alt={name} />
        </button>
      }
    >
      {() => <img className="full" src={asset(url)} alt={name} />}
    </Sheet>
  );
}
export function EntryPage({ c, id }: { c: Catalog; id: string }) {
  const item = c.map.get(id);
  if (!item) return <p className="empty">这条资料暂时不可用</p>;
  return <DetailView c={c} item={item} />;
}
function DetailView({ c, item }: { c: Catalog; item: Entry }) {
  const key = item.key;
  const detail = useDetail(key);
  const data = detail.data;
  const selected = useKeys("compare");
  const active = selected.includes(key);
  const hasSize = Object.keys(c.metrics).some((k) => k in item.fields);
  useEffect(() => {
    visit(key);
  }, [key]);
  useIonViewDidEnter(() => {
    visit(key);
  }, [key]);
  const ancestors = c.ancestors(item);
  const desc = c.descendants(item);
  const related = c.resolve(
    (data?.related_part_ids ?? []).map((i) => "part/" + i),
  );
  const notes = Object.fromEntries(
    (data?.measurements ?? data?.spec?.measurements ?? []).map((m) => [
      m.metric_code,
      m.note,
    ]),
  );
  const facts = [
    ["成立", data?.established_at?.slice(0, 10)],
    ["披露", data?.disclosed_at?.slice(0, 10)],
    ["开售", data?.sale_at?.slice(0, 10)],
    ["隐藏款", data?.is_secret == null ? "" : data.is_secret ? "是" : "否"],
    ["吊卡", data?.is_carded == null ? "" : data.is_carded ? "是" : "否"],
  ].filter((pair) => pair[1]);
  const variants = c.resolve(item.variants ?? []);
  if (detail.error?.message === "这条资料已下架")
    return <p className="empty">这条资料已下架</p>;
  return (
    <article>
      <div className="hero lineup">
        {item.image && <Photo url={item.image} name={item.name} />}
        <div className="min-w-0">
          <small>
            {item.type || kinds[item.kind]}
            {item.extra ? " · " + (data?.extra_type || "额外款") : ""}
          </small>
          <h1>{item.name}</h1>
          <div className="parents">
            {ancestors.map((p) => (
              <Link key={p.key} to={href(p)}>
                {p.name}
                <I name="chevron-right" size={14} />
              </Link>
            ))}
          </div>
        </div>
      </div>
      {detail.isError && (
        <button className="notice" onClick={() => detail.refetch()}>
          详情未能刷新，点此重试
        </button>
      )}
      {hasSize && (
        <div className="lineup mb-5">
          <Button
            variant={active ? "outline" : "default"}
            disabled={!active && selected.length === 4}
            onClick={() =>
              update(
                "compare",
                active ? selected.filter((k) => k !== key) : [...selected, key],
              )
            }
          >
            <I name={active ? "check" : "scale"} size={17} />
            {active
              ? "已加入对比"
              : selected.length === 4
                ? "对比已满"
                : "加入对比"}
          </Button>
          {selected.length > 0 && (
            <Button variant="ghost" asChild>
              <Link to="/compare">查看对比 · {selected.length}</Link>
            </Button>
          )}
        </div>
      )}
      {data?.description && <p className="description">{data.description}</p>}
      {data?.detail_images?.map((x) => (
        <Photo key={x.image_url} url={x.image_url} name={item.name} />
      ))}
      {data?.accounts
        ?.filter((a) => /^https?:\/\//.test(a.url))
        .map((a) => (
          <a
            className="more"
            href={a.url}
            target="_blank"
            rel="noreferrer"
            key={a.url}
          >
            {a.platform}
            <I name="arrow-up-right" />
          </a>
        ))}
      {!!facts.length && (
        <dl className="fields">
          {facts.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {data?.tags?.length ? (
        <div className="tags">
          {data.tags.map((tag) => (
            <span key={tag.id}>#{tag.name}</span>
          ))}
        </div>
      ) : null}
      <div className="spread">
        <div>
          <Specs c={c} item={item} notes={notes} />
          {variants.length > 0 && (
            <section>
              <h2>不同规格</h2>
              {variants.map((p) => (
                <div className="variant" key={p.key}>
                  <Link to={href(p)}>{p.name} ↗</Link>
                  <Specs c={c} item={p} />
                </div>
              ))}
            </section>
          )}
        </div>
        <div>
          {Object.entries(kinds).map(([kind, label]) => {
            const rows = desc.filter((x) => x.kind === kind);
            const extra = rows.filter((x) => x.extra).length;
            return rows.length ? (
              <section key={kind}>
                <div className="between">
                  <h2>关联{label}</h2>
                  <small>
                    {extra ? `${rows.length - extra} + ${extra}` : rows.length}
                  </small>
                </div>
                <Rows c={c} items={rows} />
                {kind === "part" && <PartSpecs c={c} rows={rows} />}
              </section>
            ) : null;
          })}
          {!!related.length && (
            <section>
              <h2>相关版本</h2>
              <Rows c={c} items={related} />
            </section>
          )}
        </div>
      </div>
    </article>
  );
}

export function Compare({ c }: { c: Catalog }) {
  const keys = useKeys("compare");
  const items = c.resolve(keys);
  return (
    <>
      <div className="between">
        <h1>尺寸对比</h1>
        <Button variant="outline" asChild>
          <Link to="/catalog?filter=1">查尺寸</Link>
        </Button>
      </div>
      {!items.length ? (
        <div className="empty">
          <p>在资料页选择「加入对比」，最多放入 4 条。</p>
          <Button asChild>
            <Link to="/catalog">浏览图鉴</Link>
          </Button>
        </div>
      ) : (
        <div className="tableWrap">
          <table>
            <thead>
              <tr>
                <th>尺寸 · mm</th>
                {items.map((i) => (
                  <th key={i.key}>
                    <Link to={href(i)}>{i.name}</Link>
                    <small>{c.ancestors(i)[0]?.name}</small>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={"移除 " + i.name}
                      onClick={() =>
                        update(
                          "compare",
                          keys.filter((k) => k !== i.key),
                        )
                      }
                    >
                      <I name="x" size={16} />
                    </Button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Object.entries(c.metrics).map(([k, label]) => {
                const values = items
                  .map((i) => i.fields[k])
                  .filter((v): v is number => typeof v === "number");
                if (!values.length) return null;
                const min = Math.min(...values),
                  max = Math.max(...values);
                return (
                  <tr key={k}>
                    <th>{label}</th>
                    {items.map((i) => {
                      const n = i.fields[k];
                      const extreme =
                        min === max
                          ? ""
                          : n === min
                            ? "low"
                            : n === max
                              ? "high"
                              : "";
                      return (
                        <td key={i.key}>
                          <span className={extreme}>
                            {n ?? "—"}
                            {extreme === "low"
                              ? " ↓"
                              : extreme === "high"
                                ? " ↑"
                                : ""}
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
