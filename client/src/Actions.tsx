import { useState, lazy, Suspense } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Login, request, useAccount } from "./Work";
import {
  kinds,
  normalize,
  useKeys,
  update,
  type Catalog,
  type Entry,
} from "./catalog";
import { Button } from "./ui/button";
import { I } from "./ui/elements";
import { EntityCard } from "./RelatedCarousel";
import "./actions.css";
const QuickStock = lazy(() =>
  import("./Personal").then((m) => ({ default: m.QuickStock })),
);
type Favorite = { id: number; target_type: string; target_id: number };
type Plan = { id: number; name: string; parts: number[]; is_public: boolean };
async function pages<T>(path: string) {
  const rows: T[] = [];
  for (let i = 1; ; i++) {
    const result = await request(
      path + (path.includes("?") ? "&" : "?") + "page=" + i,
    );
    rows.push(...result.results);
    if (!result.next) return rows;
  }
}
function useFavorites() {
  const user = useAccount();
  return useQuery({
    queryKey: ["favorites", user?.name],
    enabled: !!user,
    queryFn: () => pages<Favorite>("favorites/"),
    gcTime: 0,
    retry: false,
  });
}
const keyOf = (f: Favorite) => f.target_type + "/" + f.target_id;
export function Favorites({ c }: { c: Catalog }) {
  const list = useFavorites();
  const [kind, set] = useState("");
  const rows = c
    .resolve((list.data ?? []).map(keyOf).reverse())
    .filter((i) => !kind || i.kind === kind);
  return (
    <>
      <div className="between">
        <h1>我的收藏</h1>
        <Link to="/looks?scope=saved">收藏的方案 ›</Link>
      </div>
      <div className="tabs">
        {Object.entries({ "": "全部", ...kinds }).map(([k, label]) => (
          <button key={k} aria-pressed={kind === k} onClick={() => set(k)}>
            {label}
          </button>
        ))}
      </div>
      {list.isError ? (
        <Button onClick={() => list.refetch()}>加载失败，重试</Button>
      ) : list.isPending ? (
        <p>加载中…</p>
      ) : rows.length ? (
        <div className="entity-grid">
          {rows.map((item) => (
            <EntityCard key={item.key} item={item} c={c} />
          ))}
        </div>
      ) : (
        <p className="empty">还没有收藏的资料</p>
      )}
    </>
  );
}
type Mode = "menu" | "favorite" | "stock" | "plan";
type Props = { c: Catalog; item: Entry };
function QuickCompare({ item }: { item: Entry }) {
  const selected = useKeys("compare");
  const included = selected.includes(item.key);
  return (
    <Button
      variant="ghost"
      disabled={!included && selected.length >= 4}
      onClick={() =>
        update(
          "compare",
          included
            ? selected.filter((k) => k !== item.key)
            : [...selected, item.key],
        )
      }
    >
      {included ? "移出对比" : selected.length >= 4 ? "对比已满" : "加入对比"}
    </Button>
  );
}
export function Actions({
  c,
  item,
  quick = false,
}: { quick?: boolean } & Props) {
  const user = useAccount();
  const [mode, set] = useState<Mode>();
  const [notice, show] = useState("");
  const brand = item.kind === "brand";
  function done(msg: string) {
    set(undefined);
    show(msg);
    setTimeout(() => show(""), 2600);
  }
  const actions = (
    <>
      <FavoriteButton item={item} login={() => set("favorite")} />
      {!brand && (
        <>
          <Button variant="outline" onClick={() => set("plan")}>
            加入方案
          </Button>
          <Button onClick={() => set("stock")}>加入仓库</Button>
        </>
      )}
    </>
  );
  return (
    <>
      <Dialog.Root
        open={!!mode}
        onOpenChange={(open) => {
          if (!open) set(undefined);
        }}
      >
        {quick ? (
          <Dialog.Trigger asChild>
            <button
              className="quick-trigger"
              aria-label={"更多操作 " + item.name}
              onClick={() => set("menu")}
            >
              •••
            </button>
          </Dialog.Trigger>
        ) : (
          <div className={brand ? "brand-save" : "action-dock"}>{actions}</div>
        )}
        {mode && (
          <Dialog.Portal>
            <Dialog.Overlay className="overlay" />
            <Dialog.Content className="sheet" aria-describedby={undefined}>
              <div className="between">
                <Dialog.Title>{item.name}</Dialog.Title>
                <Dialog.Close asChild>
                  <Button size="icon" variant="ghost" aria-label="关闭">
                    <I name="x" />
                  </Button>
                </Dialog.Close>
              </div>
              {mode === "menu" ? (
                <div className="action-menu">
                  {actions}
                  {!brand &&
                    Object.keys(c.metrics).some(
                      (key) => key in item.fields,
                    ) && <QuickCompare item={item} />}
                </div>
              ) : !user ? (
                <Login />
              ) : mode === "favorite" ? (
                <FavoriteButton item={item} login={() => {}} />
              ) : mode === "stock" ? (
                <Suspense fallback={<p>加载中…</p>}>
                  <QuickStock
                    c={c}
                    item={item}
                    done={() => done("已加入仓库")}
                  />
                </Suspense>
              ) : (
                <PlanPicker item={item} c={c} done={done} />
              )}
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </Dialog.Root>
      {notice && (
        <div role="status" className="action-toast">
          {notice}
        </div>
      )}
    </>
  );
}
function FavoriteButton({ item, login }: { item: Entry; login: () => void }) {
  const user = useAccount();
  const list = useFavorites();
  const cache = useQueryClient();
  const saved = list.data?.find((f) => keyOf(f) === item.key);
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  async function toggle() {
    if (!user) return login();
    if (list.isError) {
      await list.refetch();
      return;
    }
    setBusy(true);
    fail("");
    try {
      if (saved)
        await request("favorites/" + saved.id + "/", undefined, "DELETE");
      else
        await request("favorites/", {
          target_type: item.kind,
          target_id: Number(item.key.split("/")[1]),
        });
      await Promise.all([
        list.refetch(),
        cache.invalidateQueries({ queryKey: ["entry", item.key] }),
      ]);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      <Button
        className="save-action"
        variant="ghost"
        aria-pressed={!!saved}
        disabled={busy || (!!user && list.isPending)}
        onClick={toggle}
      >
        <I name="bookmark" />
        {list.isError ? "重试" : saved ? "已收藏" : "收藏"}
      </Button>
      {error && <small role="alert">{error}</small>}
    </div>
  );
}
export function PlanPicker({
  c,
  item,
  done,
}: Props & { done: (message: string) => void }) {
  const direct = item.kind === "part";
  const options = direct
    ? [item]
    : c.descendants(item).filter((p) => p.kind === "part");
  const id = (p: Entry) => Number(p.key.slice(5));
  const [parts, choose] = useState<number[]>(direct ? [id(item)] : []);
  const [step, next] = useState<"parts" | "select" | "new">(
    direct ? "select" : "parts",
  );
  const [query, search] = useState("");
  const [plans, pick] = useState<number[]>([]);
  const [name, rename] = useState("");
  const [visible, publish] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  const user = useAccount();
  const list = useQuery({
    queryKey: ["picker", user?.name],
    queryFn: () => pages<Plan>("outfits/?scope=mine"),
    enabled: step === "select",
    gcTime: 0,
    staleTime: 0,
    retry: false,
  });
  const toggle = (ids: number[], n: number) =>
    ids.includes(n) ? ids.filter((x) => x !== n) : [...ids, n];
  const filtered = options.filter((p) =>
    c.search.get(p)?.includes(normalize(query)),
  );
  async function save() {
    setBusy(true);
    fail("");
    try {
      if (step === "new")
        await request("outfits/", {
          name: name.trim(),
          is_public: visible,
          items: parts.map((part) => ({ part })),
        });
      else await request("outfits/append/", { plans, parts });
      done(step === "new" ? "已创建「" + name.trim() + "」" : "已加入方案");
    } catch (e) {
      fail((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <fieldset className="plan-pick" disabled={busy}>
      {step === "parts" ? (
        <>
          <h3>选择组成部件</h3>
          {options.length ? (
            <>
              <input
                type="search"
                placeholder="搜索部件"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              <button
                onClick={() =>
                  choose(
                    filtered.every((p) => parts.includes(id(p)))
                      ? parts.filter((n) => !filtered.some((p) => id(p) === n))
                      : [...new Set([...parts, ...filtered.map(id)])],
                  )
                }
              >
                {filtered.every((p) => parts.includes(id(p)))
                  ? "取消全选"
                  : "全选"}
              </button>
              <div>
                {filtered.map((p) => (
                  <label key={p.key}>
                    <input
                      type="checkbox"
                      checked={parts.includes(id(p))}
                      onChange={() => choose(toggle(parts, id(p)))}
                    />
                    {p.name} · {p.type}
                  </label>
                ))}
              </div>
              <Button disabled={!parts.length} onClick={() => next("select")}>
                下一步 · 已选 {parts.length} 件
              </Button>
            </>
          ) : (
            <p>暂无可选部件</p>
          )}
        </>
      ) : step === "select" ? (
        <>
          {!direct && (
            <button onClick={() => next("parts")}>
              ‹ 已选 {parts.length} 件
            </button>
          )}
          <Button variant="outline" onClick={() => next("new")}>
            ＋ 新建方案
          </Button>
          {list.isError ? (
            <button onClick={() => list.refetch()}>加载失败，重试</button>
          ) : list.isPending ? (
            <p>正在读取方案…</p>
          ) : (
            <div>
              {list.data.map((p) => (
                <label key={p.id}>
                  <input
                    type="checkbox"
                    checked={plans.includes(p.id)}
                    onChange={() => pick(toggle(plans, p.id))}
                  />
                  {p.name}
                  <small>
                    {!p.is_public && "私密 "}
                    {p.parts?.some((n) => parts.includes(n)) &&
                      "已包含，勾选后重复加入"}
                  </small>
                </label>
              ))}
            </div>
          )}
          {!!list.data?.length && (
            <Button disabled={!plans.length} onClick={save}>
              确认加入
            </Button>
          )}
        </>
      ) : (
        <>
          <button onClick={() => next("select")}>‹ 选择方案</button>
          <input
            aria-label="方案名称"
            placeholder="方案名称"
            maxLength={100}
            value={name}
            onChange={(e) => rename(e.target.value)}
          />
          <label>
            可见范围
            <select
              value={visible ? "public" : "private"}
              onChange={(e) => publish(e.target.value === "public")}
            >
              <option value="public">公开</option>
              <option value="private">仅自己可见</option>
            </select>
          </label>
          <Button disabled={!name.trim()} onClick={save}>
            创建并加入
          </Button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </fieldset>
  );
}
