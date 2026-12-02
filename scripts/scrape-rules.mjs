// Выкачивает правила проекта (общие для всех серверов) — по ним сверяется
// data/common/rules.json. Разделы форума:
//   general  — «Общие правила проекта» (основные правила, ограбления, зоны…)
//   state    — «Правила государственных организаций»
//   criminal — «Правила криминальных организаций»
//
// Сохраняет каждую тему целиком: основной пост и посты «Изменено: …», в которых
// администрация перечисляет правки (они бывают свежее основного поста),
// плюс даты создания и последнего редактирования каждого поста.
//
// Использование:
//   node scripts/scrape-rules.mjs [--only=state,criminal] [--pause=8-15]
//   --pause  пауза между загрузками страниц, секунды «мин-макс» (по умолчанию 3-6)
//
// Результат: data/raw/_rules/<раздел>/<slug>.txt и data/raw/_rules/<раздел>/_index.json
// (подчёркивание — чтобы convert-all не принял каталог за сервер)

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { launchForumContext, waitForContentOrLogin } from "./lib/browser.mjs";
import { canonicalThreadUrl, parsePause, politePause, slugify, THREAD_LIST_SEL } from "./lib/scrape.mjs";

const SECTIONS = {
  general: "https://forum.majestic-rp.ru/forums/general-server-rules/",
  state: "https://forum.majestic-rp.ru/forums/rules-of-state-organizations/",
  criminal: "https://forum.majestic-rp.ru/forums/rules-of-criminal-organizations/",
};
const OUT_ROOT = "data/raw/_rules";
const pause = parsePause(process.argv.find((a) => a.startsWith("--pause="))?.slice(8));
const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7).split(",");
const targets = Object.keys(SECTIONS).filter((k) => !only || only.includes(k));

const { ctx, page } = await launchForumContext();

async function listThreads(sectionUrl) {
  const listed = [];
  for (let pageNum = 1; pageNum <= 5; pageNum++) {
    await page.goto(pageNum === 1 ? sectionUrl : `${sectionUrl}page-${pageNum}`, {
      waitUntil: "domcontentloaded",
      timeout: 60_000,
    });
    if (pageNum === 1 && (await waitForContentOrLogin(page, THREAD_LIST_SEL)) === "timeout") {
      throw new Error(`не дождался списка тем (3 мин): ${sectionUrl}`);
    }
    const items = await page.$$eval(".structItem--thread", (els) =>
      els.map((it) => {
        const a = it.querySelector(".structItem-title a[href*='/threads/']");
        return {
          title: a?.textContent.trim() ?? "",
          href: a?.href ?? "",
          latest: it.querySelector(".structItem-latestDate")?.getAttribute("datetime") ?? null,
        };
      }),
    );
    const fresh = items.filter((it) => !listed.some((l) => l.href === it.href));
    if (!fresh.length) break;
    listed.push(...fresh);
    if ((await page.locator(".pageNav-jump--next").count()) === 0) break;
    await politePause(page, pause);
  }
  return listed;
}

for (const key of targets) {
  const sectionUrl = SECTIONS[key];
  const outDir = join(OUT_ROOT, key);
  mkdirSync(outDir, { recursive: true });
  console.log(`\n== ${key}: ${sectionUrl}`);
  const listed = await listThreads(sectionUrl);
  await politePause(page, pause);

  const index = { scrapedAt: new Date().toISOString(), section: sectionUrl, threads: [] };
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
    // читается только первая страница темы: у правил это основной пост и немного правок,
    // но если постов больше страницы, журнал «Изменено: …» может быть неполным
    if ((await page.locator(".pageNav-page").count()) > 0) console.warn(`  ⚠ в теме несколько страниц, выкачана первая: ${url}`);
    const slug = slugify(item.title);
    writeFileSync(
      join(outDir, `${slug}.txt`),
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
    await politePause(page, pause);
  }
  writeFileSync(join(outDir, "_index.json"), JSON.stringify(index, null, 2), "utf-8");
  console.log(`Готово: ${index.threads.length} тем в ${outDir}`);
}

await ctx.close();
