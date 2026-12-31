import { WikiImage } from "./WikiImage";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { asset } from "./catalog";
import { Login, request, useAccount } from "./Work";
import { Button } from "./ui/button";
import { I, Sheet } from "./ui/elements";
import { Loading } from "./ui/Loading";

export type Profile = {
  is_warehouse_public: boolean;
  nickname: string;
  signature: string;
  image_url: string | null;
};

export function Avatar({
  src,
  version,
}: {
  src?: string | null;
  version?: number;
}) {
  return (
    <span className="profile-avatar">
      {src ? (
        <WikiImage src={src} alt="头像" size={128} version={version} priority />
      ) : (
        <I name="user-round" size={32} />
      )}
    </span>
  );
}

// Publish the visible square only, without the original photo's metadata.
async function prepareAvatar(file: File) {
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    file.size > 10 * 1024 * 1024
  )
    throw Error("请选择 10 MiB 以内的 JPG、PNG 或 WebP 图片");
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const { naturalWidth: w, naturalHeight: h } = image;
    const side = Math.min(w, h);
    const canvas = document.createElement("canvas");
    const size = Math.min(side, 512);
    canvas.width = canvas.height = size;
    const context = canvas.getContext("2d")!;
    context.drawImage(
      image,
      (w - side) / 2,
      (h - side) / 2,
      side,
      side,
      0,
      0,
      size,
      size,
    );
    return canvas.toDataURL("image/webp", 0.9);
  } catch {
    throw Error("无法读取这张图片，请换一张");
  } finally {
    URL.revokeObjectURL(url);
  }
}

function ProfileEditor({
  profile,
  saved,
}: {
  profile: Profile;
  saved: (next: Profile) => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<string | null>();
  const [signature, setSignature] = useState(profile.signature);
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  const preview =
    photo === undefined ? profile.image_url && asset(profile.image_url) : photo;
  return (
    <form
      className="account-form profile-editor"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        const nickname = new FormData(e.currentTarget).get("nickname");
        setBusy(true);
        fail("");
        try {
          saved(
            await request(
              "me/",
              {
                nickname,
                signature,
                image_content: photo?.split(",")[1],
                remove_image: photo === null,
              },
              "PATCH",
            ),
          );
        } catch (err) {
          fail((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="profile-photo">
        <Avatar src={preview} />
        <input
          ref={file}
          hidden
          type="file"
          aria-label="选择头像"
          accept="image/jpeg,image/png,image/webp"
          onChange={async (e) => {
            const chosen = e.target.files?.[0];
            e.target.value = "";
            if (!chosen) return;
            setBusy(true);
            fail("");
            try {
              setPhoto(await prepareAvatar(chosen));
            } catch (err) {
              fail((err as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        />
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() => file.current?.click()}
        >
          {preview ? "更换头像" : "上传头像"}
        </Button>
        {preview && (
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={() => setPhoto(null)}
          >
            移除头像
          </Button>
        )}
      </div>
      <label>
        昵称
        <input
          name="nickname"
          defaultValue={profile.nickname}
          maxLength={100}
          placeholder="怎么称呼你？"
          readOnly={busy}
        />
      </label>
      <label>
        <span className="between">
          简介<small>{signature.length} / 300</small>
        </span>
        <textarea
          aria-label="简介"
          value={signature}
          onChange={(e) => setSignature(e.target.value)}
          maxLength={300}
          rows={4}
          placeholder="喜欢哪些人偶？"
          readOnly={busy}
        />
      </label>
      <small>头像、昵称和简介会公开显示。</small>
      {error && <div role="alert">{error}</div>}
      <Button disabled={busy}>{busy ? "处理中…" : "保存资料"}</Button>
    </form>
  );
}

function Member({ id }: { id: number }) {
  const [profile, setProfile] = useState<Profile>();
  const [error, fail] = useState("");
  const [attempt, retry] = useState(0);
  const [version, refresh] = useState(0);
  useEffect(() => {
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
  }, [attempt]);
  if (error)
    return (
      <div role="alert">
        {error}
        <Button
          variant="ghost"
          onClick={() => {
            fail("");
            retry(attempt + 1);
          }}
        >
          重试
        </Button>
      </div>
    );
  if (!profile) return <Loading inline label="加载个人资料" />;
  return (
    <>
      <div className="profile-heading">
        <Link
          className="profile-link"
          to={"/users/" + id}
          aria-label="查看公开资料"
        >
          <Avatar
            src={profile.image_url && asset(profile.image_url)}
            version={version}
          />
          <div>
            <h1>{profile.nickname || `玩家 ${id}`}</h1>
            <small>UID {id}</small>
          </div>
        </Link>
        <Sheet
          title="编辑资料"
          trigger={<Button variant="outline">编辑资料</Button>}
        >
          {(close) => (
            <ProfileEditor
              profile={profile}
              saved={(next) => {
                setProfile(next);
                refresh((v) => v + 1);
                close();
              }}
            />
          )}
        </Sheet>
      </div>
      {profile.signature && <p className="profile-bio">{profile.signature}</p>}
    </>
  );
}

export function AccountHome() {
  const user = useAccount();
  return (
    <section className="profile-home">
      {user ? (
        <Member key={user.user_id} id={user.user_id} />
      ) : (
        <div className="profile-heading">
          <Avatar />
          <h1>未登录</h1>
          <Sheet title="账号" trigger={<Button>登录 / 注册</Button>}>
            {(close) => <Login onSuccess={close} />}
          </Sheet>
        </div>
      )}
      <div className="account-links">
        {[
          ["/favorites", "bookmark", "我的收藏"],
          ["/recent", "history", "最近浏览"],
          ["/work", "pen-line", "资料维护"],
          ...(user ? [["/work?mine=1", "layers", "我的贡献"]] : []),
          ["/settings", "settings", "设置"],
        ].map(([path, icon, title]) => (
          <Link key={path} to={path}>
            <I name={icon} />
            {title}
            <I name="chevron-right" size={16} />
          </Link>
        ))}
      </div>
    </section>
  );
}
