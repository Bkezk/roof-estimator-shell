import { Toaster as Sonner } from "sonner";

import { useTheme } from "@/lib/theme-store";
import { TOAST_TAKES_PRESSES } from "@/lib/toast-over-window";

type ToasterProps = React.ComponentProps<typeof Sonner>;

// Dark mode (owner, Oct 2): the toasts follow the app's theme (sonner's own default is light).
const Toaster = ({ ...props }: ToasterProps) => {
  const { resolved } = useTheme();
  return (
    <Sonner
      theme={resolved}
      className="toaster group"
      toastOptions={{
        classNames: {
          toast:
            // Over an open window too (Dec 2, 2026: lib/toast-over-window.ts).
            TOAST_TAKES_PRESSES +
            " group toast group-[.toaster]:bg-popover group-[.toaster]:text-popover-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg",
          description: "group-[.toast]:text-muted-foreground",
          actionButton: "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground",
          cancelButton: "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground",
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
