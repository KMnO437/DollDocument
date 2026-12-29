import "./loading.css";

export function Loading({
  inline = false,
  label = "加载中",
}: {
  inline?: boolean;
  label?: string;
}) {
  return (
    <span
      className={inline ? "loading-inline" : "loading-block"}
      role="status"
      aria-label={label}
    >
      <span className="loading-ring" aria-hidden="true" />
    </span>
  );
}
