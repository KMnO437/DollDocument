import { useEffect, useRef, useState } from "react";
import type { Draft } from "./workDraft";
import type { Props } from "./Maintenance";
import { ChoiceSheet } from "./ui/ChoiceSheet";
import { I } from "./ui/elements";
import "./batch-strip.css";

function Portrait({
  id,
  file,
  request,
  index,
}: {
  id: number | null;
  file?: File;
  request: Props["request"];
  index: number;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!id) return;
    if (file) {
      const src = URL.createObjectURL(file);
      setUrl(src);
      return () => URL.revokeObjectURL(src);
    }
    // Restored drafts only load private images when their tiles come into view.
    let active = true;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      request(`edits/images/${id}/`).then(
        ({ src }) => {
          if (active) setUrl(src);
        },
        () => {},
      );
    });
    observer.observe(ref.current!);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [id, file, request]);
  return (
    <span ref={ref} className="batch-portrait">
      {url ? (
        <img src={url} alt="" decoding="async" />
      ) : (
        String(index + 1).padStart(2, "0")
      )}
    </span>
  );
}

export function BatchStrip({
  rows,
  current,
  select,
  request,
  files,
  actions,
}: {
  rows: Draft[];
  current: number;
  select: (i: number) => void;
  request: Props["request"];
  files: Map<number, File>;
  actions: React.ReactNode;
}) {
  const rail = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = rail.current!,
      tile = list.children[current] as HTMLElement;
    const left = tile.offsetLeft,
      right = left + tile.offsetWidth;
    if (left < list.scrollLeft || right > list.scrollLeft + list.clientWidth)
      list.scrollLeft = left - (list.clientWidth - tile.offsetWidth) / 2;
  }, [current, rows.length]);
  return (
    <>
      <div className="between batch-heading">
        <ChoiceSheet
          label="批量条目"
          triggerText={`批量编辑 · ${rows.length}`}
          value={String(current)}
          onChange={(value) => select(Number(value))}
          options={rows.map((r, i) => ({
            value: String(i),
            label: `${i + 1}/${rows.length} ${r.data.name || "未命名"}`,
            detail: r.error,
          }))}
        />
        {actions}
      </div>
      <div
        ref={rail}
        className="batch-strip"
        role="group"
        aria-label="批量编辑条目"
      >
        {rows.map(({ data, error }, i) => (
          <button
            type="button"
            key={i}
            aria-current={i === current ? "true" : undefined}
            aria-label={`第 ${i + 1} 条 ${data.name || "未命名"}${error ? "，提交失败" : ""}`}
            onClick={() => select(i)}
          >
            <Portrait
              key={data.image}
              id={data.image}
              index={i}
              request={request}
              file={data.image ? files.get(data.image) : undefined}
            />
            {error && (
              <span className="batch-error">
                <I name="x" size={13} />
              </span>
            )}
            <span className="batch-name">{data.name || "未命名"}</span>
          </button>
        ))}
      </div>
    </>
  );
}
