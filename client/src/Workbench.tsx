import { relationContext } from "./relations";
import { useState, useEffect, useMemo } from "react";
import { Link, useLocation, useHistory } from "react-router-dom";
import { drafts } from "./workDraft";
import { find, kinds } from "./catalog";
import { Thumb } from "./Browse";
import { Button } from "./ui/button";
import { Sheet, I } from "./ui/elements";
import { ChoiceSheet, choices } from "./ui/ChoiceSheet";
import { SaveBar } from "./ui/SaveBar";
import {
  Load,
  Difference,
  statuses,
  type Props,
  type Revision,
  type Source,
} from "./Maintenance";

const initial = {
  tab: "edit",
  q: "",
  kind: "",
  status: "pending",
  action: "",
  order: "desc",
  page: 1,
};
type Filters = typeof initial;
type Page = {
  results: Revision[];
  ids: number[];
  count: number;
  pending_count: number;
};
const sessions = new Map<
  string,
  {
    filters: Filters;
    ids: number[];
    continuous: boolean;
    message: string;
    scroll: number;
  }
>();
function session(owner: string) {
  if (!sessions.has(owner))
    sessions.set(owner, {
      filters: initial,
      ids: [],
      continuous: false,
      message: "",
      scroll: 0,
    });
  return sessions.get(owner)!;
}
const time = (iso: string) =>
  new Date(iso).toLocaleString("zh-CN", { hour12: false });
const title = (r: Revision) =>
  r.kind === "tag"
    ? "新标签"
    : (r.before?.name ? "编辑" : "新增") + kinds[r.kind];
function Pager({
  count,
  page,
  to,
}: {
  count: number;
  page: number;
  to: (page: number) => void;
}) {
  const pages = Math.ceil(count / 20);
  return pages > 1 || page > 1 ? (
    <div className="between">
      <Button
        variant="ghost"
        disabled={page === 1}
        onClick={() => to(page - 1)}
      >
        上一页
      </Button>
      <small>
        {page} / {Math.max(pages, 1)} · 共 {count} 条
      </small>
      <Button
        variant="ghost"
        disabled={page >= pages}
        onClick={() => to(page + 1)}
      >
        下一页
      </Button>
    </div>
  ) : null;
}
export function Workbench(props: Props) {
  const { owner, c, staff, request } = props;
  const state = session(owner);
  const { search } = useLocation();
  const [filters, set] = useState(() =>
    search.includes("mine=1")
      ? { ...initial, tab: "mine", status: "" }
      : state.filters,
  );
  const { tab, page, q, kind, status, action, order } = filters;
  const [input, type] = useState(q);
  const [notice, notify] = useState(state.message);
  const [version, refresh] = useState(0);
  const [busy, lock] = useState(false);
  // Keep the last count while refreshing. A full-size loader or retry button
  // inside the tab would change its line height and overflow the tab strip.
  const [pendingCount, setPendingCount] = useState(0);
  useEffect(() => {
    if (!staff) return;
    let active = true;
    request("edits/?scope=queue&page=1&page_size=1").then(
      (page: Page) => {
        if (active) setPendingCount(page.pending_count);
      },
      () => {
        if (active) setPendingCount(0);
      },
    );
    return () => {
      active = false;
    };
  }, [staff, request, version, tab]);
  const local = drafts(owner);
  const editing = tab === "edit";
  const scope =
    tab === "audit" ? (status === "pending" ? "queue" : "all") : "mine";
  const path =
    "edits/?" +
    new URLSearchParams(
      editing
        ? { scope: "mine", page: "1", page_size: "1" }
        : {
            scope,
            page: String(page),
            page_size: "20",
            q,
            kind,
            status,
            action,
            order,
          },
    );
  function update(patch: Partial<Filters>) {
    state.scroll = 0;
    notify("");
    set((prev) => ({ ...prev, page: 1, ...patch }));
  }
  useEffect(() => {
    state.filters = filters;
    state.message = "";
  }, [filters, state]);
  useEffect(() => {
    if (input === q) return;
    const timer = setTimeout(() => update({ q: input }), 250);
    return () => clearTimeout(timer);
  }, [input, q]);
  const entries = useMemo(
    () => (editing ? find(c, kind, q, { metric: "", min: "", max: "" }) : []),
    [editing, c, kind, q],
  );
  const tabs = {
    edit: "资料编辑",
    mine: "我的提交",
    ...(staff ? { audit: "审核管理" } : {}),
  };
  return (
    <>
      <div className="tabs work-tabs">
        {Object.entries(tabs).map(([key, label]) => (
          <button
            key={key}
            disabled={busy}
            aria-pressed={key === tab}
            onClick={() => {
              type("");
              update({
                ...initial,
                tab: key,
                status: key === "audit" ? "pending" : "",
              });
            }}
          >
            {label}
            {key === "audit" && pendingCount > 0 && (
              <sup aria-hidden="true"> {pendingCount}</sup>
            )}
          </button>
        ))}
      </div>
      {tab === "mine" && local.length > 0 && (
        <details>
          <summary>本地草稿（{local.length}）</summary>
          {local.map(({ key, value }) => (
            <div key={key} className="between">
              <Link to={"/work/" + value.target + value.search}>
                {value.rows[0].data.name || "未命名"} · {value.rows.length} 条
              </Link>
              <Sheet
                title="删除本地草稿？"
                trigger={<Button variant="ghost">删除</Button>}
              >
                {(close) => (
                  <Button
                    onClick={() => {
                      localStorage.removeItem(key);
                      close();
                      refresh((n) => n + 1);
                    }}
                  >
                    确认删除
                  </Button>
                )}
              </Sheet>
            </div>
          ))}
        </details>
      )}
      <fieldset disabled={busy} className="stack">
        {!editing && (
          <div className="tabs work-tabs">
            {Object.entries({ ...statuses, "": "全部" }).map(([key, label]) => (
              <button
                key={key}
                aria-pressed={status === key}
                onClick={() => update({ status: key })}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        <input
          type="search"
          aria-label="搜索词条"
          value={input}
          onChange={(e) => type(e.target.value)}
          placeholder={
            editing ? "搜索词条名称、所属品牌或企划" : "搜索词条名称或提交人"
          }
        />
        <div className="review-filters">
          <ChoiceSheet
            label="词条类型"
            options={choices({
              "": "全部类型",
              ...kinds,
              ...(!editing ? { tag: "标签" } : {}),
            })}
            value={kind}
            onChange={(kind) => update({ kind })}
          />
          {!editing && (
            <>
              <ChoiceSheet
                label="修改类型"
                options={choices({
                  "": "全部操作",
                  create: "新增",
                  update: "修改",
                })}
                value={action}
                onChange={(action) => update({ action })}
              />
              <ChoiceSheet
                label="提交时间"
                options={choices({ desc: "最新优先", asc: "最早优先" })}
                value={order}
                onChange={(order) => update({ order })}
              />
            </>
          )}
        </div>
      </fieldset>
      {notice && (
        <p role="status" className="low">
          {notice}
        </p>
      )}
      {editing ? (
        <>
          {entries.slice((page - 1) * 20, page * 20).map((item) => {
            const { group, detail } = relationContext(c, item);
            return (
              <div key={item.key} className="row">
                <Link to={"/work/" + item.key}>
                  <Thumb item={item} />
                  <span className="min-w-0">
                    <strong>{item.name}</strong>
                    <small>
                      {[kinds[item.kind], group, detail]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                  </span>
                  <I name="chevron-right" />
                </Link>
              </div>
            );
          })}
          {!entries.length && <p className="empty">没有找到词条</p>}
          <Pager
            count={entries.length}
            page={page}
            to={(page) => update({ page })}
          />
        </>
      ) : (
        <Load<Page> key={path + version} path={path} request={request}>
          {(data) => (
            <Queue
              {...props}
              data={data}
              batch={scope === "queue"}
              busy={busy}
              lock={lock}
              done={(message) => {
                notify(message);
                refresh((n) => n + 1);
                updatePage();
              }}
              to={(page) => update({ page })}
              page={page}
            />
          )}
        </Load>
      )}
    </>
  );
  function updatePage() {
    set((prev) => ({ ...prev, page: 1 }));
  }
}
function Queue({
  data,
  batch,
  busy,
  lock,
  done,
  to,
  page,
  c,
  request,
  owner,
  refreshed,
}: Props & {
  data: Page;
  batch: boolean;
  busy: boolean;
  lock: (v: boolean) => void;
  done: (v: string) => void;
  page: number;
  to: (p: number) => void;
}) {
  const state = session(owner);
  const [multi, mode] = useState(false);
  const [selected, select] = useState<number[]>([]);
  const [comment, setComment] = useState("");
  const [progress, setProgress] = useState(0);
  const ids = data.results.map((row) => row.id);
  useEffect(() => {
    const main = document.querySelector("main#main-\\/work");
    if (main) main.scrollTop = state.scroll;
  }, [state]);
  async function decide(decision: "approve" | "reject") {
    lock(true);
    const errors: string[] = [];
    let count = 0;
    for (let i = 0; i < selected.length; i += 100) {
      const ids = selected.slice(i, i + 100);
      try {
        const { results } = await request("edits/batch/", {
          ids,
          decision,
          comment: decision === "reject" ? comment.trim() : "",
        });
        for (const r of results) {
          if (r.ok) count++;
          else errors.push(`#${r.id}：${r.error}`);
        }
        setProgress(i + ids.length);
      } catch (e) {
        errors.push((e as Error).message);
        break;
      }
    }
    lock(false);
    done(
      `已${decision === "approve" ? "通过" : "驳回"} ${count} 条` +
        (errors.length
          ? `，${selected.length - count} 条未确认处理。${errors.join("；")}`
          : ""),
    );
    if (count) refreshed();
  }
  const all = ids.every((id) => selected.includes(id));
  return (
    <>
      {batch && ids.length > 0 && (
        <div className="between review-toolbar">
          <small>
            {multi ? `已选 ${selected.length} 条` : `共 ${data.count} 条`}
          </small>
          {multi && (
            <>
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => select(all ? [] : ids)}
              >
                {all ? "取消全选" : "全选本页"}
              </Button>
              {data.count > ids.length && (
                <Button
                  disabled={busy}
                  variant="ghost"
                  onClick={() => select(data.ids)}
                >
                  全选结果
                </Button>
              )}
            </>
          )}
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => {
              mode(!multi);
              select([]);
            }}
          >
            {multi ? "取消" : "多选"}
          </Button>
        </div>
      )}
      {!ids.length && <p className="empty">暂无提交记录</p>}
      {data.results.map((row) => {
        const item = c.map.get(`${row.kind}/${row.target_id}`);
        const content = (
          <>
            <span className="min-w-0">
              <small>
                {title(row)} · {row.author}
              </small>
              <strong>{row.data.name}</strong>
              <small>{time(row.created_at)}</small>
              {(row.comment || row.summary) && (
                <div>{row.comment || row.summary}</div>
              )}
            </span>
            <span className="lineup shrink-0">
              {statuses[row.status]}
              {!multi && <I name="chevron-right" size={16} />}
            </span>
          </>
        );
        return (
          <article className="edit-record" key={row.id}>
            <div className="review-heading">
              {item && !multi && <Thumb item={item} />}
              {multi ? (
                <label className="review-pick">
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={selected.includes(row.id)}
                    onChange={(e) =>
                      select(
                        e.target.checked
                          ? [...selected, row.id]
                          : selected.filter((id) => id !== row.id),
                      )
                    }
                  />
                  <span className="between">{content}</span>
                </label>
              ) : (
                <Link
                  className="between"
                  to={"/work/review/" + row.id}
                  onClick={(e) => {
                    state.ids = data.ids;
                    state.scroll =
                      e.currentTarget.closest("main")?.scrollTop ?? 0;
                  }}
                >
                  {content}
                </Link>
              )}
            </div>
          </article>
        );
      })}
      {!multi && <Pager count={data.count} page={page} to={to} />}
      {multi && (
        <SaveBar>
          {busy ? (
            <p role="status">
              处理中 {progress}/{selected.length}
            </p>
          ) : (
            (["reject", "approve"] as const).map((decision) => {
              const reject = decision === "reject";
              const name = reject ? "驳回" : "通过";
              return (
                <Sheet
                  key={decision}
                  title={`确认${name} ${selected.length} 条修改？`}
                  trigger={
                    <Button
                      variant={reject ? "outline" : "default"}
                      disabled={!selected.length}
                    >
                      批量{name}（{selected.length}）
                    </Button>
                  }
                >
                  {(close) => (
                    <div className="stack">
                      {reject ? (
                        <textarea
                          aria-label="驳回原因"
                          placeholder="驳回原因"
                          maxLength={500}
                          value={comment}
                          onChange={(e) => setComment(e.target.value)}
                        />
                      ) : (
                        <p>通过后将立即发布。</p>
                      )}
                      <div className="edit-actions">
                        <Button variant="outline" onClick={close}>
                          取消
                        </Button>
                        <Button
                          disabled={reject && !comment.trim()}
                          onClick={() => {
                            close();
                            void decide(decision);
                          }}
                        >
                          确认{name}
                        </Button>
                      </div>
                    </div>
                  )}
                </Sheet>
              );
            })
          )}
        </SaveBar>
      )}
    </>
  );
}
export function ReviewPage(props: Props) {
  return (
    <Load<Revision>
      path={"edits/" + props.target.split("/")[1] + "/"}
      request={props.request}
    >
      {(row) => <Detail {...props} row={row} />}
    </Load>
  );
}
function Detail({
  row,
  c,
  staff,
  owner,
  request,
  refreshed,
}: Props & { row: Revision }) {
  const state = session(owner),
    history = useHistory();
  const index = state.ids.indexOf(row.id);
  const [continuous, toggle] = useState(state.continuous);
  const [comment, set] = useState("");
  const [busy, lock] = useState(false);
  const [error, fail] = useState("");
  const [full, show] = useState(false);
  const pending = row.status === "pending";
  async function decide(decision: string) {
    if (decision === "reject" && !comment.trim()) {
      fail("请填写驳回原因");
      return;
    }
    lock(true);
    try {
      await request(`edits/${row.id}/`, { decision, comment: comment.trim() });
      refreshed();
      const next = state.ids[index + 1];
      if (index >= 0) state.ids.splice(index, 1);
      if (
        continuous &&
        state.filters.tab === "audit" &&
        state.filters.status === "pending" &&
        index >= 0 &&
        next &&
        decision !== "withdraw"
      )
        history.replace("/work/review/" + next);
      else {
        state.message =
          decision === "approve"
            ? "已通过"
            : decision === "reject"
              ? "已驳回"
              : "已撤回";
        history.replace("/work");
      }
    } catch (e) {
      fail((e as Error).message);
      lock(false);
    }
  }
  return (
    <div className="stack">
      <div className="between">
        <strong>{row.data.name}</strong>
        <small>{statuses[row.status]}</small>
      </div>
      <small>
        {title(row)} · {row.author} · {time(row.created_at)}
      </small>
      {row.summary && <p className="edit-note">{row.summary}</p>}
      {row.kind === "tag" ? (
        <p>
          {kinds[row.data.kind]} · {row.data.target} · {row.data.category} · #
          {row.data.name}
        </p>
      ) : (
        <>
          {row.before?.name && (
            <Button variant="ghost" onClick={() => show(!full)}>
              {full ? "只看修改" : "查看完整资料"}
            </Button>
          )}
          <Load<Source>
            path={`edits/source/${row.kind}/${row.target_id}/`}
            request={request}
          >
            {({ choices }) => (
              <Difference
                edit={full ? { ...row, before: null } : row}
                c={c}
                choices={choices}
                request={request}
              />
            )}
          </Load>
        </>
      )}
      {row.reviewer && (
        <p className="edit-note">
          {row.reviewer} · {row.reviewed_at && time(row.reviewed_at)}
          <br />
          {row.comment}
        </p>
      )}
      {row.target_id > 0 && (
        <Button asChild variant="outline">
          <Link
            to={
              "/entry/" +
              (row.kind === "tag" ? row.data.kind : row.kind) +
              "/" +
              row.target_id
            }
          >
            查看词条
          </Link>
        </Button>
      )}
      {row.mine &&
        row.kind !== "tag" &&
        ["withdrawn", "rejected", "conflict"].includes(row.status) && (
          <Button asChild>
            <Link
              to={
                "/work/" + row.kind + "/" + row.target_id + "?resume=" + row.id
              }
            >
              修改重提
            </Link>
          </Button>
        )}
      {pending && row.mine && (
        <Sheet
          title="撤回这条提交？"
          trigger={
            <Button disabled={busy} variant="outline">
              撤回提交
            </Button>
          }
        >
          {(close) => (
            <Button
              onClick={() => {
                close();
                void decide("withdraw");
              }}
            >
              确认撤回
            </Button>
          )}
        </Sheet>
      )}
      {error && <p role="alert">{error}</p>}
      {index >= 0 && state.ids.length > 1 && (
        <div className="between">
          {[-1, 1].map((step) => (
            <Button
              key={step}
              variant="ghost"
              disabled={busy || !state.ids[index + step]}
              onClick={() =>
                history.replace("/work/review/" + state.ids[index + step])
              }
            >
              {step === 1 ? "下一条" : "上一条"}
            </Button>
          ))}
        </div>
      )}
      {staff && pending && (
        <>
          <label>
            审核意见
            <textarea
              rows={2}
              maxLength={500}
              value={comment}
              onChange={(e) => set(e.target.value)}
            />
          </label>
          {state.filters.tab === "audit" &&
            state.filters.status === "pending" && (
              <Button
                variant="ghost"
                aria-pressed={continuous}
                onClick={() => {
                  state.continuous = !continuous;
                  toggle(!continuous);
                }}
              >
                连续审核：{continuous ? "开" : "关"}
              </Button>
            )}
          <SaveBar>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => decide("reject")}
            >
              驳回
            </Button>
            <Button disabled={busy} onClick={() => decide("approve")}>
              通过
            </Button>
          </SaveBar>
        </>
      )}
    </div>
  );
}
