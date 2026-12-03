import { useState } from "react";
import type { Article, RoleCard, RoleCitation, RolePoint } from "../types";
import { citeLabel, citeQuote, findCitedArticle } from "../lib/cite";
import { CopyButton } from "./CopyButton";
import { DetailView, OpenRow, PhraseList } from "./Detail";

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

export function RoleCardRow({
  card,
  packTitle,
  showBadge = true,
  onOpen,
}: {
  card: RoleCard;
  packTitle: string;
  showBadge?: boolean; // в общей выдаче значок отличает ответ от сценария; в списке набора не нужен
  onOpen: () => void;
}) {
  return (
    <OpenRow badge={showBadge ? packTitle : undefined} tone="role" title={card.question} onOpen={onOpen} />
  );
}

export function RoleCardDetail({
  card,
  packTitle,
  articles,
  onBack,
}: {
  card: RoleCard;
  packTitle: string;
  articles: Article[];
  onBack: () => void;
}) {
  return (
    <DetailView
      badge={packTitle}
      tone="role"
      title={card.question}
      onBack={onBack}
      sections={[
        {
          id: "answer",
          label: "Ответ",
          content: (
            <div className="space-y-3">
              <p className="text-sm leading-relaxed text-neutral-100 select-text">{card.answer}</p>
              <div>
                <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-neutral-500">
                  На чём основано
                </div>
                <Points points={card.basis} articles={articles} />
              </div>
            </div>
          ),
        },
        {
          id: "requests",
          label: "Требовать",
          count: card.requests?.length ?? 0,
          content: <Points points={card.requests ?? []} articles={articles} />,
        },
        {
          id: "phrases",
          label: "Фразы",
          count: card.phrases?.length ?? 0,
          content: <PhraseList phrases={card.phrases ?? []} />,
        },
        {
          id: "ifRefused",
          label: "Если отказали",
          count: card.ifRefused?.length ?? 0,
          content: <Points points={card.ifRefused ?? []} articles={articles} />,
        },
        {
          id: "pitfalls",
          label: "На чём ловят",
          count: card.pitfalls?.length ?? 0,
          content: <Points points={card.pitfalls ?? []} articles={articles} tone="warn" />,
        },
      ]}
    />
  );
}
