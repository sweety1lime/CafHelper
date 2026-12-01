// Выкачивает темы раздела «Общие правила серверов» (правила проекта, общие для
// всех серверов) — по ним сверяется data/common/rules.json.
//
// Сохраняет каждую тему целиком: основной пост и посты «Изменено: …», в которых
// администрация перечисляет правки (они бывают свежее основного поста),
// плюс даты создания и последнего редактирования каждого поста.
//
// Использование:
//   node scripts/scrape-rules.mjs
//
// Результат: data/raw/_rules/<slug>.txt и data/raw/_rules/_index.json
// (подчёркивание — чтобы convert-all не принял каталог за сервер)

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { launchForumContext, waitForContentOrLogin } from "./lib/browser.mjs";
import { canonicalThreadUrl, politePause, slugify, THREAD_LIST_SEL } from "./lib/scrape.mjs";

const SECTION_URL = "https://forum.majestic-rp.ru/forums/general-server-rules/";
const OUT_DIR = "data/raw/_rules";
mkdirSync(OUT_DIR, { recursive: true });

const { ctx, page } = await launchForumContext();

await page.goto(SECTION_URL, { waitUntil: "domcontentloaded", timeout: 60_000 });
if ((await waitForContentOrLogin(page, THREAD_LIST_SEL)) === "timeout") {
  console.error("Не дождался списка тем раздела правил (3 мин)");
  await ctx.close();
  process.exit(1);
}
const listed = await page.$$eval(".structItem--thread", (items) =>
  items.map((it) => {
    const a = it.querySelector(".structItem-title a[href*='/threads/']");
    return {
      title: a?.textContent.trim() ?? "",
      href: a?.href ?? "",
      latest: it.querySelector(".structItem-latestDate")?.getAttribute("datetime") ?? null,
    };
  }),
);

const index = { scrapedAt: new Date().toISOString(), section: SECTION_URL, threads: [] };
for (const item of listed) {
  const url = canonicalThreadUrl(item.href);
  if (!url) continue;
  console.log(`[rules] ${item.title}`);
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await page.waitForSelector("article.message-body .bbWrapper", { timeout: 30_000 });
  await page.$$eval(".bbCodeSpoiler-button", (bs) => bs.forEach((b) => b.click())).catch(() => {});
  await page.waitForTimeout(300);
  const posts = await page.$$eval("article.message", (messages) =>
    messages.map((m) => ({
      author: m.getAttribute("data-author"),
      created: m.querySelector(".message-attribution time")?.getAttribute("datetime") ?? null,
      edited: m.querySelector(".message-lastEdit time")?.getAttribute("datetime") ?? null,
      text: m.querySelector(".bbWrapper")?.innerText ?? "",
    })),
  );
  const slug = slugify(item.title);
  writeFileSync(
    join(OUT_DIR, `${slug}.txt`),
    `${item.title}\n${url}\n\n` +
      posts
        .map((p) => `### ${p.author} | создан ${p.created} | правка ${p.edited}\n${p.text}`)
        .join("\n\n===== СЛЕДУЮЩИЙ ПОСТ =====\n\n"),
    "utf-8",
  );
  index.threads.push({
    title: item.title,
    url,
    file: `${slug}.txt`,
    latestPost: item.latest,
    posts: posts.map(({ text, ...meta }) => meta),
  });
  await politePause(page);
}

writeFileSync(join(OUT_DIR, "_index.json"), JSON.stringify(index, null, 2), "utf-8");
await ctx.close();
console.log(`\nГотово: ${index.threads.length} тем в ${OUT_DIR}`);
