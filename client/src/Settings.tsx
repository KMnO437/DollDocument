import { useEffect, useState } from "react";
import { useIonRouter, useIonViewWillEnter } from "@ionic/react";
import { changePassword, logout, request, useAccount } from "./Work";
import { clearCatalogCache } from "./catalog";
import { clearImageCache, imageCacheSize } from "./imageCache";
import { Button } from "./ui/button";
import { I, Sheet } from "./ui/elements";

function PasswordForm({ done }: { done: () => void }) {
  const [error, fail] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="account-form profile-editor"
      onSubmit={async (e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        if (data.get("new_password") !== data.get("repeat")) {
          fail("两次输入的新密码不一致");
          return;
        }
        data.delete("repeat");
        setBusy(true);
        fail("");
        try {
          await changePassword(Object.fromEntries(data));
          done();
        } catch (e) {
          fail((e as Error).message);
          setBusy(false);
        }
      }}
    >
      <label>
        当前密码
        <input
          type="password"
          name="current_password"
          autoComplete="current-password"
          maxLength={256}
          required
        />
      </label>
      <label>
        新密码
        <input
          type="password"
          name="new_password"
          autoComplete="new-password"
          minLength={8}
          maxLength={256}
          required
        />
      </label>
      <label>
        确认新密码
        <input
          type="password"
          name="repeat"
          autoComplete="new-password"
          minLength={8}
          maxLength={256}
          required
        />
      </label>
      <small>修改后，所有设备都需要重新登录。</small>
      {error && <p role="alert">{error}</p>}
      <Button disabled={busy}>确认修改</Button>
    </form>
  );
}

function Privacy({
  visible,
  save,
}: {
  visible: boolean;
  save: (next: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  return (
    <>
      <p>
        {visible
          ? "关闭后，访客看不到仓库。每条记录的公开设置会保留。"
          : "开启后，所有访客都能查看标为公开的记录，包括照片、数量和备注。"}
      </p>
      {error && <p role="alert">{error}</p>}
      <Button
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            const profile = await request(
              "me/",
              { is_warehouse_public: !visible },
              "PATCH",
            );
            save(profile.is_warehouse_public);
          } catch (e) {
            fail((e as Error).message);
            setBusy(false);
          }
        }}
      >
        {visible ? "关闭公开" : "开启公开"}
      </Button>
    </>
  );
}

function Row({ label, value }: { label: string; value?: string }) {
  return (
    <>
      {label}
      <span>{value}</span>
      <I name="chevron-right" size={16} />
    </>
  );
}
export function Settings() {
  const user = useAccount();
  const router = useIonRouter();
  const [profile, setProfile] = useState<{
    email: string;
    is_warehouse_public: boolean;
  }>();
  const [retry, again] = useState(0);
  const [error, fail] = useState("");
  const [notice, setNotice] = useState("");
  const [usage, setUsage] = useState("");
  const [clearing, setClearing] = useState(false);
  function refreshUsage() {
    imageCacheSize().then(
      (bytes) => {
        setUsage(
          bytes < 1024 ** 2
            ? `${Math.ceil(bytes / 1024)} KB`
            : `${(bytes / 1024 ** 2).toFixed(1)} MB`,
        );
      },
      () => setUsage("不可用"),
    );
  }
  useEffect(refreshUsage, []);
  useIonViewWillEnter(refreshUsage);
  const home = () =>
    router.canGoBack() ? router.goBack() : router.push("/me", "root");
  useEffect(() => {
    if (!user) return;
    let active = true;
    request("me/").then(
      (data) => {
        if (active) setProfile(data);
      },
      (e) => {
        if (active) fail(e.message);
      },
    );
    return () => {
      active = false;
    };
  }, [user, retry]);
  return (
    <section className="profile-home">
      <h1>设置</h1>
      {user && (
        <>
          <h2>账号与隐私</h2>
          <div className="settings-list">
            {profile && (
              <div>
                绑定邮箱<span>{profile.email || "未绑定"}</span>
              </div>
            )}
            <Sheet
              title="修改密码"
              trigger={
                <button>
                  <Row label="修改密码" />
                </button>
              }
            >
              {(close) => (
                <PasswordForm
                  done={() => {
                    close();
                    home();
                  }}
                />
              )}
            </Sheet>
            {profile && (
              <Sheet
                title="仓库可见性"
                trigger={
                  <button>
                    <Row
                      label="仓库可见性"
                      value={
                        profile.is_warehouse_public ? "部分公开" : "仅自己可见"
                      }
                    />
                  </button>
                }
              >
                {(close) => (
                  <Privacy
                    visible={profile.is_warehouse_public}
                    save={(value) => {
                      setProfile({ ...profile, is_warehouse_public: value });
                      close();
                    }}
                  />
                )}
              </Sheet>
            )}
          </div>
        </>
      )}
      <h2>通用</h2>
      <div className="settings-list">
        <Sheet
          title="清除图鉴缓存"
          trigger={
            <button>
              <Row label="清除图鉴缓存" />
            </button>
          }
        >
          {(close) => (
            <>
              <p>
                清除本机保存的图鉴索引和词条详情。浏览记录、对比清单和编辑草稿会保留。
              </p>
              <Button
                onClick={() => {
                  try {
                    clearCatalogCache();
                    setNotice("已清除图鉴缓存");
                  } catch {
                    setNotice("暂时无法清除缓存");
                  }
                  close();
                }}
              >
                确认清除
              </Button>
            </>
          )}
        </Sheet>
        <Sheet
          title="清除图片缓存"
          trigger={
            <button onClick={refreshUsage}>
              <Row label="清除图片缓存" value={usage} />
            </button>
          }
        >
          {(close) => (
            <>
              <p>
                本机已保存 {usage || "…"} 图鉴图片，最多保留 300
                MB。清除后需要联网重新查看，不影响原图和草稿。
              </p>
              <Button
                disabled={clearing}
                onClick={async () => {
                  setClearing(true);
                  try {
                    await clearImageCache();
                    refreshUsage();
                    setNotice("已清除图片缓存");
                  } catch {
                    setNotice("暂时无法清除图片缓存");
                  } finally {
                    setClearing(false);
                    close();
                  }
                }}
              >
                确认清除
              </Button>
            </>
          )}
        </Sheet>
        <Sheet
          title="关于 DollDocument"
          trigger={
            <button>
              <Row label="关于应用" />
            </button>
          }
        >
          {() => (
            <p>
              盲盒人偶图鉴与个人收藏管理。图鉴资料由社区共同维护，审核通过的编辑记录对所有访客公开。
            </p>
          )}
        </Sheet>
      </div>
      {notice && <p role="status">{notice}</p>}
      {user && (
        <Button
          variant="ghost"
          onClick={() => logout().then(home, (e) => fail(e.message))}
        >
          退出登录
        </Button>
      )}
      {error && (
        <p role="alert">
          {error}
          {!profile && (
            <Button
              variant="ghost"
              onClick={() => {
                fail("");
                again(retry + 1);
              }}
            >
              重试
            </Button>
          )}
        </p>
      )}
    </section>
  );
}
