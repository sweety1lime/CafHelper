import { useState } from "react";
import type { Article } from "../types";
import { CODEX_LABELS } from "../types";
import { calcClipboardString, formatTerm, summarizeCalc } from "../lib/penalty";
import { articleShortRef } from "../lib/clipboard";
import { useStore } from "../store/useStore";
import { newPinId, showPin } from "../overlay/pins";
import { CopyButton } from "./CopyButton";

// Заголовок окна-пина из выбранных статей: «УК 12.8, УК 17.5» либо «N статей»
function pinTitle(list: Article[]): string {
  const labels = list.map((a) => `${CODEX_LABELS[a.codex].short} ${a.number}`);
  const joined = labels.join(", ");
  return joined.length <= 32 ? joined : `${labels.length} статей`;
}

// Панель калькулятора наказаний: суммирует сроки и штрафы отмеченных статей.
// Свёрнута в одну строку — она висит под любой вкладкой, а список статей
// нужен только чтобы убрать лишнюю.
export function CalcBar({ articles }: { articles: Article[] }) {
  const { calc, toggleCalc, clearCalc, serverId, addPin } = useStore();
  const [expanded, setExpanded] = useState(false);
  const selected = calc
    .map((id) => articles.find((a) => a.id === id))
    .filter((a): a is Article => Boolean(a));
  if (selected.length === 0) return null;

  const sum = summarizeCalc(selected);

  const pinToWindow = () => {
    if (!serverId) return;
    const pin = {
      id: newPinId("art"),
      title: pinTitle(selected),
      kind: "articles" as const,
      serverId,
      items: selected.map((a) => ({
        articleId: a.id,
        ref: articleShortRef(a),
        text: a.text,
        punishment: a.punishment,
      })),
    };
    addPin(pin);
    void showPin(pin);
  };

  return (
    <div className="shrink-0 border-t border-emerald-500/25 bg-emerald-500/10 px-3 py-2">
      <div className="flex items-center gap-2">
        <button
          title={expanded ? "Свернуть список статей" : "Показать статьи — убрать лишнюю"}
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="shrink-0 rounded-md text-xs font-semibold whitespace-nowrap text-emerald-300 transition hover:text-emerald-200"
        >
          Калькулятор · {selected.length} ст.{" "}
          <span className="text-[9px] text-emerald-300/70">{expanded ? "▼" : "▲"}</span>
        </button>
        <span className="flex min-w-0 flex-1 flex-wrap gap-x-2 text-xs text-neutral-200">
          {sum.months > 0 && (
            <span className="whitespace-nowrap">
              срок: <b>{formatTerm(sum)}</b>
            </span>
          )}
          {sum.fine > 0 && (
            <span className="whitespace-nowrap">
              штраф: <b>до ${sum.fine.toLocaleString("en-US")}</b>
            </span>
          )}
        </span>
        <CopyButton
          text={calcClipboardString(selected, sum)}
          title="Скопировать строку для рапорта"
        />
        <button
          title="Вынести статьи в отдельное окно-пин"
          onClick={pinToWindow}
          className="shrink-0 rounded-md px-1.5 py-0.5 text-xs text-neutral-400 transition hover:bg-white/10 hover:text-white"
        >
          📌
        </button>
        <button
          title="Очистить калькулятор"
          onClick={clearCalc}
          className="rounded-md px-1.5 py-0.5 text-xs text-neutral-400 transition hover:bg-white/10 hover:text-white"
        >
          ✕
        </button>
      </div>
      {expanded && (
        <div className="mt-1 flex flex-wrap gap-1">
          {selected.map((a) => (
            <button
              key={a.id}
              title={`${a.title} — убрать`}
              onClick={() => toggleCalc(a.id)}
              className="rounded bg-white/10 px-1.5 py-0.5 text-xs text-neutral-300 transition hover:bg-red-500/20 hover:text-red-300"
            >
              {CODEX_LABELS[a.codex].short} {a.number} ✕
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
