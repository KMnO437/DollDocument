import { useState } from "react";
import { Thumb } from "./Browse";
import { asset, type Catalog, type Detail, type Entry } from "./catalog";
import { I, Sheet } from "./ui/elements";
import { RelatedCarousel } from "./RelatedCarousel";
import "./brand.css";

export function BrandAvatar({ item }: { item: Entry }) {
  const [failed, setFailed] = useState(false);
  const url = item.image && asset(item.image);
  if (!url || failed)
    return (
      <span
        aria-label={item.kind === "brand" ? "暂无品牌头像" : "暂无图片"}
        role="img"
      >
        <Thumb item={{ ...item, image: undefined }} />
      </span>
    );
  return (
    <Sheet
      title={item.name}
      trigger={
        <button className="thumb" aria-label={"查看原图 " + item.name}>
          <img src={url} alt={item.name} onError={() => setFailed(true)} />
        </button>
      }
    >
      {() => <img className="full" src={url} alt={item.name} />}
    </Sheet>
  );
}

export function Introduction({ description }: { description: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span>
      {open ? description : description.slice(0, 100)}
      {description.length > 100 && (
        <button onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? "收起" : "… 展开"}
        </button>
      )}
    </span>
  );
}

export function BrandDetail({
  c,
  item,
  data,
  loading,
  rows,
}: {
  c: Catalog;
  item: Entry;
  data?: Detail;
  loading: boolean;
  rows: Entry[];
}) {
  const accounts =
    data?.accounts?.filter((a) => /^https?:\/\//i.test(a.url)) ?? [];
  const missing = loading ? (
    <span className="brand-loading" aria-label="加载中" />
  ) : (
    <span className="brand-muted">{data ? "暂无资料" : "未能加载"}</span>
  );
  const projects = rows.filter((x) => x.kind === "project");
  const dolls = rows.filter((x) => x.kind === "doll");
  const parts = rows.filter((x) => x.kind === "part");
  return (
    <div className="brand-detail">
      <section className="brand-profile">
        <BrandAvatar key={item.image} item={item} />
        <div className="min-w-0">
          <h1>{item.name}</h1>
          <dl className="brand-facts">
            <dt>成立时间</dt>
            <dd>
              {data?.established_at ? (
                <time dateTime={data.established_at}>
                  {new Date(data.established_at).toLocaleDateString("zh-CN", {
                    year: "numeric",
                    month: "long",
                    day: "numeric",
                    timeZone: "Asia/Shanghai",
                  })}
                </time>
              ) : (
                missing
              )}
            </dd>
            <dt>官方账号</dt>
            <dd>
              {accounts.length
                ? accounts.map(({ platform, url }) => (
                    <a
                      key={platform + url}
                      href={url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {platform}
                      <I name="arrow-up-right" size={13} />
                    </a>
                  ))
                : missing}
            </dd>
          </dl>
        </div>
        <dl className="brand-stats">
          <div>
            <dt>企划</dt>
            <dd>{projects.length}</dd>
          </div>
          <div>
            <dt>人偶</dt>
            <dd>{dolls.length}</dd>
          </div>
          <div>
            <dt>收藏</dt>
            <dd>{data?.favorite_count ?? "—"}</dd>
          </div>
        </dl>
        <div className="brand-intro">
          <strong>品牌简介</strong>
          {data?.description ? (
            <Introduction description={data.description} />
          ) : (
            missing
          )}
        </div>
      </section>
      {data?.tags?.length ? (
        <div className="tags">
          {data.tags.map((tag) => (
            <span key={tag.id}>#{tag.name}</span>
          ))}
        </div>
      ) : null}
      <RelatedCarousel c={c} source={item} kind="project" rows={projects} />
      <RelatedCarousel c={c} source={item} kind="doll" rows={dolls} />
      <RelatedCarousel c={c} source={item} kind="part" rows={parts} />
    </div>
  );
}
