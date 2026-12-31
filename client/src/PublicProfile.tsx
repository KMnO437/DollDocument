import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { Avatar, type Profile } from "./AccountHome";
import { LookCard, type Look } from "./Looks";
import type { Stock } from "./Personal";
import { asset, kinds, type Catalog, type Kind } from "./catalog";
import { request } from "./Work";
import { Button } from "./ui/button";
import { Loading } from "./ui/Loading";

const tabs = { plans: "发布的方案", edits: "编辑记录", warehouse: "公开仓库" };
type Tab = keyof typeof tabs;
type Edit = {
  id: number;
  kind: Kind;
  target_id: number | null;
  reviewed_at: string;
  action: "tag" | "create" | "edit";
};
function Pages<T extends { id: number }>({
  url,
  render,
  layout,
  empty,
}: {
  url: string;
  render: (row: T) => ReactNode;
  layout: string;
  empty: string;
}) {
  const [rows, setRows] = useState<T[]>([]);
  const [page, next] = useState(1);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, fail] = useState("");
  const [retry, again] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    fail("");
    request(url + (url.includes("?") ? "&" : "?") + "page=" + page).then(
      (data) => {
        if (!active) return;
        setRows((previous) =>
          page === 1 ? data.results : [...previous, ...data.results],
        );
        setMore(!!data.next);
        setLoading(false);
      },
      (e) => {
        if (active) {
          fail(e.message);
          setLoading(false);
        }
      },
    );
    return () => {
      active = false;
    };
  }, [url, page, retry]);
  return (
    <>
      <div className={layout}>{rows.map(render)}</div>
      {loading ? (
        <Loading />
      ) : error ? (
        <div role="alert">
          {error}
          <Button variant="ghost" onClick={() => again(retry + 1)}>
            重试
          </Button>
        </div>
      ) : more ? (
        <Button variant="outline" onClick={() => next(page + 1)}>
          加载更多
        </Button>
      ) : (
        !rows.length && <p className="empty">{empty}</p>
      )}
    </>
  );
}

export function PublicProfile({
  id,
  c,
  renderStock,
}: {
  id: string;
  c: Catalog;
  renderStock: (r: Stock) => ReactNode;
}) {
  const [profile, setProfile] = useState<Profile>();
  const [retry, again] = useState(0);
  const [error, fail] = useState(false);
  const { search } = useLocation();
  const selected = new URLSearchParams(search).get("tab");
  const tab: Tab =
    selected === "edits" ||
    (selected === "warehouse" && profile?.is_warehouse_public)
      ? selected
      : "plans";
  const root = "users/" + id + "/";
  useEffect(() => {
    let active = true;
    fail(false);
    request(root).then(
      (data) => {
        if (active) setProfile(data);
      },
      () => {
        if (active) fail(true);
      },
    );
    return () => {
      active = false;
    };
  }, [root, retry]);
  if (error)
    return (
      <div className="empty" role="alert">
        无法查看该用户的资料
        <Button variant="ghost" onClick={() => again(retry + 1)}>
          重试
        </Button>
      </div>
    );
  if (!profile) return <Loading />;
  return (
    <section className="public-profile">
      <div className="profile-heading">
        <Avatar src={profile.image_url && asset(profile.image_url)} />
        <div>
          <h1>{profile.nickname || `玩家 ${id}`}</h1>
          <small>UID {id}</small>
        </div>
      </div>
      {profile.signature && <p className="profile-bio">{profile.signature}</p>}
      <div className="shelf-switch">
        {(Object.keys(tabs) as Tab[])
          .filter((k) => k !== "warehouse" || profile.is_warehouse_public)
          .map((k) => (
            <Link
              key={k}
              replace
              to={"/users/" + id + "?tab=" + k}
              aria-current={k === tab ? "page" : undefined}
            >
              {tabs[k]}
            </Link>
          ))}
      </div>
      {tab === "plans" ? (
        <Pages<Look>
          key={tab}
          layout="look-grid"
          url={"outfits/?author=" + id}
          empty="还没有公开方案"
          render={(plan) => <LookCard key={plan.id} plan={plan} />}
        />
      ) : tab === "warehouse" ? (
        <Pages<Stock>
          key={tab}
          layout="stock-grid"
          url={root + "warehouse/"}
          empty="还没有公开记录"
          render={renderStock}
        />
      ) : (
        <Pages<Edit>
          key={tab}
          layout="public-edits"
          url={root + "edits/"}
          empty="还没有通过审核的编辑"
          render={(row) => {
            const item = c.map.get(row.kind + "/" + row.target_id);
            const body = (
              <>
                <small>
                  {row.action === "tag"
                    ? "添加标签"
                    : (row.action === "create" ? "新增" : "编辑") +
                      kinds[row.kind]}
                </small>
                <strong>
                  {item?.name || (row.target_id ? "目录待刷新" : "词条已下架")}
                </strong>
                <small>
                  {new Date(row.reviewed_at).toLocaleDateString("zh-CN")}
                </small>
              </>
            );
            return item ? (
              <Link key={row.id} to={"/entry/" + item.key}>
                {body}
              </Link>
            ) : (
              <div key={row.id}>{body}</div>
            );
          }}
        />
      )}
    </section>
  );
}
