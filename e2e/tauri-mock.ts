import type { Page } from "@playwright/test";

export interface TauriCall {
  cmd: string;
  args: Record<string, unknown>;
}

declare global {
  interface Window {
    __tauriCalls: TauriCall[];
  }
}

// Фронтенд ходит в нативную часть через window.__TAURI_INTERNALS__.invoke.
// В обычном браузере её нет, поэтому подставляем заглушку: она отвечает так,
// будто окно видно и всё зарегистрировалось, и пишет вызовы в __tauriCalls —
// по ним тесты проверяют, например, что именно ушло в буфер обмена.
// settings кладутся в persist-хранилище zustand до старта приложения.
export async function mockTauri(page: Page, settings?: Record<string, unknown>): Promise<void> {
  await page.addInitScript((seed) => {
    if (seed && !localStorage.getItem("cafhelper-settings")) {
      localStorage.setItem("cafhelper-settings", JSON.stringify({ state: seed, version: 0 }));
    }

    const calls: TauriCall[] = [];
    window.__tauriCalls = calls;

    Object.defineProperty(window, "__TAURI_INTERNALS__", {
      value: {
        metadata: {
          currentWindow: { label: "main" },
          currentWebview: { windowLabel: "main", label: "main" },
        },
        transformCallback(callback?: (payload: unknown) => void, once = false) {
          const id = crypto.getRandomValues(new Uint32Array(1))[0];
          const prop = `_${id}`;
          Object.defineProperty(window, prop, {
            value: (payload: unknown) => {
              if (once) Reflect.deleteProperty(window, prop);
              return callback?.(payload);
            },
            configurable: true,
          });
          return id;
        },
        unregisterCallback(id: number) {
          Reflect.deleteProperty(window, `_${id}`);
        },
        convertFileSrc: (path: string) => path,
        async invoke(cmd: string, args: Record<string, unknown> = {}) {
          calls.push({ cmd, args });
          if (cmd === "plugin:window|is_visible") return true;
          if (cmd === "plugin:window|get_all_windows") return ["main"];
          return null;
        },
      },
    });
    Object.defineProperty(window, "__TAURI_EVENT_PLUGIN_INTERNALS__", {
      value: { unregisterListener() {} },
    });
  }, settings ?? null);
}

// Тексты, которые приложение положило в буфер обмена через плагин clipboard-manager
export async function clipboardWrites(page: Page): Promise<string[]> {
  const calls = await page.evaluate(() => window.__tauriCalls);
  return calls
    .filter((c) => c.cmd === "plugin:clipboard-manager|write_text")
    .map((c) => String(c.args.text));
}
