import { useState } from "react";
import type { Article, RoleCard, RoleCitation, RolePoint } from "../types";
import { citeLabel, citeQuote, findCitedArticle } from "../lib/cite";
import { CopyButton } from "./CopyButton";
import { SectionToggle } from "./ScenarioCard";

// Ссылка на норму: подпись + цитата из текущего текста статьи сервера.
function CitationChip({ cite, articles }: { cite: RoleCitation; articles: Article[] }) {
  const [open, setOpen] = useState(false);
  const article = findCitedArticle(articles, cite);
  const quote = article ? citeQuote(article, cite.anchor) : null;
  const label = citeLabel(cite, article);

  if (!quote) {
    return (
      <span
        title="Норма не найдена в текущей базе сервера — закон могли изменить. Проверь статью во вкладке «Кодексы»."
        className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] text-amber-300"
      >
        ⚠ {label} <span className="text-[9px] text-amber-300/70">норма изменилась</span>
      </span>
    );
  }
  return (
    <span className="inline-block max-w-full">
      <span className="inline-flex items-center gap-1 rounded bg-sky-500/15 px-1.5 py-0.5 text-[11px] text-sky-300">
        <button onClick={() => setOpen((v) => !v)} title="Показать текст нормы" className="text-left">
          {label} <span className="text-[9px] text-sky-300/60">{open ? "▲" : "▼"}</span>
        </button>
        <CopyButton text={label} title="Скопировать ссылку на норму" />
      </span>
      {open && (
        <span className="mt-1 block rounded border-l-2 border-sky-500/40 bg-white/5 px-2 py-1 text-[11px] leading-relaxed text-neutral-300 select-text">
          {quote}
        </span>
      )}
    </span>
  );
}

function Points({ points, articles, tone }: { points: RolePoint[]; articles: Article[]; tone?: "warn" }) {
  return (
    <ul className="space-y-1.5">
      {points.map((p, i) => (
        <li key={i} className="text-xs leading-relaxed">
          <span className={`select-text ${tone === "warn" ? "text-amber-200/90" : "text-neutral-200"}`}>
            {tone === "warn" ? "⚠ " : "• "}
            {p.text}
          </span>
          {p.cite && p.cite.length > 0 && (
            <span className="mt-0.5 flex flex-wrap gap-1 pl-3">
              {p.cite.map((c, j) => (
                <CitationChip key={j} cite={c} articles={articles} />
              ))}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

type Section = "requests" | "ifRefused" | "pitfalls" | "phrases";

export function RoleCardView({
  card,
  packTitle,
  articles,
  defaultOpen = false,
  showBadge = true,
}: {
  card: RoleCard;
  packTitle: string;
  articles: Article[];
  defaultOpen?: boolean;
  showBadge?: boolean; // в общем поиске значок отличает карточку от сценария; внутри набора не нужен
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [sections, setSections] = useState<Set<Section>>(() => new Set<Section>(["requests"]));
  const toggle = (s: Section) =>
    setSections((prev) => {
      const next = new Set(prev);
      if (next.has(s)) next.delete(s);
      else next.add(s);
      return next;
    });

  return (
    <div className="rounded-lg border border-indigo-500/25 bg-indigo-500/5">
      <button className="flex w-full items-center gap-2 px-3 py-2 text-left" onClick={() => setOpen((v) => !v)}>
        {showBadge && (
          <span className="shrink-0 rounded bg-indigo-500/20 px-1.5 py-0.5 text-xs font-semibold text-indigo-300">
            {packTitle}
          </span>
        )}
        <span className="flex-1 text-sm font-medium text-neutral-100">{card.question}</span>
        <span className="text-xs text-neutral-500">{open ? "▲" : "▼"}</span>
      </button>

      {open && (
        <div className="space-y-3 px-3 pb-3">
          <p className="text-sm leading-relaxed text-neutral-100 select-text">{card.answer}</p>

          <div>
            <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-neutral-500">
              На чём основано
            </div>
            <Points points={card.basis} articles={articles} />
          </div>

          <SectionToggle
            label="Что требовать"
            count={card.requests?.length ?? 0}
            open={sections.has("requests")}
            onToggle={() => toggle("requests")}
          >
            <Points points={card.requests ?? []} articles={articles} />
          </SectionToggle>

          <SectionToggle
            label="Готовые фразы"
            count={card.phrases?.length ?? 0}
            open={sections.has("phrases")}
            onToggle={() => toggle("phrases")}
          >
            <div className="space-y-1">
              {(card.phrases ?? []).map((phrase, i) => (
                <div
                  key={i}
                  className="flex items-start gap-1.5 rounded bg-white/5 px-2 py-1.5 text-xs leading-relaxed text-neutral-200"
                >
                  <span className="flex-1 select-text">{phrase}</span>
                  <CopyButton text={phrase} title="Скопировать фразу" />
                </div>
              ))}
            </div>
          </SectionToggle>

          <SectionToggle
            label="Если отказали"
            count={card.ifRefused?.length ?? 0}
            open={sections.has("ifRefused")}
            onToggle={() => toggle("ifRefused")}
          >
            <Points points={card.ifRefused ?? []} articles={articles} />
          </SectionToggle>

          <SectionToggle
            label="На чём ловят"
            count={card.pitfalls?.length ?? 0}
            open={sections.has("pitfalls")}
            onToggle={() => toggle("pitfalls")}
          >
            <Points points={card.pitfalls ?? []} articles={articles} tone="warn" />
          </SectionToggle>
        </div>
      )}
    </div>
  );
}
