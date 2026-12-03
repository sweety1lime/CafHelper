import { useEffect, useMemo, useState } from "react";
import { getServers, loadServerBundle } from "./data/loader";
import { DRAFT_WARNING, type ServerDataBundle } from "./types";
import { SearchEngine } from "./search/engine";
import { applyAllHotkeys, hideOverlay } from "./overlay/hotkey";
import { useStore } from "./store/useStore";
import { SearchView } from "./components/SearchView";
import { CodexView } from "./components/CodexView";
import { RulesView } from "./components/RulesView";
import { SettingsView } from "./components/SettingsView";
import { ServerPicker } from "./components/ServerPicker";
import { RolePicker } from "./components/RolePicker";
import { roleTitle, type UserRole } from "./lib/roles";
import { CalcBar } from "./components/CalcBar";
import { Onboarding } from "./components/Onboarding";
import "./index.css";

type Tab = "search" | "codex" | "rules";

const TAB_LABELS: Record<Tab, string> = {
  search: "Поиск",
  codex: "Кодексы",
  rules: "Правила",
};

// крайму правила проекта нужнее кодексов
const TAB_ORDER: Record<UserRole, Tab[]> = {
  officer: ["search", "codex", "rules"],
  lawyer: ["search", "codex", "rules"],
  crime: ["search", "rules", "codex"],
};

export default function App() {
  const { serverId, role, hotkey, autoHide, setServer, setRole, onboardingDone, pins } = useStore();
  const [tab, setTab] = useState<Tab>("search");
  // раздел вкладки «Правила» живёт здесь: на него ведут кнопки со стартового экрана поиска
  const [rulesCategory, setRulesCategory] = useState<string | null>(null);
  // настройки открываются поверх вкладок, чтобы по закрытии вернуться туда, где был
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [hotkeyErrors, setHotkeyErrors] = useState<Record<string, string>>({});
  // инкремент заставляет перечитать данные после обновления базы
  const [dataRevision, setDataRevision] = useState(0);

  // база грузится асинхронно (ленивые чанки, см. loader.ts)
  const [bundle, setBundle] = useState<ServerDataBundle | null>(null);
  const [bundleLoading, setBundleLoading] = useState(false);
  useEffect(() => {
    if (!serverId) {
      setBundle(null);
      return;
    }
    let stale = false;
    setBundleLoading(true);
    void loadServerBundle(serverId).then((b) => {
      if (stale) return;
      setBundle(b);
      setBundleLoading(false);
    });
    return () => {
      stale = true;
    };
  }, [serverId, dataRevision]);
  const engine = useMemo(() => (bundle ? new SearchEngine(bundle) : null), [bundle]);

  useEffect(() => {
    applyAllHotkeys(hotkey, pins).then(setHotkeyErrors);
  }, [hotkey, pins]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") void hideOverlay();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // автоскрытие: клик обратно в игру уводит фокус — прячем оверлей (вернуть — хоткей)
  useEffect(() => {
    if (!autoHide) return;
    const onBlur = () => void hideOverlay();
    window.addEventListener("blur", onBlur);
    return () => window.removeEventListener("blur", onBlur);
  }, [autoHide]);

  const serverName = getServers().find((s) => s.id === serverId)?.name;
  const ready = bundle && engine && serverId && role && !bundleLoading;

  const openTab = (t: Tab) => {
    setTab(t);
    setSettingsOpen(false);
  };

  return (
    <div className="flex h-screen flex-col overflow-hidden rounded-xl border border-white/15 bg-neutral-900/95 shadow-2xl">
      {/* Шапка — зона перетаскивания окна */}
      <header
        data-tauri-drag-region
        data-onboarding="header"
        className="flex shrink-0 items-center gap-2 border-b border-white/10 px-3 py-2"
      >
        <span data-tauri-drag-region className="text-sm font-bold text-neutral-100">
          Caf<span className="text-sky-400">Helper</span>
        </span>
        {serverName && (
          <span className="flex min-w-0 items-center gap-1 rounded bg-white/10 px-1.5 py-0.5 text-xs text-neutral-300">
            {ready ? (
              <button
                title="Сменить сервер или роль"
                onClick={() => setSettingsOpen(true)}
                className="truncate transition hover:text-white"
              >
                {serverName} · {roleTitle(role)}
              </button>
            ) : (
              <span className="truncate">{serverName}</span>
            )}
            {bundle?.draft && (
              <span title={DRAFT_WARNING} className="shrink-0 cursor-help text-amber-300/90">
                ⚠
              </span>
            )}
          </span>
        )}
        <span data-tauri-drag-region className="flex-1" />
        <span
          className="text-xs whitespace-nowrap text-neutral-600 max-[420px]:hidden"
          title={`${hotkey} — скрыть/показать оверлей`}
        >
          {hotkey} — скрыть
        </span>
        {ready && (
          <button
            title="Настройки"
            aria-label="Настройки"
            aria-pressed={settingsOpen}
            onClick={() => setSettingsOpen((v) => !v)}
            className={`rounded-md px-1.5 py-0.5 text-sm transition ${
              settingsOpen
                ? "bg-white/15 text-white"
                : "text-neutral-400 hover:bg-white/10 hover:text-white"
            }`}
          >
            ⚙
          </button>
        )}
        <button
          title={`Скрыть оверлей (Esc, ${hotkey})`}
          onClick={() => void hideOverlay()}
          className="rounded-md px-2 py-0.5 text-neutral-400 transition hover:bg-white/10 hover:text-white"
        >
          —
        </button>
      </header>

      {bundleLoading ? (
        <main className="flex flex-1 items-center justify-center text-xs text-neutral-500">
          Загрузка базы…
        </main>
      ) : !bundle || !engine || !serverId ? (
        <main className="flex-1 overflow-hidden p-3">
          <ServerPicker onPick={setServer} />
        </main>
      ) : !role ? (
        <main className="flex-1 overflow-hidden p-3">
          <RolePicker onPick={setRole} />
        </main>
      ) : (
        <>
          <nav className="flex shrink-0 gap-1 px-3 pt-2" data-onboarding="tabs">
            {TAB_ORDER[role].map((t) => {
              const active = !settingsOpen && tab === t;
              return (
                <button
                  key={t}
                  onClick={() => openTab(t)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                    active
                      ? "bg-white/15 text-white"
                      : "text-neutral-400 hover:bg-white/5 hover:text-neutral-200"
                  }`}
                >
                  {TAB_LABELS[t]}
                </button>
              );
            })}
          </nav>

          <main className="min-h-0 flex-1 p-3">
            {settingsOpen && (
              <SettingsView
                bundle={bundle}
                hotkeyErrors={hotkeyErrors}
                onDataUpdated={() => setDataRevision((r) => r + 1)}
              />
            )}
            {/* вкладки не размонтируются, а прячутся: запрос, открытая глава и
                прокрутка переживают переход на другую вкладку и в настройки */}
            <div className={tab === "search" && !settingsOpen ? "h-full" : "hidden"}>
              <SearchView
                engine={engine}
                bundle={bundle}
                role={role}
                active={tab === "search" && !settingsOpen}
                onOpenRules={(id) => {
                  setRulesCategory(id);
                  openTab("rules");
                }}
              />
            </div>
            <div className={tab === "codex" && !settingsOpen ? "h-full" : "hidden"}>
              <CodexView bundle={bundle} engine={engine} />
            </div>
            <div className={tab === "rules" && !settingsOpen ? "h-full" : "hidden"}>
              <RulesView
                engine={engine}
                role={role}
                category={rulesCategory}
                onCategory={setRulesCategory}
              />
            </div>
          </main>

          {!settingsOpen && <CalcBar articles={bundle.articles} />}
          {!onboardingDone && <Onboarding role={role} />}
        </>
      )}
    </div>
  );
}
