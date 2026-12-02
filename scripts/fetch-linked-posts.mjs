// Темы «Судебные прецеденты и толкования» бывают не текстом, а перечнем ссылок на посты
// в других темах форума (толкования и постановления Верховного суда, Сиэтл). Скрипт
// выкачивает эти посты, а build-laws делает из каждого отдельную статью темы.
//
// Использование:
//   node scripts/fetch-linked-posts.mjs [--only=seattle] [--pause=8-15]
//
// Результат: data/raw/<server>/linked/<postId>.txt и data/raw/<server>/linked/_index.json
// ({ "<файл темы>.txt": [{ label, url, postId, file }] })

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { launchForumContext, waitForContentOrLogin } from "./lib/browser.mjs";
import { parsePause, politePause } from "./lib/scrape.mjs";

const RULINGS_TITLE_RE = /прецедент|толковани/i;
const POST_LINK_RE = /<a\b[^>]*href="(https:\/\/forum\.majestic-rp\.ru\/threads\/[^"]+?\/post-(\d+))"[^>]*>([\s\S]*?)<\/a>/g;
const MAX_FAILURES_IN_ROW = 3;

const RAW_ROOT = "data/raw";
const pause = parsePause(process.argv.find((a) => a.startsWith("--pause="))?.slice(8));
const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7).split(",");

const decode = (html) =>
  html
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/[​﻿]/g, "")
    .replace(/\s+/g, " ")
    .trim();

// ссылки на посты из тем-перечней сервера: { "<тема>.txt": [{ label, url, postId }] }
function collectLinks(rawDir) {
  const result = {};
  for (const html of readdirSync(rawDir).filter((f) => f.endsWith(".html"))) {
    const txt = html.replace(/\.html$/, ".txt");
    if (!existsSync(join(rawDir, txt))) continue;
    const title = readFileSync(join(rawDir, txt), "utf-8").split("\n", 1)[0];
    if (!RULINGS_TITLE_RE.test(title)) continue;
    const links = [];
    for (const [, url, postId, inner] of readFileSync(join(rawDir, html), "utf-8").matchAll(POST_LINK_RE)) {
      const label = decode(inner);
      if (label && !links.some((l) => l.postId === postId)) links.push({ label, url, postId });
    }
    if (links.length) result[txt] = links;
  }
  return result;
}

const servers = readdirSync(RAW_ROOT, { withFileTypes: true })
  .filter((d) => d.isDirectory() && !d.name.startsWith("_") && (!only || only.includes(d.name)))
  .map((d) => d.name);
const plan = servers.map((s) => [s, collectLinks(join(RAW_ROOT, s))]).filter(([, l]) => Object.keys(l).length);
for (const [s, links] of plan)
  for (const [topic, list] of Object.entries(links)) console.log(`${s}: ${topic} — ссылок на посты: ${list.length}`);
if (!plan.length) process.exit(0);

const { ctx, page } = await launchForumContext();
let failures = 0;
outer: for (const [server, links] of plan) {
  const outDir = join(RAW_ROOT, server, "linked");
  mkdirSync(outDir, { recursive: true });
  for (const list of Object.values(links)) {
    for (const link of list) {
      try {
        await page.goto(link.url, { waitUntil: "domcontentloaded", timeout: 60_000 });
        const sel = `#js-post-${link.postId} .bbWrapper`;
        if ((await waitForContentOrLogin(page, sel, 60_000)) === "timeout") throw new Error("пост не найден на странице");
        await page.$$eval(`#js-post-${link.postId} .bbCodeSpoiler-button`, (bs) => bs.forEach((b) => b.click()));
        await page.waitForTimeout(300);
        const text = await page.locator(sel).first().innerText();
        link.file = `${link.postId}.txt`;
        writeFileSync(join(outDir, link.file), text, "utf-8");
        console.log(`  ✓ ${link.label.slice(0, 80)} (${text.length})`);
        failures = 0;
      } catch (e) {
        console.log(`  ✗ ${link.label.slice(0, 80)}: ${e.message.split("\n")[0]}`);
        if (++failures >= MAX_FAILURES_IN_ROW) {
          console.log("Три отказа подряд — похоже на блокировку, останавливаюсь.");
          break outer;
        }
      }
      await politePause(page, pause);
    }
  }
  writeFileSync(join(outDir, "_index.json"), JSON.stringify(links, null, 2), "utf-8");
}
await ctx.close();
