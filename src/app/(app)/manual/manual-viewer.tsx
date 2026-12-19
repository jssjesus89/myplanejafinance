"use client";

import * as React from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { BookOpen, Download, List, Search, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n/provider";
import { isExternalMarkdownUrl, safeMarkdownUrl } from "@/lib/markdown";
import { cn } from "@/lib/utils";

type Heading = {
  id: string;
  text: string;
  level: number;
};

function slugify(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
}

function extractHeadings(markdown: string): Heading[] {
  const headings: Heading[] = [];
  let inCode = false;

  for (const line of markdown.split(/\r?\n/)) {
    if (line.trim().startsWith("```")) {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;

    const match = /^(#{2,3})\s+(.+?)\s*#*$/.exec(line);
    if (!match) continue;

    const text = match[2].replace(/\[(.*?)\]\(.*?\)/g, "$1").trim();
    headings.push({ id: slugify(text), text, level: match[1].length });
  }

  return headings;
}

export function ManualViewer({
  markdown,
  fileName = "USER_MANUAL.md",
}: {
  markdown: string;
  fileName?: string;
}) {
  const { t } = useI18n();
  const headings = React.useMemo(() => extractHeadings(markdown), [markdown]);
  const [query, setQuery] = React.useState("");
  const [activeId, setActiveId] = React.useState<string | null>(headings[0]?.id ?? null);
  const contentRef = React.useRef<HTMLDivElement>(null);

  const filtered = React.useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return headings;
    return headings.filter((heading) => heading.text.toLowerCase().includes(term));
  }, [headings, query]);

  React.useEffect(() => {
    if (!contentRef.current) return;
    const nodes = Array.from(contentRef.current.querySelectorAll("h2, h3"));
    if (nodes.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]?.target.id) setActiveId(visible[0].target.id);
      },
      { rootMargin: "-96px 0px -70% 0px", threshold: [0, 1] },
    );

    nodes.forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, [markdown]);

  const download = () => {
    const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const headingId = (children: React.ReactNode) => {
    const text = React.Children.toArray(children)
      .map((child) => (typeof child === "string" ? child : ""))
      .join("");
    return slugify(text);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{t("manual.title")}</h1>
            <Badge variant="success" className="gap-1">
              <BookOpen className="size-3" /> docs-as-code
            </Badge>
          </div>
          <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">
            {t("manual.subtitle", { file: `docs/${fileName}` })}
          </p>
        </div>
        <Button variant="outline" onClick={download} className="w-full sm:w-auto">
          <Download className="size-4" /> {t("manual.download")}
        </Button>
      </div>

      <div className="grid gap-6 xl:grid-cols-[280px_minmax(0,1fr)]">
        <aside className="xl:sticky xl:top-24 xl:self-start">
          <Card>
            <CardContent className="space-y-4 p-4">
              <div className="flex items-center justify-between">
                <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  <List className="size-3.5" /> {t("manual.index")}
                </p>
                <Badge variant="secondary">{headings.length}</Badge>
              </div>

              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={t("manual.searchPlaceholder")}
                  className="h-9 pl-8 pr-8 text-xs"
                  aria-label={t("manual.searchPlaceholder")}
                />
                {query ? (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    aria-label={t("common.close")}
                  >
                    <X className="size-3.5" />
                  </button>
                ) : null}
              </div>

              <nav className="scroll-thin max-h-[60vh] space-y-0.5 overflow-y-auto pr-1">
                {filtered.length === 0 ? (
                  <p className="px-2 py-3 text-xs text-muted-foreground">{t("manual.noResults")}</p>
                ) : (
                  filtered.map((heading) => (
                    <a
                      key={heading.id}
                      href={`#${heading.id}`}
                      onClick={() => setActiveId(heading.id)}
                      className={cn(
                        "block rounded-md px-2 py-1.5 text-xs transition",
                        heading.level === 3 && "ml-3 text-[11px]",
                        activeId === heading.id
                          ? "bg-primary/10 font-medium text-primary"
                          : "text-muted-foreground hover:bg-accent hover:text-foreground",
                      )}
                    >
                      {heading.text}
                    </a>
                  ))
                )}
              </nav>
            </CardContent>
          </Card>
        </aside>

        <Card>
          <CardContent className="p-5 sm:p-8">
            <div ref={contentRef} className="prose-manual">
              <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                skipHtml
                urlTransform={(url) => safeMarkdownUrl(url) ?? ""}
                components={{
                  h1: ({ children }) => (
                    <h1 className="mb-4 text-2xl font-semibold tracking-tight">{children}</h1>
                  ),
                  h2: ({ children }) => (
                    <h2
                      id={headingId(children)}
                      className="mt-10 scroll-mt-24 border-b pb-2 text-xl font-semibold tracking-tight first:mt-0"
                    >
                      {children}
                    </h2>
                  ),
                  h3: ({ children }) => (
                    <h3 id={headingId(children)} className="mt-6 scroll-mt-24 text-base font-semibold">
                      {children}
                    </h3>
                  ),
                  p: ({ children }) => (
                    <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{children}</p>
                  ),
                  ul: ({ children }) => (
                    <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">{children}</ul>
                  ),
                  ol: ({ children }) => (
                    <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm text-muted-foreground">{children}</ol>
                  ),
                  li: ({ children }) => <li className="leading-relaxed">{children}</li>,
                  strong: ({ children }) => <strong className="font-semibold text-foreground">{children}</strong>,
                  blockquote: ({ children }) => (
                    <blockquote className="mt-4 rounded-r-lg border-l-4 border-primary/40 bg-muted/40 py-2 pl-4 text-sm text-muted-foreground">
                      {children}
                    </blockquote>
                  ),
                  code: ({ children }) => (
                    <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.8em] text-foreground">
                      {children}
                    </code>
                  ),
                  pre: ({ children }) => (
                    <pre className="scroll-thin mt-4 overflow-x-auto rounded-xl border bg-muted/50 p-4 text-xs">
                      {children}
                    </pre>
                  ),
                  a: ({ href, children }) => {
                    const safeHref = safeMarkdownUrl(href);
                    if (!safeHref) {
                      return <span>{children}</span>;
                    }
                    const external = isExternalMarkdownUrl(safeHref);
                    return (
                      <a
                        href={safeHref}
                        className="font-medium text-primary underline-offset-4 hover:underline"
                        {...(external
                          ? { target: "_blank", rel: "noopener noreferrer" }
                          : {})}
                      >
                        {children}
                      </a>
                    );
                  },
                  table: ({ children }) => (
                    <div className="scroll-thin mt-4 overflow-x-auto rounded-xl border">
                      <table className="w-full border-collapse text-left text-sm">{children}</table>
                    </div>
                  ),
                  thead: ({ children }) => <thead className="bg-muted/60">{children}</thead>,
                  th: ({ children }) => (
                    <th className="whitespace-nowrap border-b px-3 py-2 text-xs font-semibold">{children}</th>
                  ),
                  td: ({ children }) => (
                    <td className="border-b px-3 py-2 align-top text-xs text-muted-foreground">{children}</td>
                  ),
                  hr: () => <hr className="my-8 border-border" />,
                }}
              >
                {markdown}
              </ReactMarkdown>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
