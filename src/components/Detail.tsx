import { useState, type ReactNode } from "react";
import { CopyButton } from "./CopyButton";

const TONES = {
  scenario: {
    row: "border-emerald-500/25 bg-emerald-500/5 hover:bg-emerald-500/10",
    badge: "bg-emerald-500/20 text-emerald-300",
  },
  role: {
    row: "border-indigo-500/25 bg-indigo-500/5 hover:bg-indigo-500/10",
    badge: "bg-indigo-500/20 text-indigo-300",
  },
};

type Tone = keyof typeof TONES;

// Строка списка: сценарий или ответ набора открывается отдельным экраном,
// поэтому в списке — только заголовок
export function OpenRow({
  badge,
  tone,
  title,
  onOpen,
}: {
  badge?: string;
  tone: Tone;
  title: string;
  onOpen: () => void;
}) {
  return (
    <button
      onClick={onOpen}
      className={`flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-left transition ${TONES[tone].row}`}
    >
      {badge && (
        <span className={`shrink-0 rounded px-1.5 py-0.5 text-xs font-semibold ${TONES[tone].badge}`}>
          {badge}
        </span>
      )}
      <span className="flex-1 text-sm font-medium text-neutral-100">{title}</span>
      <span className="text-neutral-500">›</span>
    </button>
  );
}

export interface DetailSection {
  id: string;
  label: string;
  count?: number; // 0 — раздел пуст и не показывается
  content: ReactNode;
}

// Экран сценария или ответа. Шапка с «Назад» и переключатель разделов стоят на
// месте при прокрутке: фразы и статьи открываются одним кликом, а не ищутся
// в конце карточки, которая выше окна.
export function DetailView({
  badge,
  tone,
  title,
  sections,
  onBack,
}: {
  badge: string;
  tone: Tone;
  title: string;
  sections: DetailSection[];
  onBack: () => void;
}) {
  const visible = sections.filter((s) => s.count !== 0);
  const [active, setActive] = useState(visible[0]?.id);
  const current = visible.find((s) => s.id === active) ?? visible[0];

  return (
    <div className="flex h-full flex-col gap-2">
      <div className="shrink-0">
        <button
          onClick={onBack}
          className="rounded-md px-1 py-0.5 text-xs text-neutral-400 transition hover:bg-white/5 hover:text-white"
        >
          ← Назад
        </button>
        <div className="mt-1 flex items-start gap-2">
          <span className={`mt-0.5 shrink-0 rounded px-1.5 py-0.5 text-xs font-semibold ${TONES[tone].badge}`}>
            {badge}
          </span>
          <h2 className="flex-1 text-sm font-semibold text-neutral-100">{title}</h2>
        </div>
      </div>

      <div role="tablist" className="flex shrink-0 flex-wrap gap-1 border-b border-white/10 pb-2">
        {visible.map((s) => (
          <button
            key={s.id}
            role="tab"
            aria-selected={s.id === current?.id}
            onClick={() => setActive(s.id)}
            className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
              s.id === current?.id
                ? "bg-white/15 text-white"
                : "text-neutral-400 hover:bg-white/5 hover:text-neutral-200"
            }`}
          >
            {s.label}
            {s.count != null && <span className="ml-1 text-neutral-500">{s.count}</span>}
          </button>
        ))}
      </div>

      {/* key сбрасывает прокрутку при смене раздела */}
      <div key={current?.id} role="tabpanel" className="min-h-0 flex-1 overflow-y-auto pr-1">
        {current?.content}
      </div>
    </div>
  );
}

export function PhraseList({ phrases }: { phrases: string[] }) {
  return (
    <div className="space-y-1.5">
      <p className="text-[11px] text-neutral-500">⧉ кладёт фразу в буфер — вставь в чат игры</p>
      {phrases.map((phrase, i) => (
        <div
          key={i}
          className="flex items-start gap-1.5 rounded bg-white/5 px-2 py-1.5 text-xs leading-relaxed text-neutral-200"
        >
          <span className="flex-1 select-text">{phrase}</span>
          <CopyButton text={phrase} title="Скопировать фразу" />
        </div>
      ))}
    </div>
  );
}
