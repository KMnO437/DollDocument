import { Capacitor, CapacitorHttp } from "@capacitor/core";
import { useEffect, useState } from "react";
import { asset } from "./catalog";

// IndexedDB stores binary Blobs on disk in Android WebView as well as on Web.
// URLs include the server, business reference, content revision and rendition.
const limit = 300 * 1024 ** 2;
const lifetime = 7 * 86400_000;
const stores = ["meta", "images", "stats"];
type Metadata = { used: number; saved: number; bytes: number };
let opening: Promise<IDBDatabase> | undefined;
function database() {
  return (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("dd.catalog-images", 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore("meta").createIndex("used", "used");
      db.createObjectStore("images");
      db.createObjectStore("stats");
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        opening = undefined;
      };
      db.onclose = () => {
        opening = undefined;
      };
      resolve(db);
    };
    request.onerror = () => reject(request.error);
  }));
}

// All size accounting and eviction happens in the same transaction as the write,
// including when several tabs are browsing the same collection.
async function transaction<T>(
  run: (tx: IDBTransaction, finish: (value: T) => void) => void,
) {
  const db = await database();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(stores, "readwrite");
    let result: T;
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(tx.error);
    run(tx, (value) => {
      result = value;
    });
  });
}

export function imageCacheSize() {
  return transaction<number>((tx, finish) => {
    const read = tx.objectStore("stats").get("bytes");
    read.onsuccess = () => finish(read.result ?? 0);
  });
}

let generation = 0;
const pending = new Map<string, Promise<Blob | undefined>>();
export function clearImageCache() {
  generation++;
  pending.clear();
  return transaction<void>((tx) => {
    for (const name of stores) tx.objectStore(name).clear();
  });
}

function lookup(key: string) {
  return transaction<{ blob: Blob; fresh: boolean } | undefined>(
    (tx, finish) => {
      const meta = tx.objectStore("meta");
      const read = meta.get(key);
      read.onsuccess = () => {
        const row: Metadata | undefined = read.result;
        if (!row) return finish(undefined);
        const body = tx.objectStore("images").get(key);
        body.onsuccess = () => {
          meta.put({ ...row, used: Date.now() }, key);
          finish({
            blob: body.result,
            fresh: Date.now() - row.saved < lifetime,
          });
        };
      };
    },
  );
}

function replace(key: string, blob: Blob | undefined, epoch: number) {
  return transaction<void>((tx) => {
    if (epoch !== generation) return;
    const meta = tx.objectStore("meta");
    const images = tx.objectStore("images");
    const stats = tx.objectStore("stats");
    const total = stats.get("bytes");
    const previous = meta.get(key);
    previous.onsuccess = () => {
      let bytes = (total.result ?? 0) - (previous.result?.bytes ?? 0);
      meta.delete(key);
      images.delete(key);
      if (blob && blob.size <= limit) {
        const now = Date.now();
        meta.put({ saved: now, used: now, bytes: blob.size }, key);
        images.put(blob, key);
        bytes += blob.size;
      }
      if (bytes <= limit) return void stats.put(bytes, "bytes");
      const oldest = meta.index("used").openCursor();
      oldest.onsuccess = () => {
        const cursor = oldest.result;
        if (cursor && bytes > limit) {
          if (cursor.primaryKey !== key) {
            bytes -= cursor.value.bytes;
            images.delete(cursor.primaryKey);
            cursor.delete();
          }
          cursor.continue();
        } else stats.put(bytes, "bytes");
      };
    };
  });
}

function cacheKey(src: string) {
  if (!src || src.startsWith("blob:") || src.startsWith("data:")) return;
  try {
    const url = new URL(src, location.href);
    if (
      url.origin !== new URL(asset("/"), location.href).origin ||
      !/^\/api\/v1\/images\/(brand|doll|doll-detail|part|project)\/\d+\/$/.test(
        url.pathname,
      ) ||
      !url.searchParams.get("v") ||
      !/^(128|384|960|1920)$/.test(url.searchParams.get("size") ?? "") ||
      Array.from(url.searchParams).length !== 2
    )
      return;
    return url.href;
  } catch {
    return;
  }
}

function allowed(headers: Headers) {
  const policy = headers.get("cache-control") ?? "";
  return (
    /^image\/webp\b/i.test(headers.get("content-type") ?? "") &&
    /\bpublic\b/i.test(policy) &&
    !/\b(private|no-store|no-cache)\b/i.test(policy)
  );
}

async function download(url: string) {
  if (Capacitor.isNativePlatform()) {
    // Native HTTP avoids cross-origin fetch restrictions in the bundled app.
    const response = await CapacitorHttp.get({
      url,
      responseType: "blob",
      connectTimeout: 8000,
      readTimeout: 12000,
      disableRedirects: true,
    });
    if (response.status !== 200 || !allowed(new Headers(response.headers)))
      return;
    return new Blob(
      [Uint8Array.from(atob(response.data), (c) => c.charCodeAt(0))],
      { type: "image/webp" },
    );
  }
  const response = await fetch(url, {
    credentials: "omit",
    redirect: "error",
    signal: AbortSignal.timeout(12000),
  });
  if (response.status === 200 && allowed(response.headers))
    return response.blob();
}

// If the detail view was never opened online, reuse its grid image rather
// than showing an empty frame. Never cross a version or server boundary.
async function offlineVariant(key: string) {
  const url = new URL(key);
  const requested = url.searchParams.get("size");
  for (const size of ["1920", "960", "384", "128"]) {
    if (size === requested) continue;
    url.searchParams.set("size", size);
    const hit = await lookup(url.href).catch(() => undefined);
    if (hit) return hit.blob;
  }
}

async function load(key: string, epoch: number) {
  const cached = await lookup(key).catch(() => undefined);
  if (cached?.fresh) return cached.blob;
  if (!navigator.onLine) return cached?.blob ?? offlineVariant(key);
  let blob: Blob | undefined;
  try {
    blob = await download(key);
  } catch {
    return cached?.blob ?? offlineVariant(key);
  }
  // An explicit rejection must never fall back to a stale copy.
  if (blob || cached) await replace(key, blob, epoch).catch(() => {});
  return blob;
}

export function useCachedImage(src: string, enabled: boolean): string {
  const key = cacheKey(src);
  const [current, set] = useState<{ key: string; url: string }>();
  useEffect(() => {
    if (!key || !enabled) return;
    let active = true;
    let objectUrl: string | undefined;
    let work = pending.get(key);
    if (!work) {
      work = load(key, generation).finally(() => {
        if (pending.get(key) === work) pending.delete(key);
      });
      pending.set(key, work);
    }
    work.then((blob) => {
      if (!active) return;
      if (blob) objectUrl = URL.createObjectURL(blob);
      set({ key, url: objectUrl ?? src });
    });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      set(undefined);
    };
  }, [key, src, enabled]);
  return !key ? src : enabled && current?.key === key ? current.url : "";
}
