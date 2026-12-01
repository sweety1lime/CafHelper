import type { ServerDataBundle } from "../types";
import { useStore } from "../store/useStore";
import { ScenarioCard } from "./ScenarioCard";
import { RoleCardView } from "./RoleCardView";

// Сценарии сотрудника и ролевые наборы («Адвокату») — переключатель сверху.
// Роли перечислены всегда, даже если для сервера набор ещё не собран.
const ROLE_TABS = [
  { id: "officer", title: "Сотруднику" },
  { id: "lawyer", title: "Адвокату" },
];

export function ScenariosView({ bundle }: { bundle: ServerDataBundle }) {
  const { scenarioView, setScenarioView } = useStore();
  const pack = bundle.roles.find((r) => r.id === scenarioView);

  return (
    <div className="flex h-full flex-col gap-2">
      <div className="flex shrink-0 gap-1" role="tablist">
        {ROLE_TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={scenarioView === t.id}
            onClick={() => setScenarioView(t.id)}
            className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
              scenarioView === t.id
                ? "bg-white/15 text-white"
                : "text-neutral-400 hover:bg-white/5 hover:text-neutral-200"
            }`}
          >
            {t.title}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
        {scenarioView === "officer" ? (
          <>
            {bundle.scenarios.length === 0 && (
              <p className="mt-4 text-center text-xs text-neutral-500">Для этого сервера пока нет сценариев.</p>
            )}
            {bundle.scenarios.map((s) => (
              <ScenarioCard key={s.id} scenario={s} articles={bundle.articles} />
            ))}
          </>
        ) : pack ? (
          pack.cards.map((c) => (
            <RoleCardView key={c.id} card={c} packTitle={pack.title} articles={bundle.articles} showBadge={false} />
          ))
        ) : (
          <p className="mt-4 text-center text-xs text-neutral-500">
            Для этого сервера набор пока не собран — он есть для Atlanta. Помочь собрать для своего
            сервера можно через Issues на GitHub.
          </p>
        )}
      </div>
    </div>
  );
}
