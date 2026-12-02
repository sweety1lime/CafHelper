import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { clipboardWrites, mockTauri } from "./tauri-mock";

const SEARCH_PLACEHOLDER = "Опиши ситуацию или статью…";

async function openApp(page: Page, serverId = "atlanta"): Promise<void> {
  await mockTauri(page, { serverId, onboardingDone: true });
  await page.goto("/");
  await expect(page.getByPlaceholder(SEARCH_PLACEHOLDER)).toBeVisible();
}

// Строка-шапка карточки статьи: самый вложенный div, в котором есть бейдж «УК 12.8»
function articleRow(page: Page, ref: string) {
  return page.locator("div").filter({ has: page.getByText(ref, { exact: true }) }).last();
}

test("первый запуск: выбор сервера и тур по интерфейсу", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Выбери свой сервер" })).toBeVisible();

  await page.getByRole("button", { name: "Atlanta", exact: true }).click();
  await expect(page.getByText("Опиши ситуацию своими словами")).toBeVisible();

  await page.getByRole("button", { name: "Пропустить" }).click();
  await expect(page.getByText("Опиши ситуацию своими словами")).toBeHidden();
  await expect(page.getByPlaceholder(SEARCH_PLACEHOLDER)).toBeVisible();
});

test.describe("поиск", () => {
  test.beforeEach(async ({ page }) => openApp(page));

  test("жаргон находит сценарий", async ({ page }) => {
    await page.getByPlaceholder(SEARCH_PLACEHOLDER).fill("ствол за спиной");
    await expect(page.getByText("У гражданина оружие за спиной")).toBeVisible();
  });

  test("запрос в английской раскладке", async ({ page }) => {
    await page.getByPlaceholder(SEARCH_PLACEHOLDER).fill("vbhfylf");
    await expect(page.getByText("Правило Миранды: когда и как зачитывать")).toBeVisible();
  });

  test("правила проекта попадают в общий поиск", async ({ page }) => {
    await page.getByPlaceholder(SEARCH_PLACEHOLDER).fill("deathmatch");
    await expect(page.getByText("DM — Deathmatch")).toBeVisible();
  });

  test("быстрая фраза копируется в буфер", async ({ page }) => {
    await page.getByRole("button", { name: /Миранда \(задержание\)/ }).first().click();
    const writes = await clipboardWrites(page);
    expect(writes.at(-1)).toContain("Вы имеете право хранить молчание");
  });
});

test("калькулятор: сумма срока и строка для рапорта", async ({ page }) => {
  await openApp(page);
  await page.getByPlaceholder(SEARCH_PLACEHOLDER).fill("12.8");

  await articleRow(page, "УК 12.8").getByRole("button", { name: /срок|\+/ }).click();
  await expect(page.getByText("Калькулятор · 1 ст.")).toBeVisible();
  await expect(page.getByText("до 4 лет", { exact: true })).toBeVisible();

  await page.getByTitle("Скопировать строку для рапорта").click();
  expect((await clipboardWrites(page)).at(-1)).toMatch(/^УК 12\.8 \| срок: до 4 лет( \| штраф: до \$[\d,]+)?$/);
});

test("калькулятор: срок в месяцах и верхняя граница штрафа", async ({ page }) => {
  await openApp(page, "miami");
  await page.getByPlaceholder(SEARCH_PLACEHOLDER).fill("15.1");

  await articleRow(page, "УК 15.1").getByRole("button", { name: /срок|\+/ }).click();
  await expect(page.getByText("до 50 месяцев", { exact: true })).toBeVisible();
  await expect(page.getByText("до $100,000", { exact: true })).toBeVisible();
});

test("кодексы: ссылка на статью копируется в формате для чата", async ({ page }) => {
  await openApp(page);
  await page.getByRole("button", { name: "Кодексы", exact: true }).click();
  await page.getByRole("button", { name: /Уголовный/ }).click();
  await page.locator("main button", { hasText: "▼" }).first().click();
  await page.getByTitle("Скопировать ссылку на статью").first().click();
  expect((await clipboardWrites(page)).at(-1)).toMatch(/^УК \d+(\.\d+)* — /);
});

test("статья с неясной поправкой помечена и ведёт на документ", async ({ page }) => {
  await openApp(page, "seattle");
  await page.getByPlaceholder(SEARCH_PLACEHOLDER).fill("злостное неисполнение приговора суда");
  const row = articleRow(page, "УК 16.10.1");
  await expect(row).toBeVisible();
  const card = page.locator("div.cursor-pointer").filter({ has: row });
  await expect(card.getByText("⚠ поправка: статус неясен")).toBeVisible();

  await row.click();
  await expect(card.getByText(/в документе поправки — ★★★★★/)).toBeVisible();
  await card.getByRole("button", { name: "Открыть документ поправки" }).click();
  const opened = await page.evaluate(() =>
    window.__tauriCalls.filter((c) => c.cmd === "plugin:opener|open_url").map((c) => String(c.args.url)),
  );
  expect(opened.at(-1)).toMatch(/^https:\/\/docs\.google\.com\/document\/d\//);
});

test("вкладка «Правила»: категории и карточки", async ({ page }) => {
  await openApp(page);
  await page.getByRole("button", { name: "Правила", exact: true }).click();
  await page.getByRole("button", { name: "Ограбления", exact: true }).click();
  await expect(page.getByText("Минимум 2 грабителя")).toBeVisible();
  await page.getByRole("button", { name: "Госструктуры (ПГО)", exact: true }).click();
  await expect(page.getByText("Удостоверение — по запросу")).toBeVisible();
});

test("законы: главы закона подзаголовками", async ({ page }) => {
  await openApp(page, "phoenix");
  await page.getByRole("button", { name: "Кодексы", exact: true }).click();
  await page.getByRole("button", { name: /Законы/ }).click();
  await page.getByRole("button", { name: /О государственных документах/ }).click();
  await expect(page.getByText("Глава VI. Ордера", { exact: true })).toBeVisible();
});

test.describe("набор «Адвокату»", () => {
  test("карточка показывает цитату нормы из текущей базы", async ({ page }) => {
    await openApp(page);
    await page.getByRole("button", { name: "Сценарии", exact: true }).click();
    await page.getByRole("tab", { name: "Адвокату" }).click();
    await page.getByRole("button", { name: /Почему я должен показывать лицензию/ }).click();
    await expect(page.getByText("На чём основано")).toBeVisible();

    await page.getByRole("button", { name: /ст\. 4 ч\. 1 п\. «г»/ }).click();
    await expect(page.getByText(/мест ограничения свободы/).first()).toBeVisible();
  });

  test("общий поиск находит карточку адвоката", async ({ page }) => {
    await openApp(page);
    await page.getByPlaceholder(SEARCH_PLACEHOLDER).fill("не пускают в кпз");
    await expect(page.getByText("Меня не пускают в КПЗ к подзащитному")).toBeVisible();
  });

  test("поиск по живой формулировке находит ответ про рекомендацию", async ({ page }) => {
    await openApp(page);
    await page.getByPlaceholder(SEARCH_PLACEHOLDER).fill("всё равно на рекомендацию");
    await expect(page.getByText("Сотрудник говорит, что ему всё равно на мою рекомендацию")).toBeVisible();
  });

  test("на сервере без набора — честное сообщение", async ({ page }) => {
    await openApp(page, "newyork");
    await page.getByRole("button", { name: "Сценарии", exact: true }).click();
    await page.getByRole("tab", { name: "Адвокату" }).click();
    await expect(page.getByText(/набор пока не собран/)).toBeVisible();
  });
});

test("черновая база сервера помечена предупреждением", async ({ page }) => {
  await openApp(page, "newyork");
  await expect(page.getByText(/База собрана с форума автоматически/)).toBeVisible();
});

// Каждая база должна грузиться в интерфейсе и отвечать на типовой запрос:
// ловит битый JSON, пустой кодекс или поломку индекса на конкретном сервере
const { servers } = JSON.parse(readFileSync("data/servers.json", "utf-8")) as {
  servers: { id: string; name: string; hasData: boolean }[];
};
for (const server of servers.filter((s) => s.hasData)) {
  test(`база ${server.name} грузится и ищет`, async ({ page }) => {
    await openApp(page, server.id);
    await expect(page.locator("header")).toContainText(server.name);
    await page.getByPlaceholder(SEARCH_PLACEHOLDER).fill("задержание");
    await expect(page.getByText(/^(УК|ПК|КоАП|ДК|Закон) /).first()).toBeVisible();
  });
}
