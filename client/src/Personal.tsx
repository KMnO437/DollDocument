import { ImagePreview, WikiImage } from "./WikiImage";
import { SaveBar } from "./ui/SaveBar";
import { Loading } from "./ui/Loading";
import { ChoiceSheet, choices } from "./ui/ChoiceSheet";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { useIonRouter } from "@ionic/react";
import {
  asset,
  kinds,
  normalize,
  symbols,
  type Catalog,
  type Entry,
} from "./catalog";
import { Login, request, useAccount } from "./Work";
import { Settings } from "./Settings";
import { PublicProfile } from "./PublicProfile";
import { AccountHome } from "./AccountHome";
import { RelatedCarousel } from "./RelatedCarousel";
import { Favorites, PlanPicker } from "./Actions";
import { readImage } from "./readImage";
import { Button } from "./ui/button";
import { I, Sheet } from "./ui/elements";
import "./personal.css";

const statuses = {
  wanted: "想要",
  deposit_paid: "已下定",
  full_paid: "已全款",
  owned: "已拥有",
  previously_owned: "曾拥有",
};
const categories = {
  doll: "人偶",
  part: "独立部件",
  project: "企划",
  custom: "自定义",
};
export type Stock = {
  id: number;
  target_type: keyof typeof categories;
  target_id: number | null;
  target_available: boolean;
  custom_name: string;
  custom_category: string;
  image_url: string | null;
  status: keyof typeof statuses;
  quantity: number;
  note: string;
  is_public: boolean;
};
type Shelf = { rows: Stock[]; visible: boolean };
const keyOf = (r: Stock) => `${r.target_type}/${r.target_id}`;

async function loadShelf(): Promise<Shelf> {
  const [profile, first] = await Promise.all([
    request("me/"),
    request("warehouse/"),
  ]);
  const rows: Stock[] = first.results;
  let page = 1,
    next = first.next;
  while (next) {
    const result = await request(`warehouse/?page=${++page}`);
    rows.push(...result.results);
    next = result.next;
  }
  return { rows: rows.reverse(), visible: profile.is_warehouse_public };
}

export default function Personal({ c, path }: { c: Catalog; path: string }) {
  const user = useAccount();
  const location = useLocation();
  if (location.pathname !== path) return null;
  return (
    <div className="work-area personal">
      {path === "/me" ? (
        <AccountHome />
      ) : path === "/settings" ? (
        <Settings />
      ) : path.startsWith("/users/") ? (
        <PublicProfile
          key={path}
          id={path.slice(7)}
          c={c}
          renderStock={(r) => <PublicStock key={r.id} r={r} c={c} />}
        />
      ) : !user ? (
        <Login />
      ) : path === "/favorites" ? (
        <Favorites c={c} />
      ) : (
        <Warehouse
          key={path}
          c={c}
          target={path.startsWith("/stock/") ? path.slice(7) : ""}
        />
      )}
    </div>
  );
}
export function QuickStock({
  c,
  item,
  done,
}: {
  c: Catalog;
  item: Entry;
  done: () => void;
}) {
  const [shelf, set] = useState<Shelf>();
  const [error, fail] = useState("");
  useEffect(() => {
    let active = true;
    loadShelf().then(
      (data) => {
        if (active) set(data);
      },
      (e) => {
        if (active) fail(e.message);
      },
    );
    return () => {
      active = false;
    };
  }, []);
  if (!shelf) return error ? <p>{error}</p> : <Loading />;
  const existing = shelf.rows.filter((row) => keyOf(row) === item.key);
  const owners =
    item.kind === "part"
      ? shelf.rows.filter(
          (row) =>
            row.status === "owned" &&
            row.target_type === "doll" &&
            item.parents.includes(keyOf(row)),
        )
      : [];
  return (
    <>
      <h3>加入仓库</h3>
      {existing.map((row) => (
        <small key={row.id}>
          {statuses[row.status]} · {row.quantity} 件
        </small>
      ))}
      {owners.map((row) => (
        <small key={row.id}>随人偶拥有 · {c.map.get(keyOf(row))?.name}</small>
      ))}
      <Editor shelf={shelf} entry={item} done={done} />
    </>
  );
}
function Warehouse({ c, target }: { c: Catalog; target: string }) {
  const router = useIonRouter();
  const [shelf, setShelf] = useState<Shelf>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [refresh, reload] = useState(0);
  const [status, setStatus] = useState("");
  const [kind, setKind] = useState("");
  const [grid, setGrid] = useState(true);
  const [partsOnly, setPartsOnly] = useState(false);
  const [search, setSearch] = useState("");
  useEffect(() => {
    let active = true;
    setError("");
    loadShelf().then(
      (data) => {
        if (active) setShelf(data);
      },
      (err) => {
        if (active) setError(err.message);
      },
    );
    return () => {
      active = false;
    };
  }, [refresh]);
  if (!shelf)
    return error ? (
      <div role="alert">
        {error}
        <Button onClick={() => reload(refresh + 1)}>重试</Button>
      </div>
    ) : (
      <Loading />
    );
  const entry = c.map.get(target);
  if (target) {
    if (target !== "custom/0" && (!entry || entry.kind === "brand"))
      return <p>这条资料已不可用</p>;
    return (
      <div className="stock-add">
        <h1>{entry ? "加入仓库" : "自定义入库"}</h1>
        {entry && (
          <>
            <strong>{entry.name}</strong>
            <small>
              {[
                kinds[entry.kind],
                ...c.ancestors(entry).map((a) => a.name),
              ].join(" · ")}
            </small>
          </>
        )}
        <Editor
          shelf={shelf}
          entry={entry}
          done={() => router.push("/warehouse", "root")}
        />
      </div>
    );
  }
  const visible = shelf.rows.filter((r) => {
    const item = r.target_available ? c.map.get(keyOf(r)) : undefined;
    return (
      (!kind || r.target_type === kind) &&
      (!status || r.status === status) &&
      normalize(
        [
          r.custom_name,
          r.custom_category,
          r.note,
          item && c.search.get(item),
        ].join(" "),
      ).includes(normalize(search))
    );
  });
  async function changePrivacy(value: boolean) {
    setBusy(true);
    setError("");
    try {
      const profile = await request(
        "me/",
        { is_warehouse_public: value },
        "PATCH",
      );
      setShelf(
        (prev) => prev && { ...prev, visible: profile.is_warehouse_public },
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="between stock-heading">
        <h1>我的仓库</h1>
        {!partsOnly && (
          <Sheet
            title="仓库可见性"
            trigger={
              <Button variant="ghost">
                {shelf.visible ? "部分公开" : "仅自己可见"}
                <I name="chevron-right" size={16} />
              </Button>
            }
          >
            {(close) => (
              <>
                <p>
                  {shelf.visible
                    ? "关闭后，访客看不到仓库。每条记录的公开设置会保留。"
                    : `开启后，标为公开的 ${shelf.rows.filter((r) => r.is_public).length} 条记录会展示给访客，包括照片、数量和备注。`}
                </p>
                <Button
                  disabled={busy}
                  onClick={() => {
                    close();
                    void changePrivacy(!shelf.visible);
                  }}
                >
                  {shelf.visible ? "关闭公开" : "开启公开"}
                </Button>
              </>
            )}
          </Sheet>
        )}
      </div>
      <div className="shelf-switch" role="group" aria-label="仓库视图">
        <button aria-pressed={!partsOnly} onClick={() => setPartsOnly(false)}>
          入库记录
        </button>
        <button aria-pressed={partsOnly} onClick={() => setPartsOnly(true)}>
          部件总览
        </button>
      </div>
      {partsOnly ? (
        <PartsView c={c} rows={shelf.rows} />
      ) : (
        <>
          {error && <p role="alert">{error}</p>}
          <div className="between">
            <Sheet
              title="新增入库"
              trigger={
                <Button>
                  <I name="plus" />
                  入库
                </Button>
              }
            >
              {(close) => (
                <div className="stock-actions" onClick={close}>
                  <Button asChild>
                    <Link to="/">
                      <I name="plus" />
                      从图鉴添加
                    </Link>
                  </Button>
                  <Button variant="outline" asChild>
                    <Link to="/stock/custom/0">自定义入库</Link>
                  </Button>
                </div>
              )}
            </Sheet>
            <Button variant="ghost" onClick={() => setGrid(!grid)}>
              {grid ? "列表" : "网格"}
            </Button>
          </div>
          {shelf.rows.length > 0 && (
            <>
              <div className="stock-filter">
                <input
                  type="search"
                  aria-label="搜索仓库"
                  placeholder="搜索名称或备注"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <ChoiceSheet
                  label="分类"
                  value={kind}
                  onChange={setKind}
                  options={choices({ "": "全部分类", ...categories })}
                />
                <ChoiceSheet
                  label="筛选状态"
                  value={status}
                  onChange={setStatus}
                  options={choices({ "": "全部状态", ...statuses })}
                />
              </div>
              <small aria-live="polite">
                {visible.length} 条记录 · 共{" "}
                {visible.reduce((sum, r) => sum + r.quantity, 0)} 件
              </small>
            </>
          )}
          {!visible.length && (
            <p className="empty">
              {shelf.rows.length ? "没有符合条件的记录" : "仓库还是空的"}
            </p>
          )}
          <div className={grid ? "stock-grid" : "stock-list"}>
            {visible.map((r, index) => {
              const { name, item, context } = stockInfo(c, r);
              return (
                <Sheet
                  key={r.id}
                  title={name}
                  trigger={
                    <button className="stock-row">
                      <StockContent
                        {...{ r, item, name, context, grid }}
                        showPublic={shelf.visible}
                        priority={index === 0}
                      />
                    </button>
                  }
                >
                  {(close) => (
                    <RecordView
                      name={name}
                      c={c}
                      shelf={shelf}
                      entry={item}
                      row={r}
                      done={(saved) => {
                        close();
                        setShelf(
                          (prev) =>
                            prev && {
                              ...prev,
                              rows: [
                                ...(saved ? [saved] : []),
                                ...prev.rows.filter(
                                  (x) => x.id !== r.id && x.id !== saved?.id,
                                ),
                              ],
                            },
                        );
                      }}
                    />
                  )}
                </Sheet>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}

// Only direct catalog links describe a doll's components. They carry no unit count.
function stockInfo(c: Catalog, r: Stock) {
  const item = r.target_available ? c.map.get(keyOf(r)) : undefined;
  const name =
    r.custom_name ||
    item?.name ||
    (r.target_available ? "目录待刷新" : "已下架");
  const context = item
    ? c
        .ancestors(item)
        .filter((a) => a.name !== "标签未定义" && a.name !== item.name)
        .map((a) => a.name)
        .join(" · ")
    : r.custom_category;
  return { item, name, context };
}
function StockContent({
  r,
  item,
  name,
  context,
  grid,
  priority,
  showPublic = false,
  visitor = false,
}: ReturnType<typeof stockInfo> & {
  r: Stock;
  grid: boolean;
  priority?: boolean;
  showPublic?: boolean;
  visitor?: boolean;
}) {
  const size = grid ? 384 : 128;
  return (
    <>
      <div className="stock-thumb">
        {item?.image ? (
          <WikiImage
            src={asset(item.image)}
            alt=""
            size={size}
            priority={priority}
          />
        ) : r.image_url ? (
          <WikiImage
            src={visitor ? asset(r.image_url) : `warehouse/${r.id}/preview/`}
            request={visitor ? undefined : request}
            size={size}
            priority={priority}
            previewRevision={r}
            alt={visitor ? "" : "自定义图片"}
          />
        ) : (
          <I name={item ? symbols[item.kind] : "box"} size={23} />
        )}
      </div>
      <div>
        <small>
          {[categories[r.target_type], context].filter(Boolean).join(" · ")}
        </small>

        <strong>{name}</strong>
        <span>
          {statuses[r.status]} · {r.quantity} 件
          {r.is_public && showPublic && r.target_available ? " · 公开" : ""}
        </span>
        {!grid && r.note && <p>{r.note}</p>}
      </div>
    </>
  );
}
function PublicStock({ c, r }: { c: Catalog; r: Stock }) {
  const info = stockInfo(c, r);
  return (
    <Sheet
      title={info.name}
      trigger={
        <button className="stock-row">
          <StockContent {...info} r={r} grid visitor />
        </button>
      }
    >
      {() => (
        <>
          <div className="stock-list">
            <div className="stock-row">
              <StockContent {...info} r={r} grid={false} visitor />
            </div>
          </div>
          {info.item && (
            <Link className="more" to={"/entry/" + info.item.key}>
              查看词条
            </Link>
          )}
        </>
      )}
    </Sheet>
  );
}
function RecordView({
  name,
  c,
  ...props
}: Parameters<typeof Editor>[0] & { name: string; c: Catalog; row: Stock }) {
  const [editing, set] = useState(false);
  const { row, entry } = props;
  if (editing) return <Editor {...props} />;
  return (
    <div className="record-detail">
      {row.image_url ? (
        <ImagePreview
          className="record-photo"
          src={`warehouse/${row.id}/preview/`}
          request={request}
          alt={name}
          size={960}
          priority
        />
      ) : entry?.image ? (
        <ImagePreview
          className="record-photo"
          src={asset(entry.image)}
          alt={name}
          size={960}
          priority
        />
      ) : null}
      <p>
        {statuses[row.status]} · {row.quantity} 件
      </p>
      <p>备注　{row.note || "暂无备注"}</p>
      <small>
        {row.is_public && props.shelf.visible && row.target_available
          ? "公开"
          : "仅自己可见"}
      </small>
      {entry && (
        <>
          <Link className="more" to={"/entry/" + entry.key}>
            查看图鉴资料 ›
          </Link>
          {entry.kind === "doll" && (
            <RelatedCarousel
              c={c}
              kind="part"
              heading="组成部件"
              rows={c.below(entry).filter((x) => x.kind === "part")}
            />
          )}
          <Sheet
            title="加入方案"
            trigger={<Button variant="outline">加入方案</Button>}
          >
            {(close) => <PlanPicker c={c} item={entry} done={close} />}
          </Sheet>
        </>
      )}
      <Button onClick={() => set(true)}>编辑记录</Button>
    </div>
  );
}
function PartsView({ c, rows }: { c: Catalog; rows: Stock[] }) {
  const [source, setSource] = useState("");
  const [status, setStatus] = useState("");
  const [text, setText] = useState("");
  const query = normalize(text);
  const groups = new Map<Entry, Stock[]>();
  const missing: Entry[] = [];
  for (const row of rows) {
    if (
      !row.target_available ||
      (source && row.target_type !== source) ||
      (status && row.status !== status)
    )
      continue;
    const owner = c.map.get(keyOf(row));
    if (!owner || (owner.kind !== "part" && owner.kind !== "doll")) continue;
    const parts =
      owner.kind === "part"
        ? [owner]
        : c.below(owner).filter((item) => item.kind === "part");
    const matchesOwner = normalize(owner.name).includes(query);
    if (!parts.length && matchesOwner && !missing.includes(owner))
      missing.push(owner);
    for (const part of parts) {
      if (
        !matchesOwner &&
        !normalize([part.name, part.type].join(" ")).includes(query)
      )
        continue;
      const sources = groups.get(part) ?? [];
      sources.push(row);
      groups.set(part, sources);
    }
  }
  return (
    <section className="parts-view" aria-label="部件浏览">
      <div className="stock-filter">
        <input
          type="search"
          aria-label="搜索部件或人偶"
          placeholder="搜索部件或人偶"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <ChoiceSheet
          label="部件来源"
          value={source}
          onChange={setSource}
          options={choices({
            "": "全部来源",
            doll: "人偶内含",
            part: "独立入库",
          })}
        />
        <ChoiceSheet
          label="来源状态"
          value={status}
          onChange={setStatus}
          options={choices({ "": "全部状态", ...statuses })}
        />
      </div>
      <small aria-live="polite">{groups.size} 种部件 · 仅浏览</small>
      {Array.from(groups, ([part, sources]) => (
        <div className="stock-row" key={part.key}>
          <div className="stock-thumb">
            {part.image ? (
              <WikiImage src={asset(part.image)} alt="" size={128} />
            ) : (
              <I name="box" />
            )}
          </div>
          <div>
            <small>{part.type || "部件"}</small>
            <strong>
              <Link to={"/entry/" + part.key}>{part.name}</Link>
            </strong>
            {sources.map((row) => (
              <p key={row.id}>
                {row.target_type === "part" ? (
                  <>
                    独立入库 · {statuses[row.status]} {row.quantity} 件
                  </>
                ) : (
                  <>
                    来自{" "}
                    <Link to={"/entry/" + keyOf(row)}>
                      {c.map.get(keyOf(row))?.name}
                    </Link>{" "}
                    · {statuses[row.status]} {row.quantity} 只人偶
                  </>
                )}
              </p>
            ))}
          </div>
        </div>
      ))}
      {missing.length > 0 && (
        <div className="missing-parts">
          <small>暂未收录组成部件</small>
          {missing.map((doll) => (
            <Link key={doll.key} to={"/entry/" + doll.key}>
              {doll.name}
            </Link>
          ))}
        </div>
      )}
      {!groups.size && !missing.length && (
        <p className="empty">没有符合条件的部件</p>
      )}
    </section>
  );
}

function Editor({
  shelf,
  entry,
  row,
  done,
}: {
  shelf: Shelf;
  entry?: Entry;
  row?: Stock;
  done: (saved?: Stock) => void;
}) {
  const [status, setStatus] = useState<string>(row?.status || "owned");
  const [quantity, setQuantity] = useState(String(row?.quantity ?? 1));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const custom = row ? row.target_type === "custom" : !entry;
  const key = row ? keyOf(row) : entry?.key;
  const merge =
    !custom &&
    shelf.rows.find(
      (r) => r.id !== row?.id && keyOf(r) === key && r.status === status,
    );
  const remove = !!row && quantity !== "" && Number(quantity) === 0;
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fields = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      const file = fields.get("photo") as File | null;
      if (file && file.size > 10 * 1024 * 1024)
        throw Error("请选择 10 MiB 以内的图片");
      const body = remove
        ? { quantity: 0 }
        : {
            status,
            quantity: Number(quantity),
            ...(!row && {
              target_type: entry?.kind || "custom",
              target_id: entry ? Number(entry.key.split("/")[1]) : null,
            }),
            ...(!merge && {
              note: fields.get("note"),
              is_public: fields.has("public"),
            }),
            ...(custom && {
              custom_name: fields.get("name"),
              custom_category: fields.get("category"),
              remove_image: fields.has("remove"),
              ...(file?.size && { image_content: await readImage(file) }),
            }),
          };
      const saved = await request(
        row ? `warehouse/${row.id}/` : "warehouse/",
        body,
        row ? "PATCH" : "POST",
      );
      done(remove ? undefined : saved);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="stock-form" onSubmit={save}>
      <fieldset disabled={busy}>
        <div className="stock-pair">
          <label>
            状态
            <ChoiceSheet
              label="状态"
              value={status}
              onChange={setStatus}
              options={choices(statuses)}
            />
          </label>
          <label>
            数量
            <input
              required
              type="number"
              inputMode="numeric"
              min={row ? 0 : 1}
              max={2147483647}
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
            />
          </label>
        </div>
        {remove ? (
          <p role="alert">将移除这条仓库记录，无法撤销。</p>
        ) : merge ? (
          <p>
            已有 {merge.quantity} 件，合并后共{" "}
            {merge.quantity + Number(quantity)} 件。保留目标记录的备注及
            {merge.is_public ? "公开" : "私密"}设置。
          </p>
        ) : (
          <>
            {custom && (
              <>
                <label>
                  名称
                  <input
                    name="name"
                    required
                    maxLength={200}
                    defaultValue={row?.custom_name}
                  />
                </label>
                <label>
                  自定义分类
                  <input
                    name="category"
                    maxLength={80}
                    defaultValue={row?.custom_category}
                  />
                </label>
                <label>
                  {row?.image_url ? "更换照片" : "照片"}
                  <input
                    type="file"
                    name="photo"
                    accept="image/jpeg,image/png,image/webp"
                  />
                </label>
                {row?.image_url && (
                  <label>
                    <input type="checkbox" name="remove" />
                    移除照片
                  </label>
                )}
              </>
            )}
            <details open={!!row || custom}>
              <summary>更多信息</summary>
              <label>
                备注
                <textarea
                  name="note"
                  placeholder="购买渠道、收纳位置…"
                  defaultValue={row?.note}
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  name="public"
                  defaultChecked={row?.is_public}
                />
                随仓库公开此条及备注
              </label>
              {!shelf.visible && <small>当前仓库仅自己可见</small>}
            </details>
          </>
        )}
        <SaveBar error={error}>
          {row && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => setQuantity(remove ? String(row.quantity) : "0")}
            >
              {remove ? "取消移除" : "移除"}
            </Button>
          )}
          <Button type="submit">
            {busy ? (
              <Loading inline label="保存中" />
            ) : remove ? (
              "确认移除"
            ) : merge ? (
              "确认合并"
            ) : row ? (
              "保存修改"
            ) : (
              "确认入库"
            )}
          </Button>
        </SaveBar>
      </fieldset>
    </form>
  );
}
