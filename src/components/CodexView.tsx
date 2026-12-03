import { Fragment, useMemo, useState } from "react";
import type { Article, CodexId, ServerDataBundle } from "../types";
import { CODEX_IDS, CODEX_LABELS } from "../types";
import type { SearchEngine } from "../search/engine";
import { ArticleCard } from "./ArticleCard";

// Номер статьи или его начало: «12.8», «12», «12.»
const NUMBER_QUERY = /^\d+(?:\.\d+)*\.?$/;

interface Found {
  articles: Article[];
  terms: Map<string, string[]>;
  number: string | null; // запрос — номер статьи
}

function find(query: string, bundle: ServerDataBundle, engine: SearchEngine): Found | null {
  const q = query.trim();
  if (NUMBER_QUERY.test(q)) {
    const number = q.replace(/\.$/, "");
    // «12» — вся двенадцатая глава (12, 12.1, 12.8…), но не 120 и не 1.2
    return {
      articles: bundle.articles.filter((a) => a.number === number || a.number.startsWith(`${number}.`)),
      terms: new Map(),
      number,
    };
  }
  if (q.length < 2) return null;
  const hits = [...engine.searchArticlesByCodex(q).values()].flat().filter((h) => !h.weak);
  return {
    articles: hits.map((h) => h.item),
    terms: new Map(hits.map((h) => [h.item.id, h.matchedTerms])),
    number: null,
  };
}

function groupByChapter(articles: Article[]): [string, Article[]][] {
  const byChapter = new Map<string, Article[]>();
  for (const a of articles) {
    const list = byChapter.get(a.chapter) ?? [];
    list.push(a);
    byChapter.set(a.chapter, list);
  }
  return [...byChapter.entries()];
}

const STICKY_TITLE = "sticky top-0 z-10 bg-neutral-900 px-1 py-1 font-semibold";

// Вкладка «Кодексы». Поиск идёт сразу по всем кодексам: на кнопках — сколько
// совпадений в каждом, ниже — совпадения выбранного по главам. Без запроса —
// оглавление, глава открывается своим экраном. Оглавление и глава остаются
// смонтированными под выдачей, поэтому после поиска возвращаешься туда же.
export function CodexView({ bundle, engine }: { bundle: ServerDataBundle; engine: SearchEngine }) {
  const [codex, setCodex] = useState<CodexId>("criminal");
  const [chapter, setChapter] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  const position = useMemo(() => new Map(bundle.articles.map((a, i) => [a.id, i])), [bundle]);
  const chapters = useMemo(
    () => groupByChapter(bundle.articles.filter((a) => a.codex === codex)),
    [bundle, codex],
  );
  const found = useMemo(() => find(query, bundle, engine), [query, bundle, engine]);
  const counts = useMemo(() => {
    const byCodex = new Map<CodexId, number>();
    for (const a of found?.articles ?? []) byCodex.set(a.codex, (byCodex.get(a.codex) ?? 0) + 1);
    return byCodex;
  }, [found]);

  const chapterIndex = chapters.findIndex(([title]) => title === chapter);
  const open = chapters[chapterIndex];

  const selectCodex = (id: CodexId) => {
    setCodex(id);
    setChapter(null);
  };

  return (
    <div className="flex h-full flex-col gap-2">
      <div className="relative shrink-0">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Найти статью: номер («12.8») или слова"
          className="w-full rounded-lg border border-white/15 bg-white/5 py-1.5 pr-7 pl-3 text-sm text-neutral-100 placeholder-neutral-500 outline-none focus:border-sky-400/60"
        />
        {query && (
          <button
            title="Очистить поиск"
            aria-label="Очистить поиск"
            onClick={() => setQuery("")}
            className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded px-1 text-xs text-neutral-500 transition hover:text-white"
          >
            ✕
          </button>
        )}
      </div>

      <div className="grid shrink-0 grid-cols-5 gap-1">
        {CODEX_IDS.map((id) => {
          const n = counts.get(id) ?? 0;
          return (
            <button
              key={id}
              onClick={() => selectCodex(id)}
              title={bundle.codexNames[id] ?? CODEX_LABELS[id].full}
              className={`rounded-md px-1 py-1 text-xs font-semibold transition ${
                codex === id
                  ? "bg-sky-500/25 text-sky-200"
                  : found && n === 0
                    ? "bg-white/5 text-neutral-600 hover:bg-white/10"
                    : "bg-white/5 text-neutral-400 hover:bg-white/10"
              }`}
            >
              {CODEX_LABELS[id].short}
              <span
                className={`block text-[9px] font-normal ${
                  codex === id ? "text-sky-300/70" : "text-neutral-600"
                }`}
              >
                {found ? (n > 0 ? `найдено ${n}` : "—") : CODEX_LABELS[id].nav}
              </span>
            </button>
          );
        })}
      </div>

      {found && (
        <Results
          // пока набирают «12.8», карточка 12.8 уже есть в выдаче по «12» свёрнутой;
          // новый номер пересоздаёт выдачу, чтобы найденная статья раскрылась
          key={`${codex}:${found.number ?? ""}`}
          found={found}
          articles={found.articles
            .filter((a) => a.codex === codex)
            .sort((a, b) => (position.get(a.id) ?? 0) - (position.get(b.id) ?? 0))}
          codexName={bundle.codexNames[codex] ?? CODEX_LABELS[codex].full}
          counts={counts}
          onCodex={selectCodex}
        />
      )}

      {open && (
        <div key={`${codex}:${open[0]}`} className={`flex min-h-0 flex-1 flex-col gap-2 ${found ? "hidden" : ""}`}>
          <div className="shrink-0">
            <button
              onClick={() => setChapter(null)}
              className="rounded-md px-1 py-0.5 text-xs text-neutral-400 transition hover:bg-white/5 hover:text-white"
            >
              ← {codex === "laws" ? "Все законы" : "Все главы"}
            </button>
            <h2 className="mt-1 text-sm font-semibold text-neutral-100">{open[0]}</h2>
          </div>
          <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1">
            {open[1].map((a, i) => (
              <Fragment key={a.id}>
                {/* главы внутри закона — подзаголовками, текущая держится наверху */}
                {a.part && a.part !== open[1][i - 1]?.part && (
                  <div className={`${STICKY_TITLE} text-[11px] tracking-wide text-neutral-400`}>{a.part}</div>
                )}
                <ArticleCard article={a} showChapter={false} />
              </Fragment>
            ))}
            <div className="space-y-1 pt-1">
              {chapters[chapterIndex + 1] && (
                <ChapterLink title={chapters[chapterIndex + 1][0]} label="Дальше" onOpen={setChapter} />
              )}
              {chapters[chapterIndex - 1] && (
                <ChapterLink title={chapters[chapterIndex - 1][0]} label="Назад" onOpen={setChapter} />
              )}
            </div>
          </div>
        </div>
      )}

      <div key={codex} className={`min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1 ${found || open ? "hidden" : ""}`}>
        <div className="text-xs font-medium text-neutral-400">
          {bundle.codexNames[codex] ?? CODEX_LABELS[codex].full}
        </div>
        {chapters.length === 0 && (
          <p className="mt-4 text-center text-xs text-neutral-500">
            Для этого кодекса на выбранном сервере пока нет данных.
          </p>
        )}
        {chapters.map(([title, list]) => (
          <button
            key={title}
            onClick={() => setChapter(title)}
            className="flex w-full items-center gap-2 rounded-md bg-white/5 px-3 py-2 text-left text-xs font-semibold text-neutral-200 transition hover:bg-white/10"
          >
            <span className="flex-1">{title}</span>
            <span className="text-neutral-500">{list.length} ›</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function ChapterLink({ title, label, onOpen }: { title: string; label: string; onOpen: (title: string) => void }) {
  return (
    <button
      onClick={() => onOpen(title)}
      title={title}
      className="flex w-full items-center gap-2 rounded-md border border-white/10 px-3 py-1.5 text-left text-xs text-neutral-400 transition hover:border-white/25 hover:text-neutral-200"
    >
      <span className="shrink-0 text-neutral-500">{label}:</span>
      <span className="flex-1 truncate">{title}</span>
    </button>
  );
}

function Results({
  found,
  articles,
  codexName,
  counts,
  onCodex,
}: {
  found: Found;
  articles: Article[]; // совпадения выбранного кодекса, в порядке кодекса
  codexName: string;
  counts: Map<CodexId, number>;
  onCodex: (id: CodexId) => void;
}) {
  // номер введён целиком и такая статья одна — сразу показываем её текст
  const exact = articles.filter((a) => a.number === found.number);
  const openId = exact.length === 1 ? exact[0].id : null;
  const elsewhere = CODEX_IDS.filter((id) => (counts.get(id) ?? 0) > 0);

  return (
    <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
      {articles.length === 0 && (
        <div className="mt-4 text-center text-xs text-neutral-500">
          <p>В «{codexName}» не нашлось.</p>
          {elsewhere.length > 0 && (
            <p className="mt-2 flex flex-wrap justify-center gap-1.5">
              Есть в:
              {elsewhere.map((id) => (
                <button
                  key={id}
                  onClick={() => onCodex(id)}
                  className="rounded bg-white/10 px-1.5 text-neutral-300 transition hover:bg-white/20"
                >
                  {CODEX_LABELS[id].short} — {counts.get(id)}
                </button>
              ))}
            </p>
          )}
        </div>
      )}
      {groupByChapter(articles).map(([title, list]) => (
        <section key={title}>
          <div className={`${STICKY_TITLE} text-xs text-neutral-300`}>{title}</div>
          <div className="space-y-1.5">
            {list.map((a) => (
              <ArticleCard
                key={a.id}
                article={a}
                matchedTerms={found.terms.get(a.id)}
                defaultOpen={a.id === openId}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
