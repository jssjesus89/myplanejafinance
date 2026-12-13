"use client";

import { useRouter } from "next/navigation";
import { Select } from "@/components/ui/input";

function monthLabel(month: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    month: "long",
    year: "numeric",
  }).format(new Date(`${month}-01T12:00:00`));
}

export function MonthSelector({ months, value }: { months: string[]; value: string }) {
  const router = useRouter();
  const options = months.length > 0 ? months : [value];

  return (
    <Select
      value={value}
      onChange={(event) => router.push(`/dashboard?month=${event.target.value}`)}
      aria-label="Mês de referência"
      className="h-8 w-auto min-w-[160px] border-0 bg-transparent px-1 text-[11px] font-medium uppercase tracking-[0.18em] shadow-none focus-visible:ring-1"
    >
      {options.map((month) => (
        <option key={month} value={month}>
          {monthLabel(month)}
        </option>
      ))}
    </Select>
  );
}
