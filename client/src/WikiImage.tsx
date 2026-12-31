import { useEffect, useRef, useState, type ReactNode } from "react";
import { useCachedImage } from "./imageCache";
import { Button } from "./ui/button";
import { I, Sheet } from "./ui/elements";

type ImageSize = 128 | 384 | 960 | 1920 | "original";
type ImageProps = {
  src: string;
  alt: string;
  size: ImageSize;
  priority?: boolean;
  fallback?: ReactNode;
  version?: string | number;
  // A replaced warehouse record can have the same unversioned preview path.
  previewRevision?: object;
  // Authenticated previews return data URLs, never public image URLs.
  request?: (path: string) => Promise<{ src: string }>;
};

function imageUrl({ src, size }: ImageProps) {
  if (/^(data|blob):/i.test(src)) return src;
  const hashIndex = src.indexOf("#");
  const hash = hashIndex < 0 ? "" : src.slice(hashIndex);
  const path = hashIndex < 0 ? src : src.slice(0, hashIndex);
  const index = path.indexOf("?");
  const params = new URLSearchParams(index < 0 ? "" : path.slice(index + 1));
  if (size === "original") params.delete("size");
  else params.set("size", String(size));
  const query = params.toString();
  return (
    (index < 0 ? path : path.slice(0, index)) +
    (query ? "?" + query : "") +
    hash
  );
}

export function WikiImage(props: ImageProps) {
  const url = imageUrl(props);
  return (
    <ImageResource key={`${url}#${props.version ?? ""}`} {...props} src={url} />
  );
}

function ImageResource({
  src,
  alt,
  request,
  priority,
  fallback,
  previewRevision,
}: ImageProps) {
  const ref = useRef<HTMLImageElement>(null);
  const [visible, setVisible] = useState(!!priority);
  const enabled = priority || visible;
  const [preview, setPreview] = useState("");
  const [failed, setFailed] = useState(false);
  const [direct, setDirect] = useState(false);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (visible || !ref.current) return;
    if (priority || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        observer.disconnect();
        setVisible(true);
      }
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [visible, priority]);
  useEffect(() => {
    if (!request || !enabled) return;
    let active = true;
    setFailed(false);
    setLoaded(false);
    setPreview("");
    request(src).then(
      (data) => {
        if (!active) return;
        if (data.src) setPreview(data.src);
        else setFailed(true);
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [src, request, enabled, previewRevision]);
  const source = request ? preview : src;
  const cached = useCachedImage(source, enabled && !!source);
  const url = !enabled ? "" : direct ? source : cached;
  if (failed)
    return (
      fallback ?? (
        <span
          className="wiki-image-error"
          role="img"
          aria-label={alt ? `${alt}，图片加载失败` : "图片加载失败"}
        >
          <I name="image-off" />
        </span>
      )
    );
  return (
    <img
      ref={ref}
      src={url || undefined}
      alt={alt}
      className={loaded ? undefined : "wiki-image-pending"}
      loading={priority ? "eager" : "lazy"}
      fetchPriority={priority ? "high" : "auto"}
      decoding="async"
      onLoad={() => setLoaded(true)}
      onError={() => {
        if (url !== source) setDirect(true);
        else setFailed(true);
      }}
    />
  );
}

export function ImagePreview({
  className,
  label,
  ...image
}: ImageProps & { className: string; label?: string }) {
  return (
    <Sheet
      title={image.alt}
      trigger={
        <button
          type="button"
          className={className}
          aria-label={label || "查看原图 " + image.alt}
        >
          <WikiImage {...image} />
        </button>
      }
    >
      {() => <ImageViewer {...image} />}
    </Sheet>
  );
}

function ImageViewer(image: ImageProps) {
  const [original, setOriginal] = useState(false);
  const [attempt, retry] = useState(0);
  return (
    <div className="image-viewer">
      <WikiImage
        key={attempt}
        {...image}
        size={original ? "original" : 1920}
        priority
        fallback={
          <Button
            type="button"
            variant="ghost"
            className="self-center"
            onClick={() => retry(attempt + 1)}
          >
            <I name="image-off" /> 图片加载失败，重试
          </Button>
        }
      />
      {!/^(data|blob):/i.test(image.src) && (
        <Button
          type="button"
          variant="outline"
          onClick={() => setOriginal(!original)}
        >
          {original ? "返回高清图" : "查看原图"}
        </Button>
      )}
    </div>
  );
}
