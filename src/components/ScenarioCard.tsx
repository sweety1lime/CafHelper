import type { Article, Scenario } from "../types";
import { CODEX_LABELS } from "../types";
import { ArticleCard } from "./ArticleCard";
import { DetailView, OpenRow, PhraseList } from "./Detail";

export function ScenarioRow({
  scenario,
  showBadge = true,
  onOpen,
}: {
  scenario: Scenario;
  showBadge?: boolean; // в выдаче значок отличает сценарий от статьи; в каталоге сценариев не нужен
  onOpen: () => void;
}) {
  return (
    <OpenRow badge={showBadge ? "Сценарий" : undefined} tone="scenario" title={scenario.title} onOpen={onOpen} />
  );
}

export function ScenarioDetail({
  scenario,
  articles,
  onBack,
}: {
  scenario: Scenario;
  articles: Article[]; // все статьи сервера, для резолва articleRefs
  onBack: () => void;
}) {
  const refs = scenario.articleRefs.map((ref) => ({
    ref,
    article: articles.find((a) => a.codex === ref.codex && a.number === ref.number),
  }));

  return (
    <DetailView
      badge="Сценарий"
      tone="scenario"
      title={scenario.title}
      onBack={onBack}
      sections={[
        {
          id: "steps",
          label: "Порядок",
          content: (
            <div className="space-y-2">
              <p className="text-xs italic text-neutral-400 select-text">{scenario.situation}</p>
              <ol className="list-decimal space-y-1 pl-5 text-xs leading-relaxed text-neutral-200 select-text">
                {scenario.steps.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>
            </div>
          ),
        },
        {
          id: "phrases",
          label: "Фразы",
          count: scenario.phrases.length,
          content: <PhraseList phrases={scenario.phrases} />,
        },
        {
          id: "refs",
          label: "Статьи",
          count: refs.length,
          content: (
            <div className="space-y-2">
              {refs.map(({ ref, article }, i) => {
                const label = `${CODEX_LABELS[ref.codex].short} ${ref.number}`;
                return (
                  <div key={i}>
                    {(ref.note || ref.unverified) && (
                      <div className="mb-0.5 px-1 text-[11px] text-neutral-500">
                        {ref.unverified && (
                          <span
                            className="mr-1.5 text-amber-300"
                            title="Перенесено с другого сервера автоматически — проверь статью, прежде чем цитировать"
                          >
                            ⚠ не сверено
                          </span>
                        )}
                        {ref.note}
                      </div>
                    )}
                    {article ? (
                      <ArticleCard article={article} />
                    ) : (
                      <div className="rounded-lg border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-xs text-amber-200/90">
                        ⚠ {label} — нет в базе сервера
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ),
        },
        {
          id: "pitfalls",
          label: "На чём ловят",
          count: scenario.pitfalls.length,
          content: (
            <ul className="space-y-1.5 text-xs leading-relaxed text-amber-200/90 select-text">
              {scenario.pitfalls.map((pitfall, i) => (
                <li key={i}>⚠ {pitfall}</li>
              ))}
            </ul>
          ),
        },
      ]}
    />
  );
}
