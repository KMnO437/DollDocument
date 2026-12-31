import { Loading } from "./ui/Loading";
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
import { lazy, Suspense, useState } from "react";
import { Work } from "./Work";
import { Server } from "./Server";
import {
  customServer,
  serverKey,
  needsServer,
  useIndex,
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
const Looks = lazy(() => import("./Looks"));
const Personal = lazy(() => import("./Personal"));
const nav = [
  ["/", "图鉴", "book-open"],
  ["/warehouse", "仓库", "box"],
  ["/looks", "方案", "shirt"],
  ["/me", "我的", "user-round"],
];
function Frame({
  path,
  render,
}: {
  path: string;
  render: (c: Catalog, statusSlot: HTMLSpanElement | null) => React.ReactNode;
}) {
  const index = useIndex();
  const [statusSlot, setStatusSlot] = useState<HTMLSpanElement | null>(null);
  const router = useIonRouter();
  const detail = !nav.some(([url]) => url === path);
  useIonViewWillEnter(() => {
    document.title =
      (nav.find(([url]) => url === path)?.[1] ||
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
              aria-label="返回"
              onClick={() =>
                router.canGoBack()
                  ? router.goBack()
                  : router.push(
                      path === "/settings"
                        ? "/me"
                        : path.startsWith("/looks/")
                          ? "/looks"
                          : path.startsWith("/stock/")
                            ? "/warehouse"
                            : "/",
                      "root",
                      "replace",
                    )
              }
            >
              <I name="arrow-left" />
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
          {path.startsWith("/work/") && (
            <span className="draft-slot" ref={setStatusSlot} />
          )}
          <nav className={detail ? "secondary-nav" : ""}>
            {nav.map(([to, title, icon]) => (
              <Link
                key={to}
                to={to}
                aria-current={path === to ? "page" : undefined}
              >
                <I name={icon} />
                {title}
              </Link>
            ))}
          </nav>
          {path === "/" && (
            <Link className="mobile" to="/recent" aria-label="最近浏览">
              <I name="history" />
            </Link>
          )}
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
              {render(index.data, statusSlot)}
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
                <Loading />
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
              path="/catalog/:kind?"
              render={({ match }) => (
                <Frame
                  path={match.url}
                  render={(c) => <Library c={c} category={match.params.kind} />}
                />
              )}
            />
            <Route
              exact
              path="/looks"
              render={() => (
                <Frame
                  path="/looks"
                  render={(c) => (
                    <Suspense fallback={<Loading />}>
                      <Looks c={c} path="/looks" />
                    </Suspense>
                  )}
                />
              )}
            />
            <Route
              exact
              path="/looks/:id"
              render={({ match }) => (
                <Frame
                  path={match.url}
                  render={(c) => (
                    <Suspense fallback={<Loading />}>
                      <Looks c={c} path={match.url} />
                    </Suspense>
                  )}
                />
              )}
            />
            {["/me", "/warehouse", "/favorites", "/settings", "/users/:id"].map(
              (route) => (
                <Route
                  exact
                  key={route}
                  path={route}
                  render={({ match }) => (
                    <Frame
                      path={match.url}
                      render={(c) => (
                        <Suspense fallback={<Loading />}>
                          <Personal c={c} path={match.url} />
                        </Suspense>
                      )}
                    />
                  )}
                />
              ),
            )}
            <Route
              exact
              path="/stock/:kind/:id"
              render={({ match }) => (
                <Frame
                  path={match.url}
                  render={(c) => (
                    <Suspense fallback={<Loading />}>
                      <Personal c={c} path={match.url} />
                    </Suspense>
                  )}
                />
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
              path="/work"
              render={() => (
                <Frame path="/work" render={(c) => <Work c={c} />} />
              )}
            />
            <Route
              exact
              path="/work/:kind/:id"
              render={({ match }) => (
                <Frame
                  path={match.url}
                  render={(c, draftSlot) => (
                    <Work
                      c={c}
                      target={match.url.slice(6)}
                      draftSlot={draftSlot}
                    />
                  )}
                />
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
