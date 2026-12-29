import { useEffect, useRef, useState } from "react";
import * as D from "@radix-ui/react-dialog";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { normalize, type CommunityTag } from "./catalog";
import { Login, request, useAccount } from "./Work";
import { I, useSheetState } from "./ui/elements";
import { Button } from "./ui/button";
import { Loading } from "./ui/Loading";
import { ChoiceSheet } from "./ui/ChoiceSheet";
import "./tags.css";

type Named = { id: number; name: string };
type Options = {
  categories: Named[];
  options: (Named & { category_id: number })[];
};
function AddTag({
  path,
  done,
}: {
  path: string;
  done: (pending: boolean) => void;
}) {
  const list = useQuery<Options>({
    queryKey: ["tag-options", path],
    queryFn: () => request(path + "?choices=1"),
    retry: false,
    gcTime: 0,
  });
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  async function add(body: object) {
    setBusy(true);
    fail("");
    try {
      const result = await request(path, body);
      done(result.pending);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (list.isError)
    return <Button onClick={() => list.refetch()}>加载失败，重试</Button>;
  if (!list.data) return <Loading />;
  const { categories, options } = list.data;
  const rows = options.filter((t) =>
    normalize(t.name).includes(normalize(name)),
  );
  return (
    <fieldset disabled={busy} className="tag-add stack">
      <input
        type="search"
        aria-label="标签名称"
        placeholder="搜索或新建标签"
        value={name}
        maxLength={200}
        onChange={(e) => {
          setName(e.target.value);
          fail("");
        }}
      />
      {name.trim() && (
        <div className="tag-create">
          <ChoiceSheet
            label="标签类别"
            placeholder="选择类别"
            options={categories.map((c) => ({
              value: String(c.id),
              label: c.name,
            }))}
            value={category}
            onChange={setCategory}
          />
          <Button
            disabled={!category}
            onClick={() => add({ name, category_id: Number(category) })}
          >
            提交新词
          </Button>
        </div>
      )}
      {busy && <Loading inline />}
      {error && <small role="alert">{error}</small>}
      <div className="tag-options">
        {rows.map((t) => (
          <button
            key={t.id}
            className="choice-row"
            onClick={() => add({ tag_id: t.id })}
          >
            <span>#{t.name}</span>
            <small>
              {categories.find((c) => c.id === t.category_id)?.name}
            </small>
            <I name="plus" size={16} />
          </button>
        ))}
        {!rows.length && <p className="empty">没有匹配的已有标签</p>}
      </div>
    </fieldset>
  );
}
function TagChip({
  tag,
  vote,
  disabled,
  tap,
  more,
}: {
  tag: CommunityTag;
  vote: number;
  disabled: boolean;
  tap: () => void;
  more: () => void;
}) {
  const timer = useRef<number | undefined>(undefined);
  const held = useRef(false);
  function cancel() {
    window.clearTimeout(timer.current);
  }
  useEffect(() => cancel, []);
  function menu() {
    cancel();
    held.current = true;
    more();
  }
  return (
    <button
      className="chip tag-chip"
      disabled={disabled}
      aria-pressed={vote === 1}
      title={tag.category?.name}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        held.current = false;
        cancel();
        timer.current = window.setTimeout(menu, 520);
      }}
      onPointerCancel={cancel}
      onPointerLeave={cancel}
      onPointerUp={cancel}
      onContextMenu={(e) => {
        e.preventDefault();
        menu();
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          menu();
        }
      }}
      onClick={(e) => {
        if (!held.current || !e.detail) tap();
        held.current = false;
      }}
    >
      {tag.is_recommended && (
        <i aria-label="固定标签">
          <I name="pin" size={14} />
        </i>
      )}
      #{tag.name}
      <b>{tag.supports ?? "–"}</b>
    </button>
  );
}
export function Tags({
  target,
  tags,
}: {
  target: string;
  tags: CommunityTag[];
}) {
  const user = useAccount();
  const cache = useQueryClient();
  const path = `tags/${target}/`;
  const votes = useQuery<{ votes: Record<number, number> }>({
    queryKey: ["tag-votes", target, user?.name],
    enabled: !!user,
    queryFn: () => request(path),
    retry: false,
    gcTime: 0,
  });
  const [panel, show, panelOpen] = useSheetState<"add" | CommunityTag>("add");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const refresh = () =>
    Promise.all([
      votes.refetch(),
      cache.invalidateQueries({ queryKey: ["entry", target] }),
    ]);
  async function cast(tag: CommunityTag, value: number) {
    if (!user) {
      show(tag);
      return;
    }
    if (!votes.data || busy) return;
    setBusy(true);
    setNotice("");
    show(null);
    try {
      const url = `entity-tags/${tag.id}/vote/`;
      if (votes.data.votes[tag.id] === value)
        await request(url, undefined, "DELETE");
      else await request(url, { value }, "PUT");
      await refresh();
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const current =
    panel && panel !== "add" ? votes.data?.votes[panel.id] : undefined;
  return (
    <section aria-label="标签" className="community-tags">
      {tags.map((t) => (
        <TagChip
          key={t.id}
          tag={t}
          disabled={busy || (!!user && !votes.data)}
          vote={votes.data?.votes[t.id] ?? 0}
          tap={() => cast(t, 1)}
          more={() => show(t)}
        />
      ))}
      <button
        className="chip tag-more"
        onClick={() => {
          setNotice("");
          show("add");
        }}
      >
        <I name="plus" size={16} />
        添加标签
      </button>
      {busy && <Loading inline />}
      {notice && <small role="status">{notice}</small>}
      {user && votes.isError && (
        <button onClick={() => votes.refetch()}>读取投票失败，重试</button>
      )}
      <D.Root
        open={panelOpen}
        onOpenChange={(open) => {
          if (!open) show(null);
        }}
      >
        <D.Portal>
          <D.Overlay className="overlay" />
          <D.Content className="sheet stack" aria-describedby={undefined}>
            <div className="between">
              <D.Title>
                {!user
                  ? "登录后参与"
                  : panel === "add"
                    ? "添加标签"
                    : panel?.name}
              </D.Title>
              <D.Close asChild>
                <Button variant="ghost" size="icon" aria-label="关闭">
                  <I name="x" />
                </Button>
              </D.Close>
            </div>
            {!user ? (
              <Login />
            ) : panel === "add" ? (
              <AddTag
                path={path}
                done={(pending) => {
                  show(null);
                  if (pending) setNotice("新标签已提交，等待审核");
                  else void refresh();
                }}
              />
            ) : (
              panel &&
              (votes.isError ? (
                <Button onClick={() => votes.refetch()}>重试</Button>
              ) : !votes.data ? (
                <Loading />
              ) : (
                <>
                  <Button variant="outline" onClick={() => cast(panel, 1)}>
                    {current === 1 ? "撤回支持" : "支持"}
                  </Button>
                  <Button variant="ghost" onClick={() => cast(panel, -1)}>
                    {current === -1 ? "撤回点踩" : "点踩"}
                  </Button>
                </>
              ))
            )}
          </D.Content>
        </D.Portal>
      </D.Root>
    </section>
  );
}
