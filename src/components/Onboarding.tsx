import { useEffect, useState } from "react";
import { useStore } from "../store/useStore";
import type { UserRole } from "../lib/roles";

// Одноразовый тур при первом запуске: 4 подсказки с подсветкой элемента.
// Цели помечены атрибутом data-onboarding="…"; рамка рисуется по
// getBoundingClientRect — без порталов и сторонних библиотек.
const ROLE_STEPS: Record<UserRole, { search: string; start: string; tabs: string }> = {
  officer: {
    search: "Опиши ситуацию своими словами — например «ствол за спиной». Поиск понимает жаргон и опечатки.",
    start: "Не знаешь, с чего начать? Выбери ситуацию — соберу порядок действий, статьи и готовые фразы. Ниже — все сценарии списком.",
    tabs: "«Кодексы» — полные тексты законов. «Правила» — правила проекта, в том числе госструктур.",
  },
  lawyer: {
    search: "Опиши ситуацию — например «не пускают в кпз» — или введи номер статьи: «12.8».",
    start: "Правила госструктур — что сотрудник обязан тебе дать. Ниже — частые вопросы адвоката с нормами.",
    tabs: "«Кодексы» — полные тексты законов. «Правила» — правила проекта, в том числе госструктур.",
  },
  crime: {
    search: "Введи номер статьи («12.8») или слова («ограбление») — найдутся статьи с наказанием и правила.",
    start: "Правила ограблений, похищений, зон и крим. организаций — по разделам.",
    tabs: "«Правила» — весь свод правил проекта с поиском. «Кодексы» — полные тексты законов.",
  },
};

function steps(role: UserRole): { target: string; text: (hotkey: string) => string }[] {
  const t = ROLE_STEPS[role];
  return [
    { target: "search", text: () => t.search },
    { target: "start", text: () => t.start },
    { target: "tabs", text: () => t.tabs },
    {
      target: "header",
      text: (hotkey) =>
        `Esc скрывает окно, ${hotkey} открывает снова. ⚙ — настройки: сервер, роль, горячая клавиша, обновление базы. Окно можно перетаскивать за шапку.`,
    },
  ];
}

export function Onboarding({ role }: { role: UserRole }) {
  const { hotkey, setOnboardingDone } = useStore();
  const [step, setStep] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const tour = steps(role);

  useEffect(() => {
    const el = document.querySelector(`[data-onboarding="${tour[step].target}"]`);
    setRect(el ? el.getBoundingClientRect() : null);
  }, [step]);

  const last = step === tour.length - 1;

  return (
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 bg-black/60" onClick={setOnboardingDone} />
      {rect && (
        <div
          className="pointer-events-none absolute rounded-lg border-2 border-sky-400/90 shadow-[0_0_0_9999px_rgba(0,0,0,0.6)]"
          style={{ left: rect.left - 4, top: rect.top - 4, width: rect.width + 8, height: rect.height + 8 }}
        />
      )}
      <div className="absolute inset-x-3 bottom-3 rounded-xl border border-white/15 bg-neutral-900 p-3 shadow-2xl">
        <p className="text-xs leading-relaxed text-neutral-200">{tour[step].text(hotkey)}</p>
        <div className="mt-2.5 flex items-center gap-2">
          <div className="flex flex-1 gap-1">
            {tour.map((_, i) => (
              <span
                key={i}
                className={`h-1 w-4 rounded-full ${i <= step ? "bg-sky-400" : "bg-white/15"}`}
              />
            ))}
          </div>
          <button
            onClick={setOnboardingDone}
            className="px-2 py-1 text-xs text-neutral-500 transition hover:text-neutral-300"
          >
            Пропустить
          </button>
          <button
            onClick={() => (last ? setOnboardingDone() : setStep(step + 1))}
            className="rounded-md bg-sky-500/25 px-3 py-1 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/40"
          >
            {last ? "Понятно" : "Далее"}
          </button>
        </div>
      </div>
    </div>
  );
}
