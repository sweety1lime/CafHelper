import { useMemo, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { getRules } from "../data/loader";
import type { SearchEngine } from "../search/engine";
import { orderRuleCategories, type UserRole } from "../lib/roles";
import type { Rule } from "../types";

// Вкладка «Правила»: OOC/RP-правила проекта (ограбления, похищения, DM/RK/PG),
// общие для всех серверов. Сверху — поиск по всему своду и разделы в порядке,
// удобном роли; ниже — пункты раздела.
export function RulesView({
  engine,
  role,
  category,
  onCategory,
}: {
  engine: SearchEngine;
  role: UserRole;
  category: string | null;
  onCategory: (id: string) => void;
}) {
  const { categories: all, updated } = getRules();
  const categories = useMemo(() => orderRuleCategories(role, all), [role, all]);
  const cat = categories.find((c) => c.id === category) ?? categories[0];
  const [query, setQuery] = useState("");
  const hits = useMemo(() => engine.searchRules(query).filter((h) => !h.weak), [engine, query]);
  const searching = query.trim().length > 1;

  return (
    <div className="flex h-full flex-col">
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Найти в правилах: «дм», «маска», «выкуп»…"
        className="mb-2 w-full shrink-0 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-sm text-neutral-100 placeholder-neutral-500 outline-none focus:border-sky-400/60"
      />

      {searching ? (
        <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1">
          {hits.length === 0 && (
            <p className="mt-4 text-center text-xs text-neutral-500">
              В правилах такого нет. Попробуй другие слова.
            </p>
          )}
          {hits.map((h) => (
            <RuleCard
              key={h.item.docId}
              rule={h.item}
              categoryTitle={h.item.categoryTitle}
              defaultOpen={hits.length === 1}
            />
          ))}
        </div>
      ) : (
        <>
          <div className="mb-2 flex shrink-0 flex-wrap gap-1">
            {categories.map((c) => (
              <button
                key={c.id}
                onClick={() => onCategory(c.id)}
                className={`rounded-md px-2 py-1 text-xs font-medium transition ${
                  c.id === cat?.id
                    ? "bg-white/15 text-white"
                    : "text-neutral-400 hover:bg-white/5 hover:text-neutral-200"
                }`}
              >
                {c.title}
              </button>
            ))}
          </div>

          {cat && (
            <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1">
              {cat.intro && <p className="text-xs text-neutral-400">{cat.intro}</p>}
              {cat.rules.map((r) => (
                <RuleCard key={r.id} rule={r} />
              ))}
              <button
                onClick={() => void openUrl(cat.source).catch(() => {})}
                className="mt-1 text-[10px] text-neutral-600 underline decoration-dotted transition hover:text-neutral-400"
              >
                Источник на форуме
              </button>
              <p className="pb-1 text-[10px] text-neutral-600">
                Правила от: {updated}. Финальное слово — за администрацией сервера.
              </p>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// Свёрнутый пункт — номер, название и наказание: раздел можно пробежать глазами,
// а тексты пунктов бывают длиной в экран
export function RuleCard({
  rule,
  categoryTitle,
  defaultOpen = false,
}: {
  rule: Rule;
  categoryTitle?: string;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div className="rounded-lg border border-white/10 bg-white/5">
      <button
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="w-full px-3 py-2 text-left"
      >
        {categoryTitle && (
          <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-violet-300/80">
            Правила · {categoryTitle}
          </div>
        )}
        <div className="flex items-start gap-2">
          {rule.code && (
            <span className="mt-0.5 shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-[11px] font-semibold text-neutral-300">
              {rule.code}
            </span>
          )}
          <span className="flex-1 text-sm font-medium text-neutral-100">{rule.title}</span>
          <span className="mt-0.5 text-xs text-neutral-500">{open ? "▲" : "▼"}</span>
        </div>
        {rule.punishment && (
          <div className="mt-1 text-xs text-neutral-300">⚖ {rule.punishment}</div>
        )}
      </button>
      {open && (
        <div className="px-3 pb-2">
          <p className="whitespace-pre-line text-xs leading-relaxed text-neutral-300 select-text">
            {rule.text}
          </p>
          {rule.forOfficer && (
            <div className="mt-1.5 rounded-md border border-sky-500/25 bg-sky-500/10 px-2 py-1 text-xs text-sky-200/90">
              <span className="font-semibold text-sky-300">Сотруднику: </span>
              {rule.forOfficer}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
