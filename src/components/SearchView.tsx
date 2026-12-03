import { useEffect, useMemo, useRef, useState } from "react";
import type { RoleCard, Scenario, ServerDataBundle } from "../types";
import type { SearchEngine } from "../search/engine";
import { getRules } from "../data/loader";
import { roleRuleCategories, type UserRole } from "../lib/roles";
import { useStore } from "../store/useStore";
import { ArticleCard } from "./ArticleCard";
import { ScenarioDetail, ScenarioRow } from "./ScenarioCard";
import { RuleCard } from "./RulesView";
import { RoleCardDetail, RoleCardRow } from "./RoleCardView";
import { QuickPhraseChip } from "./QuickPhraseChip";
import { WizardPanel } from "./wizard/WizardPanel";

const PLACEHOLDER: Record<UserRole, string> = {
  officer: "Опиши ситуацию или статью…",
  lawyer: "Опиши ситуацию или статью…",
  crime: "Номер статьи или слова: «12.8», «ограбление»…",
};

const SECTION_TITLE = "mb-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-500";

type Opened =
  | { kind: "scenario"; scenario: Scenario }
  | { kind: "card"; card: RoleCard; packTitle: string };

export function SearchView({
  engine,
  bundle,
  role,
  active,
  onOpenRules,
}: {
  engine: SearchEngine;
  bundle: ServerDataBundle;
  role: UserRole;
  active: boolean; // вкладка на экране; скрытая остаётся смонтированной
  onOpenRules: (categoryId: string) => void;
}) {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  // вернулся на вкладку — сразу печатай
  useEffect(() => {
    if (active) inputRef.current?.focus();
  }, [active]);
  const [showWeak, setShowWeak] = useState(false);
  const [showOther, setShowOther] = useState(false);
  const [opened, setOpened] = useState<Opened | null>(null);
  const results = useMemo(() => engine.search(query), [engine, query]);
  const hasQuery = query.trim().length > 1;
  const favorites = useStore((s) => s.favorites);
  const favoriteArticles = useMemo(
    () => favorites.map((id) => bundle.articles.find((a) => a.id === id)).filter((a) => a != null),
    [favorites, bundle],
  );

  const openScenario = (scenario: Scenario) => setOpened({ kind: "scenario", scenario });
  const openCard = (card: RoleCard, packTitle: string) => setOpened({ kind: "card", card, packTitle });

  // сценарии написаны для сотрудника, карточки наборов — для роли набора;
  // чужое не теряется, а уходит в свёрнутый блок «Для других ролей»
  const isOwnPack = (packId: string) => packId === role;
  const ownPack = bundle.roles.find((p) => isOwnPack(p.id));
  const otherPacks = bundle.roles.filter((p) => !isOwnPack(p.id));
  const scenariosAreOwn = role === "officer";

  // слабые сценарии/правила не показываем вовсе (статьи дают запасной путь),
  // слабые статьи прячем за разворачиваемым блоком
  const scenarios = results.scenarios.filter((s) => !s.weak);
  const roleCards = results.roleCards.filter((c) => !c.weak);
  const rules = results.rules.filter((r) => !r.weak);
  const strongArticles = results.articles.filter((a) => !a.weak);
  const weakArticles = results.articles.filter((a) => a.weak);
  const exact = results.exactArticles;

  const ownScenarios = scenariosAreOwn ? scenarios : [];
  const otherScenarios = scenariosAreOwn ? [] : scenarios;
  const ownCards = roleCards.filter((c) => isOwnPack(c.item.packId));
  const otherCards = roleCards.filter((c) => !isOwnPack(c.item.packId));
  const ownCount = exact.length + ownScenarios.length + ownCards.length;

  const nothing =
    exact.length + scenarios.length + roleCards.length + rules.length + results.articles.length === 0;

  // каталог на стартовом экране — то же разделение на своё и чужое
  const otherCatalogCount =
    (scenariosAreOwn ? 0 : bundle.scenarios.length) +
    otherPacks.reduce((n, p) => n + p.cards.length, 0);

  return (
    <div className="h-full">
      {opened?.kind === "scenario" && (
        <ScenarioDetail scenario={opened.scenario} articles={bundle.articles} onBack={() => setOpened(null)} />
      )}
      {opened?.kind === "card" && (
        <RoleCardDetail
          card={opened.card}
          packTitle={opened.packTitle}
          articles={bundle.articles}
          onBack={() => setOpened(null)}
        />
      )}

      {/* список остаётся смонтированным: по «Назад» возвращаются запрос, шаг мастера и прокрутка */}
      <div className={`flex h-full flex-col gap-2 ${opened ? "hidden" : ""}`}>
        <input
          ref={inputRef}
          data-onboarding="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={PLACEHOLDER[role]}
          className="w-full rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm text-neutral-100 placeholder-neutral-500 outline-none focus:border-sky-400/60"
        />

        <div className="flex-1 space-y-2 overflow-y-auto pr-1">
          {!hasQuery && (
            <>
              {role === "officer" && <OfficerStart bundle={bundle} onOpenScenario={openScenario} />}
              {role === "lawyer" && <RuleShortcuts role="lawyer" onOpenRules={onOpenRules} />}
              {role === "crime" && <CrimeStart onOpenRules={onOpenRules} onExample={setQuery} />}

              {favoriteArticles.length > 0 && (
                <div className="mt-3">
                  <div className={SECTION_TITLE}>★ Избранное</div>
                  <div className="space-y-1.5">
                    {favoriteArticles.map((a) => (
                      <ArticleCard key={a.id} article={a} />
                    ))}
                  </div>
                </div>
              )}

              {scenariosAreOwn && bundle.scenarios.length > 0 && (
                <div className="mt-3 space-y-1.5">
                  <div className={SECTION_TITLE}>Все сценарии</div>
                  {bundle.scenarios.map((s) => (
                    <ScenarioRow key={s.id} scenario={s} showBadge={false} onOpen={() => openScenario(s)} />
                  ))}
                </div>
              )}
              {ownPack && (
                <div className="mt-3 space-y-1.5">
                  <div className={SECTION_TITLE}>Частые вопросы</div>
                  {ownPack.cards.map((c) => (
                    <RoleCardRow
                      key={c.id}
                      card={c}
                      packTitle={ownPack.title}
                      showBadge={false}
                      onOpen={() => openCard(c, ownPack.title)}
                    />
                  ))}
                </div>
              )}
              {role === "lawyer" && !ownPack && (
                <p className="mt-3 rounded-lg border border-white/10 bg-white/[.03] px-3 py-2 text-xs text-neutral-400">
                  Ответы на частые вопросы адвоката для этого сервера пока не собраны — они есть для
                  Atlanta. Ищи по статьям: номер («12.8») или слова («задержание», «залог»).
                </p>
              )}

              {otherCatalogCount > 0 && (
                <>
                  <Divider
                    label={`Для других ролей (${otherCatalogCount})`}
                    open={showOther}
                    onToggle={() => setShowOther((v) => !v)}
                  />
                  {showOther && (
                    <div className="space-y-3">
                      {!scenariosAreOwn && bundle.scenarios.length > 0 && (
                        <div className="space-y-1.5">
                          <div className={SECTION_TITLE}>Сценарии сотрудника</div>
                          {bundle.scenarios.map((s) => (
                            <ScenarioRow key={s.id} scenario={s} showBadge={false} onOpen={() => openScenario(s)} />
                          ))}
                        </div>
                      )}
                      {otherPacks.map((p) => (
                        <div key={p.id} className="space-y-1.5">
                          <div className={SECTION_TITLE}>{p.title}</div>
                          {p.cards.map((c) => (
                            <RoleCardRow
                              key={c.id}
                              card={c}
                              packTitle={p.title}
                              showBadge={false}
                              onOpen={() => openCard(c, p.title)}
                            />
                          ))}
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </>
          )}

          {hasQuery && nothing && (
            <p className="mt-4 text-center text-xs text-neutral-500">
              Ничего не найдено. Попробуй другие слова или загляни во вкладку «Кодексы».
            </p>
          )}

          {hasQuery && (
            <>
              {exact.map((a) => (
                <ArticleCard key={a.id} article={a} defaultOpen={exact.length === 1} />
              ))}
              {ownScenarios.map((s) => (
                <ScenarioRow key={s.item.id} scenario={s.item} onOpen={() => openScenario(s.item)} />
              ))}
              {ownCards.map((c) => (
                <RoleCardRow
                  key={c.item.docId}
                  card={c.item}
                  packTitle={c.item.packTitle}
                  onOpen={() => openCard(c.item, c.item.packTitle)}
                />
              ))}
              {rules.map((r) => (
                <RuleCard
                  key={r.item.docId}
                  rule={r.item}
                  categoryTitle={r.item.categoryTitle}
                  defaultOpen={rules.length === 1 && ownCount === 0}
                />
              ))}
              {strongArticles.map((a) => (
                <ArticleCard key={a.item.id} article={a.item} matchedTerms={a.matchedTerms} />
              ))}

              {otherScenarios.length + otherCards.length > 0 && (
                <>
                  <Divider
                    label={`Для других ролей (${otherScenarios.length + otherCards.length})`}
                    open={showOther}
                    onToggle={() => setShowOther((v) => !v)}
                  />
                  {showOther && (
                    <div className="space-y-2">
                      {otherScenarios.map((s) => (
                        <ScenarioRow key={s.item.id} scenario={s.item} onOpen={() => openScenario(s.item)} />
                      ))}
                      {otherCards.map((c) => (
                        <RoleCardRow
                          key={c.item.docId}
                          card={c.item}
                          packTitle={c.item.packTitle}
                          onOpen={() => openCard(c.item, c.item.packTitle)}
                        />
                      ))}
                    </div>
                  )}
                </>
              )}

              {weakArticles.length > 0 && (
                <>
                  <Divider
                    label={`Слабые совпадения (${weakArticles.length})`}
                    open={showWeak}
                    onToggle={() => setShowWeak((v) => !v)}
                  />
                  {showWeak && (
                    <div className="space-y-2 opacity-60">
                      {weakArticles.map((a) => (
                        <ArticleCard key={a.item.id} article={a.item} matchedTerms={a.matchedTerms} />
                      ))}
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Divider({ label, open, onToggle }: { label: string; open: boolean; onToggle: () => void }) {
  return (
    <button
      onClick={onToggle}
      className="mt-1 flex w-full items-center gap-2 text-xs text-neutral-500 transition hover:text-neutral-300"
    >
      <span className="h-px flex-1 bg-white/10" />
      {label} {open ? "▲" : "▼"}
      <span className="h-px flex-1 bg-white/10" />
    </button>
  );
}

function OfficerStart({
  bundle,
  onOpenScenario,
}: {
  bundle: ServerDataBundle;
  onOpenScenario: (scenario: Scenario) => void;
}) {
  return (
    <>
      <div className="mt-1" data-onboarding="start">
        <WizardPanel bundle={bundle} onOpenScenario={onOpenScenario} />
      </div>
      {bundle.quickPhrases.length > 0 && (
        <div className="mt-1">
          <div className={SECTION_TITLE} title="Клик по фразе кладёт её в буфер обмена — вставь в чат игры">
            Быстрое копирование — клик кладёт фразу в буфер
          </div>
          <div className="flex flex-wrap gap-1.5">
            {bundle.quickPhrases.map((p) => (
              <QuickPhraseChip key={p.label} phrase={p} />
            ))}
          </div>
        </div>
      )}
    </>
  );
}

function CrimeStart({
  onOpenRules,
  onExample,
}: {
  onOpenRules: (categoryId: string) => void;
  onExample: (query: string) => void;
}) {
  return (
    <>
      <RuleShortcuts role="crime" onOpenRules={onOpenRules} />
      <div className="mt-3">
        <div className={SECTION_TITLE}>Статьи и наказания</div>
        <p className="text-xs leading-relaxed text-neutral-400">
          Введи номер статьи или слова — найдутся статьи с наказанием и правила проекта. Например:
        </p>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {["12.8", "ограбление", "похищение", "маска", "оружие"].map((q) => (
            <button
              key={q}
              onClick={() => onExample(q)}
              className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-neutral-200 transition hover:border-sky-400/40 hover:bg-sky-500/10"
            >
              {q}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

// Разделы правил, нужные роли чаще всего: клик открывает раздел во вкладке «Правила»
function RuleShortcuts({
  role,
  onOpenRules,
}: {
  role: UserRole;
  onOpenRules: (categoryId: string) => void;
}) {
  const categories = roleRuleCategories(role, getRules().categories);
  if (categories.length === 0) return null;
  return (
    <div className="mt-1" data-onboarding="start">
      <div className={SECTION_TITLE}>Правила проекта</div>
      <div className="flex flex-wrap gap-1.5">
        {categories.map((c) => (
          <button
            key={c.id}
            onClick={() => onOpenRules(c.id)}
            className="rounded-md border border-violet-400/25 bg-violet-500/10 px-2.5 py-1.5 text-xs font-medium text-violet-200 transition hover:bg-violet-500/25"
          >
            {c.title}
          </button>
        ))}
      </div>
    </div>
  );
}
