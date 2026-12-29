import type { ReactNode } from "react";
import "./save-bar.css";

export function SaveBar({
  children,
  error,
}: {
  children: ReactNode;
  error?: string;
}) {
  return (
    <footer className="save-bar">
      {error && <p role="alert">{error}</p>}
      <div>{children}</div>
    </footer>
  );
}
