import * as React from "react";
import { AlertTriangle, CheckCircle2, Info, ShieldAlert } from "lucide-react";
import { cn } from "@/lib/utils";

const styles = {
  default: "border-border bg-card text-foreground",
  info: "border-sky-500/25 bg-sky-500/5 text-sky-900 dark:text-sky-200",
  success: "border-emerald-500/25 bg-emerald-500/5 text-emerald-900 dark:text-emerald-200",
  warning: "border-amber-500/30 bg-amber-500/8 text-amber-900 dark:text-amber-200",
  destructive: "border-red-500/30 bg-red-500/8 text-red-900 dark:text-red-200",
};

const icons = {
  default: Info,
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  destructive: ShieldAlert,
};

export function Alert({
  className,
  variant = "default",
  title,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & {
  className?: string;
  variant?: keyof typeof styles;
  title?: string;
  children: React.ReactNode;
}) {
  const Icon = icons[variant];
  return (
    <div
      className={cn("flex gap-3 rounded-xl border p-4 text-sm", styles[variant], className)}
      {...props}
    >
      <Icon className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 flex-1 space-y-1">
        {title ? <p className="font-semibold">{title}</p> : null}
        <div className="leading-relaxed opacity-90">{children}</div>
      </div>
    </div>
  );
}
