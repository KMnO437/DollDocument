import { Loading } from "./ui/Loading";
import { lazy, Suspense, useState, useSyncExternalStore } from "react";
import { Link, useLocation } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Capacitor, CapacitorHttp } from "@capacitor/core";
import { asset, kinds, type Catalog } from "./catalog";
import { Button } from "./ui/button";
import { I } from "./ui/elements";
import "./work.css";

const Maintenance = lazy(() =>
  import("./Maintenance").then((m) => ({ default: m.Maintenance })),
);
type Account = { name: string; token: string; staff: boolean };
// Never put login tickets or review data in the offline catalog cache.
let account: Account | null = null;
const listeners = new Set<() => void>();
function subscribe(callback: () => void) {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}
function change(next: Account | null) {
  account = next;
  listeners.forEach((fn) => fn());
}
function message(data: unknown): string {
  if (typeof data === "string") return data;
  if (data && typeof data === "object")
    return Object.values(data).map(message).join("；");
  return "";
}
export async function request(
  path: string,
  body?: unknown,
  method = body === undefined ? "GET" : "POST",
) {
  const active = account;
  const url = asset("/api/v1/" + path);
  const headers: Record<string, string> = { Accept: "application/json" };
  if (active) headers.Authorization = "Bearer " + active.token;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  let status, data;
  try {
    if (Capacitor.isNativePlatform()) {
      const result = await CapacitorHttp.request({
        url,
        method,
        headers,
        data: body,
        connectTimeout: 8000,
        readTimeout: 30000,
        disableRedirects: true,
      });
      status = result.status;
      data = result.data;
    } else {
      const result = await fetch(url, {
        method,
        headers,
        body: JSON.stringify(body),
        credentials: "omit",
        redirect: "error",
        signal: AbortSignal.timeout(30000),
      });
      status = result.status;
      data = status === 204 ? null : await result.json();
    }
  } catch {
    throw Error("无法确认请求结果，请检查网络和提交记录");
  }
  if (active !== account) throw Error("账号已切换");
  if (status === 401) change(null);
  if (status < 200 || status >= 300)
    throw Error(
      status === 429
        ? "操作太频繁，请稍后再试"
        : message(data) || "暂时无法完成操作",
    );
  return data;
}

export function useAccount() {
  return useSyncExternalStore(subscribe, () => account);
}
export async function logout() {
  await request("account/logout/", {});
  change(null);
}
export function Login({ onSuccess }: { onSuccess?: () => void } = {}) {
  const [register, setRegister] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <form
      className="account-form"
      onSubmit={async (e) => {
        e.preventDefault();
        const body = Object.fromEntries(new FormData(e.currentTarget));
        setBusy(true);
        setError("");
        try {
          change(
            await request(
              register ? "account/register/" : "account/login/",
              body,
            ),
          );
          onSuccess?.();
        } catch (err) {
          setError((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <h1>{register ? "注册账号" : "登录"}</h1>
      <label>
        {register ? "邮箱" : "邮箱或用户名"}
        <input
          name="email"
          required
          type={register ? "email" : "text"}
          autoComplete="username"
          autoCapitalize="none"
          maxLength={150}
        />
      </label>
      <label>
        密码
        <input
          name="password"
          required
          type="password"
          minLength={register ? 8 : 1}
          maxLength={256}
          autoComplete={register ? "new-password" : "current-password"}
        />
      </label>
      {register && <small>至少 8 位，不能全是数字。</small>}
      {error && <p role="alert">{error}</p>}
      <Button disabled={busy}>
        {busy ? (
          <Loading inline label="登录中" />
        ) : register ? (
          "注册并登录"
        ) : (
          "登录"
        )}
      </Button>
      <Button
        type="button"
        disabled={busy}
        variant="ghost"
        onClick={() => {
          setError("");
          setRegister(!register);
        }}
      >
        {register ? "已有账号，去登录" : "用邮箱注册"}
      </Button>
    </form>
  );
}

export function Work({ c, target = "" }: { c: Catalog; target?: string }) {
  const user = useAccount();
  const query = useQueryClient();
  const location = useLocation();
  const [error, setError] = useState("");
  if (location.pathname !== (target ? "/work/" + target : "/work")) return null;
  if (!user) return <Login />;
  const [kind, id] = target.split("/");
  return (
    <div className="work-area">
      <div className="between work-identity">
        {target ? (
          <>
            <h1>
              {id === "0" ? "新增" : "编辑"}
              {kinds[kind as keyof typeof kinds]}
            </h1>
            <Button asChild variant="ghost">
              <Link to="/work">
                <I name="history" />
                提交记录
              </Link>
            </Button>
          </>
        ) : (
          <>
            <strong>{user.name}</strong>
            <Button
              variant="ghost"
              onClick={async () => {
                try {
                  await logout();
                  setError("");
                } catch (err) {
                  setError((err as Error).message);
                }
              }}
            >
              退出登录
            </Button>
          </>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {!target && (
        <>
          <h1>资料维护</h1>
          <div className="work-new">
            {Object.entries(kinds).map(([kind, name]) => (
              <Button key={kind} asChild variant="outline">
                <Link to={"/work/" + kind + "/0"}>
                  <I name="plus" size={16} />
                  新增{name}
                </Link>
              </Button>
            ))}
          </div>
          <Button variant="ghost" asChild>
            <Link to="/catalog">
              选择已有词条
              <I name="chevron-right" size={16} />
            </Link>
          </Button>
        </>
      )}
      <Suspense fallback={<Loading />}>
        <Maintenance
          key={target + location.search}
          c={c}
          target={target}
          request={request}
          staff={user.staff}
          refreshed={() => {
            void query.invalidateQueries();
          }}
        />
      </Suspense>
    </div>
  );
}
