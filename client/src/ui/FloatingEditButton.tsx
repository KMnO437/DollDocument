import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { I } from "./elements";
import "./floating-edit.css";

export function FloatingEditButton({ to }: { to: string }) {
  const ref = useRef<HTMLAnchorElement>(null);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    // Ionic keeps previous pages mounted, each with its own scrolling main.
    const main = ref.current?.closest("main");
    if (!main) return;
    let anchor = main.scrollTop;
    function scroll(this: HTMLElement) {
      const top = Math.max(
        0,
        Math.min(this.scrollTop, this.scrollHeight - this.clientHeight),
      );
      if (top > 0 && Math.abs(top - anchor) < 10) return;
      setHidden(top > anchor && top > 0);
      anchor = top;
    }
    main.addEventListener("scroll", scroll, { passive: true });
    return () => main.removeEventListener("scroll", scroll);
  }, [to]);
  return (
    <Link
      ref={ref}
      to={to}
      aria-label="编辑资料"
      className="floating-edit"
      data-hidden={hidden}
    >
      <I name="pencil" />
    </Link>
  );
}
