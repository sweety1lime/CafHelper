import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { clipboardWrites, mockTauri } from "./tauri-mock";

async function openApp(page: Page, serverId = "atlanta", role = "officer"): Promise<void> {
  await mockTauri(page, { serverId, role, onboardingDone: true });
  await page.goto("/");
  // база сервера грузится лениво; на холодном dev-сервере при параллельном
  // прогоне Vite собирает её JSON дольше стандартных 5 секунд
  await expect(searchInput(page)).toBeVisible({ timeout: 20_000 });
}

// у каждой роли своя подсказка в поле поиска, поэтому ищем поле по метке тура
function searchInput(page: Page) {
  return page.locator('[data-onboarding="search"]');
}

// Строка-шапка карточки статьи: самый вложенный div, в котором есть бейдж «УК 12.8»
function articleRow(page: Page, ref: string) {
  return page.locator("div").filter({ has: page.getByText(ref, { exact: true }) }).last();
}

test("первый запуск: выбор сервера, роли и тур по интерфейсу", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Выбери свой сервер" })).toBeVisible();

  await page.getByRole("button", { name: "Atlanta", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Кто ты на сервере?" })).toBeVisible();
  await page.getByRole("button", { name: /^Сотрудник/ }).click();
  await expect(page.getByText("Опиши ситуацию своими словами")).toBeVisible();

  await page.getByRole("button", { name: "Пропустить" }).click();
  await expect(page.getByText("Опиши ситуацию своими словами")).toBeHidden();
  await expect(searchInput(page)).toBeVisible();
});

test.describe("поиск", () => {
  test.beforeEach(async ({ page }) => openApp(page));

  test("жаргон находит сценарий", async ({ page }) => {
    await searchInput(page).fill("ствол за спиной");
    await expect(page.getByText("У гражданина оружие за спиной")).toBeVisible();
  });

  test("запрос в английской раскладке", async ({ page }) => {
    await searchInput(page).fill("vbhfylf");
    await expect(page.getByText("Правило Миранды: когда и как зачитывать")).toBeVisible();
  });

  test("правила проекта попадают в общий поиск", async ({ page }) => {
    await searchInput(page).fill("deathmatch");
    // тот же пункт есть и в скрытой вкладке «Правила» — она остаётся в DOM
    await expect(page.getByText("DM — Deathmatch").filter({ visible: true })).toBeVisible();
  });

  test("быстрая фраза копируется в буфер", async ({ page }) => {
    await page.getByRole("button", { name: /Миранда \(задержание\)/ }).first().click();
    const writes = await clipboardWrites(page);
    expect(writes.at(-1)).toContain("Вы имеете право хранить молчание");
  });
});

test("калькулятор: сумма срока и строка для рапорта", async ({ page }) => {
  await openApp(page);
  await searchInput(page).fill("12.8");

  await articleRow(page, "УК 12.8").getByRole("button", { name: /калькулятор/ }).click();
  await expect(page.getByText("Калькулятор · 1 ст.")).toBeVisible();
  await expect(page.getByText("до 4 лет", { exact: true })).toBeVisible();

  await page.getByTitle("Скопировать строку для рапорта").click();
  expect((await clipboardWrites(page)).at(-1)).toMatch(/^УК 12\.8 \| срок: до 4 лет( \| штраф: до \$[\d,]+)?$/);
});

test("калькулятор: срок в месяцах и верхняя граница штрафа", async ({ page }) => {
  await openApp(page, "miami");
  await searchInput(page).fill("15.1");

  await articleRow(page, "УК 15.1").getByRole("button", { name: /калькулятор/ }).click();
  await expect(page.getByText("до 50 месяцев", { exact: true })).toBeVisible();
  await expect(page.getByText("до $100,000", { exact: true })).toBeVisible();
});

// строка оглавления: «Глава … 12 ›»
function chapterRow(page: Page) {
  return page.getByRole("button", { name: /\d+ ›$/ });
}

test.describe("кодексы", () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page);
    await page.getByRole("button", { name: "Кодексы", exact: true }).click();
  });

  test("ссылка на статью копируется в формате для чата", async ({ page }) => {
    await page.getByRole("button", { name: /Уголовный/ }).click();
    await chapterRow(page).first().click();
    // скрытые вкладки остаются в DOM, кнопку берём только из видимой
    await page.getByTitle("Скопировать ссылку на статью").filter({ visible: true }).first().click();
    expect((await clipboardWrites(page)).at(-1)).toMatch(/^УК \d+(\.\d+)* — /);
  });

  test("глава открывается экраном, «Дальше» ведёт в следующую", async ({ page }) => {
    const second = (await chapterRow(page).nth(1).innerText()).replace(/\s*\d+ ›$/, "");
    await chapterRow(page).first().click();
    await page.getByRole("button", { name: /^Дальше:/ }).click();
    await expect(page.getByRole("heading", { name: second })).toBeVisible();

    await page.getByRole("button", { name: "← Все главы" }).click();
    await expect(chapterRow(page).first()).toBeVisible();
  });

  test("номер раскрывает статью, на кнопках — совпадения по кодексам", async ({ page }) => {
    await page.getByPlaceholder(/Найти статью/).fill("12.8");
    await expect(page.getByRole("button", { expanded: true, name: /УК 12\.8/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /^УК найдено \d+/ })).toBeVisible();
  });

  test("поиск не теряет главу: после очистки — снова в ней", async ({ page }) => {
    await chapterRow(page).first().click();
    const heading = page.getByRole("heading").filter({ visible: true }).first();
    const title = await heading.innerText();
    await page.getByPlaceholder(/Найти статью/).fill("оружие");
    await expect(page.getByRole("heading", { name: title })).toBeHidden();
    await page.getByRole("button", { name: "Очистить поиск" }).click();
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
  });
});

test("вкладки не теряют состояние при переключении", async ({ page }) => {
  await openApp(page);
  await searchInput(page).fill("ствол за спиной");
  await page.getByRole("button", { name: "Кодексы", exact: true }).click();
  await page.getByRole("button", { name: "Поиск", exact: true }).click();
  await expect(searchInput(page)).toHaveValue("ствол за спиной");
  await expect(searchInput(page)).toBeFocused();
});

test("статья с неясной поправкой помечена и ведёт на документ", async ({ page }) => {
  await openApp(page, "seattle");
  await searchInput(page).fill("злостное неисполнение приговора суда");
  const row = articleRow(page, "УК 16.10.1");
  await expect(row).toBeVisible();
  const card = row.locator("xpath=..");
  await expect(card.getByText("⚠ поправка: статус неясен")).toBeVisible();

  await row.getByRole("button", { expanded: false }).click();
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
    await openApp(page, "atlanta", "lawyer");
    await page.getByRole("button", { name: /Почему я должен показывать лицензию/ }).click();
    await expect(page.getByText("На чём основано")).toBeVisible();

    await page.getByRole("button", { name: /ст\. 4 ч\. 1 п\. «г»/ }).click();
    await expect(page.getByText(/мест ограничения свободы/).first()).toBeVisible();
  });

  test("общий поиск находит карточку адвоката", async ({ page }) => {
    await openApp(page, "atlanta", "lawyer");
    await searchInput(page).fill("не пускают в кпз");
    await expect(page.getByText("Меня не пускают в КПЗ к подзащитному")).toBeVisible();
  });

  test("поиск по живой формулировке находит ответ про рекомендацию", async ({ page }) => {
    await openApp(page, "atlanta", "lawyer");
    await searchInput(page).fill("всё равно на рекомендацию");
    await expect(page.getByText("Сотрудник говорит, что ему всё равно на мою рекомендацию")).toBeVisible();
  });

  test("на сервере без набора — честное сообщение", async ({ page }) => {
    await openApp(page, "newyork", "lawyer");
    await expect(page.getByText(/пока не собраны/)).toBeVisible();
  });
});

test.describe("роли", () => {
  test("сотруднику ответы адвокату — в свёрнутом блоке «Для других ролей»", async ({ page }) => {
    await openApp(page);
    await searchInput(page).fill("не пускают в кпз");
    const card = page.getByText("Меня не пускают в КПЗ к подзащитному");
    await expect(card).toBeHidden();
    await page.getByRole("button", { name: /Для других ролей/ }).click();
    await expect(card).toBeVisible();
  });

  test("крайм: стартовый экран ведёт в раздел правил", async ({ page }) => {
    await openApp(page, "atlanta", "crime");
    await expect(page.locator("nav button").nth(1)).toHaveText("Правила");
    await page.getByRole("button", { name: "Ограбления", exact: true }).click();
    await expect(page.getByText("Минимум 2 грабителя")).toBeVisible();
  });

  test("роль меняется в настройках", async ({ page }) => {
    await openApp(page);
    await page.getByRole("button", { name: "Настройки" }).click();
    await page.locator("select").nth(1).selectOption("crime");
    await expect(page.locator("header")).toContainText("Atlanta · Крайм");
  });
});

test.describe("карточка статьи", () => {
  test("звёзды и юрисдикция из названия — приоритетом и бейджами", async ({ page }) => {
    await openApp(page);
    await searchInput(page).fill("ук 12.8");
    const row = articleRow(page, "УК 12.8");
    await expect(row).toContainText("Незаконный оборот оружия");
    // карточка раскрыта: приставки нет ни в названии, ни в начале текста
    const card = row.locator("xpath=..");
    await expect(card.getByText(/любые действия, нарушающие/)).toHaveText(/^Незаконный оборот оружия/);
    await expect(card).not.toContainText("[Федеральная");
    await expect(row.getByText("приоритет 4")).toBeVisible();
    await expect(row.getByText("Федеральная", { exact: true })).toBeVisible();
    await expect(row.getByText("Региональная", { exact: true })).toBeVisible();
  });

  // расшифровка — по легенде в общей части УК серверов
  test("пометка R — региональная юрисдикция, а не розыск", async ({ page }) => {
    await openApp(page, "phoenix");
    await searchInput(page).fill("ук 6.4");
    await expect(articleRow(page, "УК 6.4").getByText("Региональная", { exact: true })).toBeVisible();
  });

  test("пометка S — судимость", async ({ page }) => {
    await openApp(page, "chicago");
    await searchInput(page).fill("ук 6.1.1");
    await expect(articleRow(page, "УК 6.1.1").getByText("Судимость", { exact: true })).toBeVisible();
  });

  test("клик по тексту статьи не сворачивает её", async ({ page }) => {
    await openApp(page);
    await searchInput(page).fill("ук 12.8");
    const row = articleRow(page, "УК 12.8");
    const toggle = row.getByRole("button", { expanded: true });
    await row.locator("xpath=..").getByText(/любые действия, нарушающие/).click();
    await expect(toggle).toBeVisible();
  });
});

test.describe("экран сценария", () => {
  test("фразы и статьи — разделами, «Назад» возвращает к выдаче", async ({ page }) => {
    await openApp(page);
    await searchInput(page).fill("ствол за спиной");
    await page.getByRole("button", { name: /У гражданина оружие за спиной/ }).click();
    await expect(page.getByRole("tab", { name: /Порядок/ })).toHaveAttribute("aria-selected", "true");

    await page.getByRole("tab", { name: /Фразы/ }).click();
    await page.getByRole("tabpanel").getByTitle("Скопировать фразу").first().click();
    expect((await clipboardWrites(page)).at(-1)?.length).toBeGreaterThan(10);

    await page.getByRole("tab", { name: /Статьи/ }).click();
    await expect(page.getByRole("tabpanel").getByText(/^(УК|ПК|КоАП|ДК|Закон) /).first()).toBeVisible();

    await page.getByRole("button", { name: "← Назад" }).click();
    await expect(searchInput(page)).toHaveValue("ствол за спиной");
  });

  test("мастер ситуаций ведёт к экрану сценария", async ({ page }) => {
    await openApp(page);
    await page.getByRole("button", { name: "Задержание", exact: true }).click();
    await page.getByRole("button", { name: "Застигнут на месте", exact: true }).click();
    // первая — в ответе мастера, та же строка есть и в каталоге «Все сценарии» ниже
    await page.getByRole("button", { name: /Правило Миранды: когда и как зачитывать/ }).first().click();
    await expect(page.getByRole("heading", { name: "Правило Миранды: когда и как зачитывать" })).toBeVisible();

    await page.getByRole("button", { name: "← Назад" }).click();
    await expect(page.getByRole("button", { name: "Застигнут на месте" })).toBeVisible();
  });

  test("сотруднику все сценарии — на стартовом экране", async ({ page }) => {
    await openApp(page);
    await expect(page.getByText("Все сценарии")).toBeVisible();
    await expect(page.getByRole("button", { name: /Выход под залог/ })).toBeVisible();
  });
});

test("номер статьи в запросе: статья первой и раскрыта", async ({ page }) => {
  await openApp(page, "atlanta", "crime");
  await searchInput(page).fill("ук 12.8");
  const first = page.locator('[data-onboarding="search"] + div > *').first();
  await expect(first).toContainText("УК 12.8");
  await expect(first.getByRole("button", { expanded: true })).toBeVisible();
});

test("правила: поиск по своду и раскрытие пункта", async ({ page }) => {
  await openApp(page);
  await page.getByRole("button", { name: "Правила", exact: true }).click();
  await page.getByPlaceholder(/Найти в правилах/).fill("выкуп");
  await expect(page.getByText("Лимит выкупа")).toBeVisible();

  await page.getByPlaceholder(/Найти в правилах/).fill("");
  await page.getByRole("button", { name: "Ограбления", exact: true }).click();
  const text = page.getByText(/^Минимальное количество грабителей при ограблении/);
  await expect(text).toBeHidden();
  await page.getByRole("button", { name: /Минимум 2 грабителя/ }).click();
  await expect(text).toBeVisible();
});

test("черновая база сервера помечена предупреждением", async ({ page }) => {
  await openApp(page, "newyork");
  await expect(page.locator("header").getByTitle(/База собрана с форума автоматически/)).toBeVisible();
  await page.getByRole("button", { name: "Настройки" }).click();
  await expect(page.getByText(/База собрана с форума автоматически/)).toBeVisible();
});

test("настройки открываются шестерёнкой и возвращают на прежнюю вкладку", async ({ page }) => {
  await openApp(page);
  await page.getByRole("button", { name: "Правила", exact: true }).click();
  const gear = page.getByRole("button", { name: "Настройки" });
  await gear.click();
  await expect(page.getByText("Горячая клавиша показа/скрытия")).toBeVisible();

  await gear.click();
  await expect(page.getByRole("button", { name: "Ограбления", exact: true })).toBeVisible();
});

test("калькулятор свёрнут в строку, список статей — по клику", async ({ page }) => {
  await openApp(page);
  await searchInput(page).fill("12.8");
  await articleRow(page, "УК 12.8").getByRole("button", { name: /калькулятор/ }).click();

  const remove = page.getByRole("button", { name: "УК 12.8 ✕" });
  await expect(remove).toBeHidden();
  await page.getByRole("button", { name: /Калькулятор · 1 ст\./ }).click();
  await remove.click();
  await expect(page.getByText(/Калькулятор · /)).toBeHidden();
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
    await searchInput(page).fill("задержание");
    await expect(page.getByText(/^(УК|ПК|КоАП|ДК|Закон) /).first()).toBeVisible();
  });
}
