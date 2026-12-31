import { ImagePreview, WikiImage } from "./WikiImage";
import { SaveBar } from "./ui/SaveBar";
import { Loading } from "./ui/Loading";
import { ChoiceSheet, visibility } from "./ui/ChoiceSheet";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { useIonRouter } from "@ionic/react";
import { asset, normalize, type Catalog } from "./catalog";
import { useAccount, Login, request } from "./Work";
import { readImage } from "./readImage";
import { I, Sheet } from "./ui/elements";
import { Button } from "./ui/button";
import "./looks.css";

type Photo = {
  image_url?: string | null;
  image_content?: string;
  remove_image?: boolean;
};
type Line = Photo & {
  id?: number;
  part: number | null;
  custom_name: string;
  custom_type: string;
  description: string;
  quantity: number | null;
};
type Draft = Photo & {
  id?: number;
  updated_at?: string;
  mine?: boolean;
  name: string;
  description: string;
  is_public: boolean;
  items: Line[];
};
export type Look = Draft & {
  owner_id: number;
  id: number;
  author: string;
  mine: boolean;
  liked: boolean;
  saved: boolean;
  like_count: number | null;
  favorite_count: number;
};
type Page = { results: Look[]; next: string | null };
const empty: Draft = { name: "", description: "", is_public: true, items: [] };
const textError = (e: unknown) => (e as Error).message;

export default function Looks({ c, path }: { c: Catalog; path: string }) {
  const user = useAccount();
  const loc = useLocation();
  if (loc.pathname !== path) return null;
  const id = path.slice(7);
  const part = new URLSearchParams(loc.search).get("part");
  return (
    <div className="looks" key={path + (user ? "signed" : "guest")}>
      {id === "new" ? (
        user ? (
          <Composer c={c} initial={empty} />
        ) : (
          <Login />
        )
      ) : !user &&
        ["mine", "saved"].includes(
          new URLSearchParams(loc.search).get("scope") || "",
        ) ? (
        <Login />
      ) : id ? (
        <Detail id={id} c={c} />
      ) : (
        <Feed c={c} part={part} key={loc.search} />
      )}
    </div>
  );
}

function Picture({
  plan,
  line,
  cover,
  priority,
}: {
  plan: Draft;
  line?: Line;
  cover?: boolean;
  priority?: boolean;
}) {
  const photo = line || plan;
  const local = photo.image_content;
  const privatePath =
    !local && plan.id && (!plan.is_public || plan.mine) && photo.image_url
      ? `outfits/${plan.id}/photo/${line ? "?item=" + line.id : ""}`
      : "";
  const src = local
    ? "data:image/*;base64," + local
    : photo.remove_image || !photo.image_url
      ? ""
      : privatePath || asset(photo.image_url);
  if (!src) return <I name="shirt" size={30} />;
  const image = {
    src,
    alt: line?.custom_name || plan.name,
    version: plan.updated_at,
    request: privatePath ? request : undefined,
  };
  return cover ? (
    <ImagePreview {...image} className="look-cover" size={960} priority />
  ) : (
    <WikiImage {...image} size={line ? 128 : 384} priority={priority} />
  );
}

export function LookCard({
  plan,
  priority,
}: {
  plan: Look;
  priority?: boolean;
}) {
  return (
    <Link to={"/looks/" + plan.id} className="look-card">
      <div className="look-art">
        <Picture plan={plan} priority={priority} />
      </div>
      <strong>{plan.name}</strong>
      <small>{!plan.is_public ? "仅自己可见" : plan.author}</small>
      <div className="look-social">
        {plan.like_count !== null && (
          <span>
            <I name="heart" size={15} />
            {plan.like_count}
          </span>
        )}
        <span>
          <I name="bookmark" size={15} />
          {plan.favorite_count}
        </span>
      </div>
    </Link>
  );
}

function Feed({ c, part }: { c: Catalog; part: string | null }) {
  const user = useAccount();
  const initial = new URLSearchParams(useLocation().search).get("scope");
  const [scope, setScope] = useState(
    initial === "mine" || initial === "saved" ? initial : "popular",
  );
  const [input, setInput] = useState("");
  const [q, search] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Page>();
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    if (page === 1) setData(undefined);
    const params = new URLSearchParams({ scope, q, page: String(page) });
    if (scope === "popular") {
      params.set("sort", "popular");
      params.set("scope", "public");
    }
    if (part) params.set("part", part);
    request("outfits/?" + params)
      .then(
        (result: Page) => {
          if (active)
            setData((prev) =>
              page === 1
                ? result
                : {
                    ...result,
                    results: [...(prev?.results || []), ...result.results],
                  },
            );
        },
        (e) => {
          if (active) setError(textError(e));
        },
      )
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [page, part, scope, q, retry]);
  return (
    <>
      <div className="between">
        <h1>方案</h1>
        <Button asChild>
          <Link to="/looks/new">
            <I name="plus" size={18} />
            新建方案
          </Link>
        </Button>
      </div>
      {part && (
        <div className="look-context">
          <span>{c.map.get("part/" + part)?.name || "关联部件"}</span>
          <Button variant="ghost" asChild>
            <Link to="/looks">查看全部</Link>
          </Button>
        </div>
      )}
      <div className="look-tabs" role="group" aria-label="方案范围">
        {[
          ["popular", "热门"],
          ["public", "最新"],
          ...(user
            ? [
                ["mine", "我的方案"],
                ["saved", "已收藏"],
              ]
            : []),
        ].map(([value, title]) => (
          <button
            key={value}
            aria-pressed={scope === value}
            onClick={() => {
              setPage(1);
              setScope(value);
            }}
          >
            {title}
          </button>
        ))}
      </div>
      <form
        className="look-search"
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          search(input.trim());
        }}
      >
        <input
          type="search"
          aria-label="搜索方案"
          placeholder="搜索方案名称或介绍"
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            if (!e.target.value) {
              setPage(1);
              search("");
            }
          }}
        />
        <Button variant="ghost" size="icon" aria-label="搜索">
          <I name="search" />
        </Button>
      </form>
      <div className="look-grid">
        {data?.results.map((plan, index) => (
          <LookCard key={plan.id} plan={plan} priority={index === 0} />
        ))}
      </div>
      {loading ? (
        <Loading />
      ) : error ? (
        <p role="alert">
          {error}
          <Button variant="ghost" onClick={() => setRetry(retry + 1)}>
            重试
          </Button>
        </p>
      ) : data?.next ? (
        <Button variant="outline" onClick={() => setPage(page + 1)}>
          加载更多
        </Button>
      ) : data && !data.results.length ? (
        <p className="empty">
          {part || q
            ? "没找到相关方案"
            : scope === "saved"
              ? "还没有收藏的方案"
              : scope === "mine"
                ? "还没有创建方案"
                : "还没有公开方案"}
        </p>
      ) : null}
    </>
  );
}

function Detail({ c, id }: { c: Catalog; id: string }) {
  const user = useAccount();
  const router = useIonRouter();
  const [plan, setPlan] = useState<Look>();
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [version, reload] = useState(0);
  useEffect(() => {
    let active = true;
    setError("");
    setPlan(undefined);
    if (!/^\d{1,19}$/.test(id)) {
      setError("找不到这个方案");
      return;
    }
    request("outfits/" + id + "/").then(
      (data) => {
        if (active) setPlan(data);
      },
      (e) => {
        if (active) setError(textError(e));
      },
    );
    return () => {
      active = false;
    };
  }, [id, version]);
  if (!plan)
    return error ? (
      <p role="alert">
        暂时无法查看这个方案
        <Button onClick={() => reload(version + 1)} variant="ghost">
          重试
        </Button>
      </p>
    ) : (
      <Loading />
    );
  if (editing)
    return (
      <Composer
        c={c}
        initial={plan}
        cancel={() => setEditing(false)}
        saved={() => {
          setEditing(false);
          reload(version + 1);
        }}
      />
    );
  async function react(kind: "like" | "save", active: boolean) {
    setBusy(true);
    setError("");
    try {
      const changed = await request(`outfits/${id}/react/`, { kind, active });
      setPlan((prev) => prev && { ...prev, ...changed });
    } catch (e) {
      setError(textError(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="look-detail">
      {plan.image_url && <Picture plan={plan} cover />}
      <h1>{plan.name}</h1>
      <small>
        <Link className="more" to={"/users/" + plan.owner_id}>
          {plan.author}
        </Link>{" "}
        · {plan.is_public ? "公开" : "仅自己可见"}
      </small>
      {plan.description && <p>{plan.description}</p>}
      <div className="look-tools">
        {user ? (
          <>
            {plan.like_count !== null && (
              <Button
                variant="outline"
                aria-pressed={plan.liked}
                disabled={busy}
                onClick={() => react("like", !plan.liked)}
              >
                <I name="heart" size={17} />
                {plan.liked ? "已点赞" : "点赞"} {plan.like_count}
              </Button>
            )}
            <Button
              variant="outline"
              aria-pressed={plan.saved}
              disabled={busy}
              onClick={() => react("save", !plan.saved)}
            >
              <I name="bookmark" size={17} />
              {plan.saved ? "已收藏" : "收藏"} {plan.favorite_count}
            </Button>
          </>
        ) : (
          <Sheet
            title="参与方案互动"
            trigger={<Button variant="outline">登录后点赞或收藏</Button>}
          >
            {() => <Login />}
          </Sheet>
        )}
        {plan.mine && (
          <>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => setEditing(true)}
            >
              编辑方案
            </Button>
            <Sheet
              title="删除方案？"
              trigger={
                <Button variant="ghost" disabled={busy}>
                  删除
                </Button>
              }
            >
              {(close) => (
                <>
                  <p>将删除「{plan.name}」和这份方案清单。</p>
                  <Button
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await request(`plans/${id}/`, undefined, "DELETE");
                        close();
                        router.push("/looks", "root");
                      } catch (e) {
                        close();
                        setError(textError(e));
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    确认删除
                  </Button>
                </>
              )}
            </Sheet>
          </>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {plan.items.length > 0 && <h2>方案清单</h2>}
      {plan.items.map((line) => {
        const part = line.part ? c.map.get("part/" + line.part) : undefined;
        return (
          <div key={line.id} className="look-line">
            <div className="look-art">
              {part?.image ? (
                <WikiImage src={asset(part.image)} alt="" size={128} />
              ) : (
                <Picture plan={plan} line={line} />
              )}
            </div>
            <div>
              <small>
                {part?.type ||
                  line.custom_type ||
                  (line.part ? "部件" : "自定义")}
              </small>
              <strong>
                {part ? (
                  <Link to={"/entry/" + part.key}>{part.name}</Link>
                ) : (
                  line.custom_name || "部件已不可用"
                )}
                {line.quantity !== null ? " × " + line.quantity : ""}
              </strong>
              {line.description && <p>{line.description}</p>}
            </div>
          </div>
        );
      })}
    </article>
  );
}

function PhotoField({
  plan,
  line,
  change,
  setBusy,
}: {
  setBusy: (busy: boolean) => void;
  plan: Draft;
  line?: Line;
  change: (value: Photo) => void;
}) {
  const [error, setError] = useState("");
  const photo = line || plan;
  const present = !!(
    photo.image_content ||
    (photo.image_url && !photo.remove_image)
  );
  return (
    <div className="look-tools">
      {present && (
        <div className="look-art look-preview">
          <Picture plan={plan} line={line} />
        </div>
      )}
      <label className="look-upload">
        {line ? "条目照片" : "方案封面"}
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            setError("");
            setBusy(true);
            try {
              if (file.size > 10 * 1024 * 1024)
                throw Error("请选择 10 MiB 以内的照片");
              change({
                image_content: await readImage(file),
                remove_image: false,
              });
            } catch (err) {
              setError(textError(err));
            } finally {
              setBusy(false);
            }
          }}
        />
      </label>
      {present && (
        <Button
          type="button"
          variant="ghost"
          onClick={() =>
            change({ remove_image: true, image_content: undefined })
          }
        >
          移除图片
        </Button>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

function Composer({
  c,
  initial,
  cancel,
  saved,
}: {
  c: Catalog;
  initial: Draft;
  cancel?: () => void;
  saved?: () => void;
}) {
  const router = useIonRouter();
  const [plan, setPlan] = useState<Draft>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const parts = c.items.filter(
    (item) =>
      item.kind === "part" && c.search.get(item)?.includes(normalize(query)),
  );
  function update(changes: Partial<Draft>) {
    setPlan((prev) => ({ ...prev, ...changes }));
  }
  function add(part: number | null) {
    update({
      items: [
        ...plan.items,
        {
          part,
          custom_name: "",
          custom_type: "",
          description: "",
          quantity: null,
        },
      ],
    });
  }
  function change(index: number, changes: Partial<Line>) {
    setPlan((prev) => ({
      ...prev,
      items: prev.items.map((line, i) =>
        i === index ? { ...line, ...changes } : line,
      ),
    }));
  }
  function move(index: number, offset: number) {
    const items = [...plan.items];
    const [line] = items.splice(index, 1);
    if (offset) items.splice(index + offset, 0, line);
    update({ items });
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (new Blob([JSON.stringify(plan)]).size > 14 * 1024 * 1024)
        throw Error("照片总大小超出限制，请压缩后再试");
      const result = await request(
        plan.id ? `outfits/${plan.id}/` : "outfits/",
        plan,
        plan.id ? "PUT" : "POST",
      );
      if (saved) saved();
      else router.push("/looks/" + result.id, "root");
    } catch (err) {
      setError(textError(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="composer" onSubmit={submit}>
      <h1>{plan.id ? "编辑方案" : "新建方案"}</h1>
      <fieldset disabled={busy}>
        <label>
          方案名称
          <input
            required
            maxLength={200}
            value={plan.name}
            onChange={(e) => update({ name: e.target.value })}
          />
        </label>
        <label>
          介绍
          <textarea
            rows={3}
            value={plan.description}
            onChange={(e) => update({ description: e.target.value })}
          />
        </label>
        <PhotoField plan={plan} setBusy={setBusy} change={update} />
        <h2>方案清单</h2>
        {plan.items.map((line, index) => {
          const part = line.part ? c.map.get("part/" + line.part) : null;
          return (
            <div className="look-edit-row" key={line.id || "new" + index}>
              <div className="between">
                <strong>
                  {index + 1}.{" "}
                  {part?.name || (line.part ? "部件已不可用" : "自定义条目")}
                </strong>
                <div className="look-tools">
                  {[
                    [-1, "上移", "arrow-up"],
                    [1, "下移", "arrow-down"],
                    [0, "移除条目", "trash-2"],
                  ].map(([offset, label, icon]) => (
                    <Button
                      key={label}
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={String(label)}
                      disabled={
                        index + Number(offset) < 0 ||
                        index + Number(offset) >= plan.items.length
                      }
                      onClick={() => move(index, Number(offset))}
                    >
                      <I name={String(icon)} size={17} />
                    </Button>
                  ))}
                </div>
              </div>
              {!line.part && (
                <>
                  <label>
                    条目名称
                    <input
                      required
                      maxLength={200}
                      value={line.custom_name}
                      onChange={(e) =>
                        change(index, { custom_name: e.target.value })
                      }
                    />
                  </label>
                  <label>
                    分类
                    <input
                      maxLength={80}
                      value={line.custom_type}
                      onChange={(e) =>
                        change(index, { custom_type: e.target.value })
                      }
                    />
                  </label>
                  <PhotoField
                    plan={plan}
                    line={line}
                    setBusy={setBusy}
                    change={(photo) => change(index, photo)}
                  />
                </>
              )}
              <div className="look-fields">
                <label>
                  备注
                  <input
                    value={line.description}
                    onChange={(e) =>
                      change(index, { description: e.target.value })
                    }
                  />
                </label>
                <label>
                  数量
                  <input
                    type="number"
                    min={1}
                    max={2147483647}
                    value={line.quantity ?? ""}
                    onChange={(e) =>
                      change(index, {
                        quantity: e.target.value
                          ? Number(e.target.value)
                          : null,
                      })
                    }
                  />
                </label>
              </div>
            </div>
          );
        })}
        <div className="look-tools">
          <Sheet
            title="选择部件"
            trigger={
              <Button type="button" variant="outline">
                <I name="plus" size={16} />
                图鉴部件
              </Button>
            }
          >
            {(close) => (
              <div className="look-picker">
                <input
                  type="search"
                  placeholder="搜索名称或企划"
                  aria-label="搜索部件"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                {parts.map((item) => (
                  <button
                    type="button"
                    key={item.key}
                    onClick={() => {
                      add(Number(item.key.slice(5)));
                      close();
                    }}
                  >
                    {item.name}
                    <small>
                      {[item.type, ...c.ancestors(item).map((a) => a.name)]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                  </button>
                ))}
                {!parts.length && <p>没找到相关部件</p>}
              </div>
            )}
          </Sheet>
          <Button type="button" variant="outline" onClick={() => add(null)}>
            自定义条目
          </Button>
        </div>
        <label>
          可见范围
          <ChoiceSheet
            label="可见范围"
            value={plan.is_public ? "public" : "private"}
            onChange={(v) => update({ is_public: v === "public" })}
            options={visibility}
          />
        </label>
        <SaveBar error={error}>
          <Button type="submit">
            {busy ? (
              <Loading inline label="保存中" />
            ) : plan.is_public ? (
              "发布方案"
            ) : (
              "保存为私密"
            )}
          </Button>
          {cancel && (
            <Button type="button" variant="ghost" onClick={cancel}>
              取消
            </Button>
          )}
        </SaveBar>
      </fieldset>
    </form>
  );
}
