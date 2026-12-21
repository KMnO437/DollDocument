import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  IonApp,
  IonPage,
  IonRouterOutlet,
  setupIonicReact,
  useIonRouter,
  useIonViewWillEnter,
} from "@ionic/react";
import { IonReactRouter } from "@ionic/react-router";
import { Link, Route } from "react-router-dom";
import { Server } from "./Server";
import {
  customServer,
  serverKey,
  needsServer,
  useIndex,
  useKeys,
  type Catalog,
} from "./catalog";
import { Home, Library, Recent } from "./Browse";
import { Compare, EntryPage } from "./Detail";
import { Button } from "./ui/button";
import { I } from "./ui/elements";
import "@ionic/react/css/core.css";
import "virtual:uno.css";
import "./styles.css";

setupIonicReact({
  animated: !matchMedia("(prefers-reduced-motion: reduce)").matches,
  mode: "ios",
});
const query = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 60_000 } },
});
const nav = [
  ["/", "探索", "compass"],
  ["/catalog", "图鉴", "book-open"],
  ["/compare", "对比", "scale"],
  ["/recent", "最近", "history"],
];
function Frame({
  path,
  render,
}: {
  path: string;
  render: (c: Catalog) => React.ReactNode;
}) {
  const index = useIndex();
  const router = useIonRouter();
  const count = useKeys("compare").length;
  const detail = path.startsWith("/entry");
  useIonViewWillEnter(() => {
    document.title =
      (nav.find((n) => n[0] === path)?.[1] ||
        index.data?.map.get(path.slice(7))?.name ||
        "图鉴") + " · DollDocument";
  }, [path, index.data]);
  return (
    <IonPage>
      <a href={"#main-" + path} className="skip">
        跳到正文
      </a>
      <header>
        <div className="bar between">
          {detail ? (
            <Button
              variant="ghost"
              onClick={() =>
                router.canGoBack()
                  ? router.goBack()
                  : router.push("/catalog", "root", "replace")
              }
            >
              <I name="arrow-left" />
              返回
            </Button>
          ) : (
            <Link className="logo lineup" to="/">
              <svg
                width="32"
                height="32"
                viewBox="0 0 32 32"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
              >
                <path d="M14 14C1 -3 -2 24 14 17L9 27M18 14C31 -3 34 24 18 17L23 27" />
                <circle cx="16" cy="15" r="3" fill="white" />
              </svg>
              DollDocument
            </Link>
          )}
          <nav>
            {nav.map(([to, title, icon]) => (
              <Link
                key={to}
                to={to}
                aria-current={path === to ? "page" : undefined}
              >
                <I name={icon} />
                {title}
                {to === "/compare" && count > 0 && <b>{count}</b>}
              </Link>
            ))}
          </nav>
          <Link
            className="mobile"
            to={detail ? "/" : "/compare"}
            aria-label={detail ? "探索" : "尺寸对比"}
          >
            <I name={detail ? "compass" : "scale"} />
            {!detail && count > 0 && <small>{count}</small>}
          </Link>
        </div>
      </header>
      <main tabIndex={-1} id={"main-" + path}>
        <div className="page">
          {index.data ? (
            <>
              {index.isError && (
                <button className="notice" onClick={() => index.refetch()}>
                  正在浏览缓存 · 重新连接
                </button>
              )}
              {render(index.data)}
              {customServer && path === "/recent" && <ChangeServer />}
            </>
          ) : (
            <div className="empty" role="status">
              {index.isError ? (
                <>
                  <p>{index.error.message}</p>
                  {customServer && <ChangeServer />}
                  <Button onClick={() => index.refetch()}>重新加载</Button>
                </>
              ) : (
                "正在翻开图鉴…"
              )}
            </div>
          )}
        </div>
      </main>
    </IonPage>
  );
}
function ChangeServer() {
  return (
    <Button
      variant="ghost"
      onClick={() => {
        localStorage.removeItem(serverKey);
        location.reload();
      }}
    >
      更改资料库地址
    </Button>
  );
}
function App() {
  if (needsServer) return <Server />;
  return (
    <QueryClientProvider client={query}>
      <IonApp>
        <IonReactRouter>
          <IonRouterOutlet>
            <Route
              exact
              path="/"
              render={() => <Frame path="/" render={(c) => <Home c={c} />} />}
            />
            <Route
              exact
              path="/catalog"
              render={() => (
                <Frame path="/catalog" render={(c) => <Library c={c} />} />
              )}
            />
            <Route
              exact
              path="/recent"
              render={() => (
                <Frame path="/recent" render={(c) => <Recent c={c} />} />
              )}
            />
            <Route
              exact
              path="/compare"
              render={() => (
                <Frame path="/compare" render={(c) => <Compare c={c} />} />
              )}
            />
            <Route
              exact
              path="/entry/:kind/:id"
              render={({ match }) => (
                <Frame
                  path={match.url}
                  render={(c) => <EntryPage id={match.url.slice(7)} c={c} />}
                />
              )}
            />
          </IonRouterOutlet>
        </IonReactRouter>
      </IonApp>
    </QueryClientProvider>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
