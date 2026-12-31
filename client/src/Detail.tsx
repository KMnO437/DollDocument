import { variantLabel, type Variant } from "./dollVariants";
import { Tags } from "./Tags";
import { Loading } from "./ui/Loading";
import { Actions } from "./Actions";
import { RelationList, relationOption } from "./RelationPreview";
import { RelatedCarousel } from "./RelatedCarousel";
import { BrandAvatar, Introduction, BrandDetail } from "./BrandDetail";
import { FloatingEditButton } from "./ui/FloatingEditButton";
import { useEffect } from "react";
import { Link } from "react-router-dom";
import { useIonViewDidEnter } from "@ionic/react";
import { href } from "./Browse";
import {
  asset,
  kinds,
  update,
  useDetail,
  useKeys,
  visit,
  type Catalog,
  type Entry,
  type Detail,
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
  const primary =
    item.kind !== "part"
      ? ["height_with_head", "head_circumference"]
      : item.type === "头部"
        ? ["head_circumference"]
        : item.type === "手型"
          ? ["hand_length"]
          : item.type === "素体"
            ? [
                "height_without_head",
                "shoulder_width",
                "chest",
                "waist",
                "hip",
                "foot_length",
              ]
            : [];
  const dims = Object.keys(c.metrics).filter(
    (k) => k in item.fields || primary.includes(k),
  );
  const attr = keys.filter((k) => !(k in c.metrics));
  function field(k: string) {
    const raw = item.fields[k],
      value = Array.isArray(raw) ? raw.join("、") : raw,
      source = c.map.get(item.sources[k]);
    return (
      <div key={k}>
        <dt>{c.metrics[k] || labels[k] || k.replace(/^extra:/, "")}</dt>
        <dd>
          {value ?? <span className="brand-muted">暂无资料</span>}
          {source && <Link to={href(source)}>继承至{source.name}</Link>}
          {notes[k] && <small>{notes[k]}</small>}
        </dd>
      </div>
    );
  }
  return (
    <>
      {
        <section>
          <div className="between">
            <h2>尺寸</h2>
            <div className="lineup">
              <small>mm</small>
              <CompareAction item={item} c={c} />
            </div>
          </div>
          {dims.length ? (
            <dl className="fields numbers">{dims.map(field)}</dl>
          ) : (
            <p className="related-empty">暂无资料</p>
          )}
        </section>
      }
      {attr.length ? (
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
      ) : (
        <section>
          <h2>规格</h2>
          <p className="related-empty">暂无资料</p>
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
  useEffect(() => {
    visit(key);
  }, [key]);
  useIonViewDidEnter(() => {
    visit(key);
  }, [key]);
  if (detail.error?.message === "这条资料已下架")
    return <p className="empty">这条资料已下架</p>;
  return (
    <article>
      <Actions c={c} item={item} />
      <FloatingEditButton to={"/work/" + key} />
      {detail.isError && (
        <button className="notice" onClick={() => detail.refetch()}>
          详情未能刷新，点此重试
        </button>
      )}
      {item.kind === "brand" ? (
        <BrandDetail
          c={c}
          item={item}
          data={data}
          loading={detail.isPending}
          rows={c.descendants(item)}
        />
      ) : (
        <CatalogDetail
          c={c}
          item={item}
          data={data}
          loading={detail.isPending}
        />
      )}
    </article>
  );
}
function CompareAction({ item, c }: { item: Entry; c: Catalog }) {
  const key = item.key;
  const selected = useKeys("compare");
  const active = selected.includes(key);
  const hasSize = Object.keys(c.metrics).some((k) => k in item.fields);

  return (
    <>
      {" "}
      {hasSize && (
        <>
          <Button
            variant={active ? "outline" : "ghost"}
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
        </>
      )}
    </>
  );
}
type ProfileProps = {
  c: Catalog;
  item: Entry;
  data?: Detail;
  loading: boolean;
};
function CatalogDetail(props: ProfileProps) {
  const { c, item, data, loading } = props;
  const missing = loading ? (
    <span className="brand-loading" aria-label="加载中" />
  ) : (
    <span className="brand-muted">{data ? "暂无资料" : "未能加载"}</span>
  );
  const parents = c.ancestors(item),
    children = c.descendants(item);
  const from = (kind: string) =>
    parents.filter((p) => p.kind === kind && p.name !== "标签未定义");
  const links = (kind: Entry["kind"]) => {
    const entries = from(kind);
    if (!entries.length) return missing;
    return (
      <>
        {entries.slice(0, 2).map((p) => (
          <Link key={p.key} to={href(p)}>
            {p.name}
            <I name="chevron-right" size={13} />
          </Link>
        ))}
        {entries.length > 2 && (
          <RelationList
            title={"来源" + kinds[kind]}
            items={entries.map((p) => relationOption(c, p))}
            links
          />
        )}
      </>
    );
  };
  const flag = (field: Variant) => (data ? variantLabel(data, field) : missing);
  const dolls = children.filter((x) => x.kind === "doll"),
    parts = children.filter((x) => x.kind === "part");
  const extra = dolls.filter((d) => d.extra).length;
  const stats =
    item.kind === "part"
      ? [
          ["来源人偶", from("doll").length],
          ["来源企划", from("project").length],
        ]
      : item.kind === "project"
        ? [
            ["人偶", extra ? dolls.length - extra + "+" + extra : dolls.length],
            ["部件", parts.length],
          ]
        : [["组成部件", parts.length]];
  const notes = Object.fromEntries(
    (data?.measurements ?? data?.spec?.measurements ?? []).map((m) => [
      m.metric_code,
      m.note,
    ]),
  );
  const specifications = (
    <>
      <Specs c={c} item={item} notes={notes} />
      {!!item.variants?.length && (
        <section>
          <h2>不同规格</h2>
          {c.resolve(item.variants).map((p) => (
            <div key={p.key} className="variant">
              <Link to={href(p)}>{p.name} ↗</Link>
              <Specs c={c} item={p} />
            </div>
          ))}
        </section>
      )}
    </>
  );
  const relations =
    item.kind === "project" ? (
      <ProjectRelations c={c} item={item} dolls={dolls} parts={parts} />
    ) : item.kind === "doll" ? (
      <DollRelations {...props} parts={parts} />
    ) : (
      <PartRelations {...props} />
    );
  return (
    <>
      <section className="brand-profile">
        <BrandAvatar item={item} />
        <div className="min-w-0">
          <h1>{item.name}</h1>
          <dl className="brand-facts parents">
            {item.kind === "project" ? (
              <>
                <dt>所属品牌</dt>
                <dd>{links("brand")}</dd>
                <dt>披露时间</dt>
                <dd>{data?.disclosed_at?.slice(0, 10) || missing}</dd>
                <dt>开售时间</dt>
                <dd>{data?.sale_at?.slice(0, 10) || missing}</dd>
              </>
            ) : item.kind === "doll" ? (
              <>
                <dt>所属品牌</dt>
                <dd>{links("brand")}</dd>
                <dt>所属企划</dt>
                <dd>{links("project")}</dd>
                <dt>额外款</dt>
                <dd>
                  {variantLabel({ is_extra: item.extra }, "is_extra")}
                  {item.extra && data?.extra_type
                    ? " · " + data.extra_type
                    : ""}
                </dd>
                <dt>隐藏款</dt>
                <dd>{flag("is_secret")}</dd>
                <dt>吊卡</dt>
                <dd>{flag("is_carded")}</dd>
                <dt>盲盒款</dt>
                <dd>{flag("is_blind_box")}</dd>
                {data?.is_blind_box && (
                  <>
                    <dt>概率</dt>
                    <dd>{data.probability || "待补充"}</dd>
                  </>
                )}
              </>
            ) : (
              <>
                <dt>部件类型</dt>
                <dd>{item.type || missing}</dd>
                <dt>所属品牌</dt>
                <dd>{links("brand")}</dd>
                <dt>来源人偶</dt>
                <dd>{links("doll")}</dd>
                <dt>来源企划</dt>
                <dd>{links("project")}</dd>
              </>
            )}
          </dl>
        </div>
        <dl className="brand-stats">
          {stats.map(([name, count]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{count}</dd>
            </div>
          ))}
          <div>
            <dt>收藏</dt>
            <dd>{data?.favorite_count ?? "—"}</dd>
          </div>
        </dl>
        {item.kind === "doll" && (
          <div className="brand-intro">
            <strong>人偶简介</strong>
            {data?.description ? (
              <Introduction description={data.description} />
            ) : (
              missing
            )}
          </div>
        )}
      </section>
      {data && <Tags key={item.key} target={item.key} tags={data.tags ?? []} />}
      <div className="spread">
        <div>{item.kind === "part" ? specifications : relations}</div>
        <div>{item.kind === "part" ? relations : specifications}</div>
      </div>
    </>
  );
}
function ProjectRelations({
  c,
  item,
  dolls,
  parts,
}: {
  c: Catalog;
  item: Entry;
  dolls: Entry[];
  parts: Entry[];
}) {
  return (
    <>
      <RelatedCarousel c={c} source={item} kind="doll" rows={dolls} />
      <RelatedCarousel c={c} source={item} kind="part" rows={parts} />
      <PartSpecs c={c} rows={parts} />
    </>
  );
}
function DollRelations({
  c,
  item,
  data,
  parts,
  loading,
}: ProfileProps & { parts: Entry[] }) {
  const peers = c
    .ancestors(item)
    .filter((x) => x.kind === "project" && x.name !== "标签未定义")
    .flatMap((p) => c.below(p).filter((x) => x.kind === "doll" && x !== item));
  return (
    <>
      <RelatedCarousel
        c={c}
        source={item}
        kind="part"
        heading="组成部件"
        rows={parts}
      />
      <PartSpecs c={c} rows={parts} />
      <RelatedCarousel
        c={c}
        source={item}
        heading="同系列人偶"
        rows={peers}
        kind="doll"
      />
      <section>
        <h2>详情图片</h2>
        {data?.detail_images?.length ? (
          <div className="lineup">
            {data.detail_images.map((x) => (
              <Photo key={x.image_url} url={x.image_url} name={item.name} />
            ))}
          </div>
        ) : (
          <p className="related-empty">
            {loading ? <Loading inline /> : data ? "暂无图片" : "未能加载"}
          </p>
        )}
      </section>
    </>
  );
}
function PartRelations({ c, item, data, loading }: ProfileProps) {
  const all = c.ancestors(item).filter((i) => i.name !== "标签未定义");
  return (
    <>
      <RelatedCarousel
        c={c}
        kind="doll"
        source={item}
        heading="来源人偶"
        rows={all.filter((i) => i.kind === "doll")}
      />
      <RelatedCarousel
        c={c}
        kind="project"
        source={item}
        heading="来源企划"
        rows={all.filter((i) => i.kind === "project")}
      />
      {data ? (
        <RelatedCarousel
          c={c}
          kind="part"
          source={item}
          heading="相关版本"
          rows={c.resolve(
            (data.related_part_ids || []).map((i) => "part/" + i),
          )}
        />
      ) : (
        <section>
          <h2>相关版本</h2>
          {loading ? <Loading inline /> : "未能加载"}
        </section>
      )}
      <Link className="more" to={"/looks?part=" + item.key.slice(5)}>
        相关方案
        <I name="chevron-right" />
      </Link>
    </>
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
