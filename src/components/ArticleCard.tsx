import { useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import type { Article } from "../types";
import { CODEX_LABELS } from "../types";
import { articleShortRef } from "../lib/clipboard";
import { flagInfo, flagTokens, type FlagInfo } from "../lib/flags";
import { useStore } from "../store/useStore";
import { CopyButton } from "./CopyButton";

function PriorityStars({ value }: { value: string }) {
  const n = parseInt(value, 10);
  if (!n || n < 1) return <span className="text-red-300/90">★ розыск {value}</span>;
  return (
    <span className="text-red-400/90" title={`Приоритет розыска ${n} из 5`}>
      <span className="mr-1 text-red-300/80">приоритет {n}</span>
      {"★".repeat(Math.min(n, 6))}
      <span className="text-white/15">{"★".repeat(Math.max(0, 5 - n))}</span>
    </span>
  );
}

const FLAG_TONES: Record<FlagInfo["tone"], string> = {
  federal: "bg-red-500/15 text-red-300",
  record: "bg-violet-500/15 text-violet-300",
  plain: "bg-white/10 text-neutral-300",
};

// Человекочитаемые бейджи вместо сырых «F/R/S»; «S» и «CR» значат одно и то же
// и дают один бейдж
function FlagBadges({ flags }: { flags: string }) {
  const seen = new Set<string>();
  const badges: { key: string; label: string; hint?: string; cls: string }[] = [];
  for (const token of flagTokens(flags)) {
    const info = flagInfo(token);
    const label = info?.label ?? token;
    if (seen.has(label)) continue;
    seen.add(label);
    badges.push({ key: label, label, hint: info?.hint, cls: FLAG_TONES[info?.tone ?? "plain"] });
  }
  return (
    <span className="inline-flex flex-wrap gap-1">
      {badges.map((b) => (
        <span key={b.key} title={b.hint} className={`rounded px-1 py-px text-[10px] font-medium ${b.cls}`}>
          {b.label}
        </span>
      ))}
    </span>
  );
}

// Карточка статьи. Раскрывается кликом по заголовку — по тексту статьи клик
// ничего не сворачивает, его можно выделять и копировать. Действий три, и у
// каждого одна кнопка в шапке: избранное, калькулятор, ссылка для чата.
export function ArticleCard({
  article,
  matchedTerms,
  defaultOpen = false,
  showChapter = true,
}: {
  article: Article;
  matchedTerms?: string[]; // чем совпал поиск — показывается только в результатах
  defaultOpen?: boolean;
  // закон и глава под заголовком; не нужны там, где они уже стоят заголовками вокруг
  showChapter?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const { favorites, toggleFavorite, calc, toggleCalc, calcHintSeen } = useStore();
  const isFavorite = favorites.includes(article.id);
  const inCalc = calc.includes(article.id);
  const label = CODEX_LABELS[article.codex].short;
  const hasMeta = article.punishment || article.priority || article.flags || article.openAmendments;

  return (
    <div className="rounded-lg border border-white/10 bg-white/5 transition hover:border-white/20">
      <div className="flex items-start gap-2 px-3 py-2">
        <button
          title={isFavorite ? "Убрать из избранного" : "В избранное — статья появится на стартовом экране поиска"}
          aria-label={isFavorite ? "Убрать из избранного" : "В избранное"}
          aria-pressed={isFavorite}
          onClick={() => toggleFavorite(article.id)}
          className={`mt-0.5 shrink-0 text-sm leading-none transition ${
            isFavorite ? "text-amber-300" : "text-neutral-600 hover:text-neutral-300"
          }`}
        >
          {isFavorite ? "★" : "☆"}
        </button>

        <button
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          title={open ? "Свернуть" : "Показать текст статьи"}
          className="min-w-0 flex-1 text-left"
        >
          <span className="flex items-start gap-2">
            <span className="mt-0.5 shrink-0 rounded bg-sky-500/20 px-1.5 py-0.5 text-xs font-semibold text-sky-300">
              {label} {article.number}
            </span>
            <span className="flex-1 text-sm font-medium text-neutral-100">
              {article.title}
              {article.codex === "laws" && showChapter && (
                <span className="mt-0.5 block text-xs font-normal text-neutral-500">
                  {article.chapter}
                  {article.part && <span className="text-neutral-600"> · {article.part}</span>}
                </span>
              )}
            </span>
          </span>
          {hasMeta && (
            <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
              {article.punishment && <span className="text-neutral-300">⚖ {article.punishment}</span>}
              {article.priority && <PriorityStars value={article.priority} />}
              {article.flags && <FlagBadges flags={article.flags} />}
              {article.openAmendments && (
                <span
                  title="Опубликована поправка, которой нет в тексте на форуме. Подробности — в раскрытой статье"
                  className="rounded bg-amber-500/15 px-1 py-px text-[10px] font-medium text-amber-300"
                >
                  ⚠ поправка: статус неясен
                </span>
              )}
            </span>
          )}
          {matchedTerms && matchedTerms.length > 0 && (
            <span className="mt-0.5 block truncate text-[10px] text-neutral-600">
              совпало: {matchedTerms.slice(0, 5).join(", ")}
            </span>
          )}
        </button>

        {article.punishment && (
          <button
            title={
              inCalc
                ? "Убрать из калькулятора"
                : "Добавить в калькулятор наказаний — внизу появится сумма срока и штрафа"
            }
            aria-label={inCalc ? "Убрать из калькулятора" : "В калькулятор наказаний"}
            aria-pressed={inCalc}
            onClick={() => toggleCalc(article.id)}
            className={`shrink-0 rounded-md px-1.5 py-0.5 text-xs font-bold transition ${
              inCalc
                ? "bg-emerald-500/25 text-emerald-300"
                : calcHintSeen
                  ? "text-neutral-500 hover:bg-white/10 hover:text-white"
                  : "border border-emerald-500/30 bg-emerald-500/10 text-emerald-300/90 hover:bg-emerald-500/25"
            }`}
          >
            {/* до первого использования кнопка подписана — так её находят новички */}
            {inCalc ? "✓" : calcHintSeen ? "+" : "＋ срок"}
          </button>
        )}
        <CopyButton text={articleShortRef(article)} title="Скопировать ссылку на статью для чата" />
      </div>

      {open && (
        <div className="px-3 pb-2">
          <p className="whitespace-pre-line text-xs leading-relaxed text-neutral-300 select-text">
            {article.text}
          </p>
          {article.openAmendments && (
            <div className="mt-2 space-y-1.5 rounded-md border border-amber-500/25 bg-amber-500/5 px-2 py-1.5 text-[11px] leading-relaxed text-amber-100/90">
              <p className="font-medium text-amber-300">
                ⚠ Есть поправка, которой нет в тексте на форуме. Принята ли она — неизвестно: уточни у
                юристов своего сервера.
              </p>
              {article.openAmendments.map((o) => (
                <div key={`${o.source} ${o.note}`}>
                  <p className="select-text">{o.note}</p>
                  <button
                    onClick={() => void openUrl(o.source).catch(() => {})}
                    className="text-[10px] text-amber-300/80 underline decoration-dotted transition hover:text-amber-200"
                  >
                    Открыть документ поправки
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
