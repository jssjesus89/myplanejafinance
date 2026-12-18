"use client";

import * as React from "react";
import { Eye, EyeOff, Check, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { evaluatePassword } from "@/lib/password-strength";
import { useI18n } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";

const STRENGTH_KEYS = [
  "auth.strength.0",
  "auth.strength.1",
  "auth.strength.2",
  "auth.strength.3",
  "auth.strength.4",
] as const;

export function PasswordField({
  id,
  label,
  value,
  onChange,
  autoComplete = "new-password",
  placeholder,
  showMeter = true,
  autoFocus,
}: {
  id: string;
  label?: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete?: string;
  placeholder?: string;
  showMeter?: boolean;
  autoFocus?: boolean;
}) {
  const { t } = useI18n();
  const [visible, setVisible] = React.useState(false);
  const strength = evaluatePassword(value);
  const displayLabel = label ?? t("auth.password");
  const displayPlaceholder = placeholder ?? t("auth.password.placeholder");

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{displayLabel}</Label>
      <div className="relative">
        <Input
          id={id}
          name={id}
          type={visible ? "text" : "password"}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          autoComplete={autoComplete}
          placeholder={displayPlaceholder}
          autoFocus={autoFocus}
          className="pr-10"
          required
        />
        <button
          type="button"
          onClick={() => setVisible((state) => !state)}
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-muted-foreground transition hover:bg-accent hover:text-foreground"
          aria-label={visible ? t("auth.password.hide") : t("auth.password.show")}
        >
          {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>

      {showMeter && value.length > 0 ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-medium" style={{ color: strength.color }}>
              {t(STRENGTH_KEYS[strength.score])}
            </span>
            <span className="text-muted-foreground">
              {t("auth.password.entropy", { bits: strength.entropyBits })}
            </span>
          </div>
          <div className="grid grid-cols-4 gap-1">
            {Array.from({ length: 4 }, (_, index) => (
              <span
                key={index}
                className={cn("h-1.5 rounded-full bg-muted transition-colors")}
                style={{ backgroundColor: index < strength.score ? strength.color : undefined }}
              />
            ))}
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10px] text-muted-foreground">
            {[
              ["length", t("auth.password.length")],
              ["upper", t("auth.password.upper")],
              ["lower", t("auth.password.lower")],
              ["number", t("auth.password.number")],
              ["symbol", t("auth.password.symbol")],
            ].map(([key, text]) => {
              const ok = strength.checks[key as keyof typeof strength.checks];
              return (
                <span key={key} className={cn("inline-flex items-center gap-1", ok && "text-emerald-700 dark:text-emerald-400")}>
                  {ok ? <Check className="size-3" /> : <X className="size-3" />} {text}
                </span>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
