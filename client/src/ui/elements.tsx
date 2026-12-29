import { Icon, type IconifyIcon } from "@iconify/react";
import * as D from "@radix-ui/react-dialog";
import { Button } from "./button";
import { useState, type ReactNode } from "react";
declare const __icons__: Record<string, IconifyIcon>;
export function I({ name, size = 20 }: { name: string; size?: number }) {
  return <Icon icon={__icons__[name]} width={size} height={size} aria-hidden />;
}
// Keep the selected content mounted while Radix plays its exit animation.
export function useSheetState<T>(initial: T) {
  const [state, set] = useState({ open: false, value: initial });
  function select(value?: T | null) {
    set((previous) =>
      value == null ? { ...previous, open: false } : { value, open: true },
    );
  }
  return [state.value, select, state.open] as const;
}
export function Sheet({
  trigger,
  title,
  children,
}: {
  trigger: ReactNode;
  title: string;
  children: (close: () => void) => ReactNode;
}) {
  const [open, set] = useState(false);
  return (
    <D.Root open={open} onOpenChange={set}>
      <D.Trigger asChild>{trigger}</D.Trigger>
      <D.Portal>
        <D.Overlay className="overlay" />
        <D.Content className="sheet" aria-describedby={undefined}>
          <div className="between">
            <D.Title>{title}</D.Title>
            <D.Close asChild>
              <Button variant="ghost" size="icon" aria-label="关闭">
                <I name="x" />
              </Button>
            </D.Close>
          </div>
          {children(() => set(false))}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
