// Собирает все законы штата (кроме 4 кодексов) из data/raw/<server>/*.txt
// в один data/servers/<server>/laws.json: каждый закон = глава, статьи «Статья N.»
//
// Использование: node scripts/build-laws.mjs [server=atlanta]

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { classifyDir } from "./lib/classify.mjs";
import { chapterNumber, parseCodex } from "./majestic2json.mjs";

// Закон разбирается тем же парсером, что и кодексы (голые номера «1.1 …», подпункты,
// поправки в поздних постах). Закон в laws.json — одна глава, поэтому при нумерации
// «Статья 1» заново в каждой главе номер статьи становится «глава.статья» (гл. X ст. 2 → 10.2);
// повтор номера главы («Глава III» дважды) сдвигает нумерацию дальше.
function parseLaw(text, lawTitle) {
  const { chapters, perChapterNumbering, replaced } = parseCodex(text, "laws", { perChapterThreshold: 2 });

  const articles = [];
  let lastChapterNo = 0;
  for (const ch of chapters) {
    let chapterNo = null;
    if (perChapterNumbering && !ch.preamble) {
      chapterNo = ch.label ? chapterNumber(ch.label) : lastChapterNo + 1;
      if (chapterNo <= lastChapterNo) chapterNo = lastChapterNo + 1;
      lastChapterNo = chapterNo;
    }
    for (const a of ch.articles) {
      articles.push(chapterNo ? { ...a, number: `${chapterNo}.${a.number}` } : a);
    }
  }
  return { title: lawTitle, articles, replaced };
}

const POST_SEPARATOR = "===== СЛЕДУЮЩИЙ ПОСТ =====";
const LAW_TITLE_RE = /^(?:Конституционный\s+)?(?:Закон|Кодекс)\s.*[«"“]/i;
const FIRST_ARTICLE_RE = /^[СC]татья\s+1(?!\d|\.\d)/m;

// Сборник («Свод законов о государственных службах», Майами): каждый следующий пост —
// отдельный закон со своим названием и своей «Статьёй 1». Одной темой парсер принял бы
// одинаковые номера разных законов за поправки и затёр бы ими друг друга
function splitCompilation(text) {
  const parts = [];
  for (const post of text.split(POST_SEPARATOR)) {
    const clean = post.replace(/[​﻿]/g, "");
    const first = clean.split("\n").map((l) => l.trim()).find(Boolean) ?? "";
    if (parts.length && LAW_TITLE_RE.test(first) && FIRST_ARTICLE_RE.test(clean.replace(/^[ \t]+/gm, "")))
      parts.push({ title: first, posts: [post] });
    else if (parts.length) parts.at(-1).posts.push(post);
    else parts.push({ title: post.split("\n")[0].trim(), posts: [post] });
  }
  return parts.map((p) => ({ title: p.title, text: p.posts.join(POST_SEPARATOR) }));
}

// Тема форума -> законы (обычно один, у сборника — несколько);
// replaced — прежние редакции статей, заменённые поправками
export function parseLawTopic(text, fallbackTitle) {
  return splitCompilation(text).map((part) => parseLaw(part.text, part.title || fallbackTitle));
}

if (process.argv[1]?.endsWith("build-laws.mjs")) {
  const server = process.argv[2] ?? "atlanta";
  const RAW_DIR = `data/raw/${server}`;
  const OUT = `data/servers/${server}/laws.json`;

  // Кодексы (УК/ПК/КоАП/ДК) определяются по заголовку темы и конвертируются
  // отдельно (majestic2json.mjs); сюда идёт всё остальное.
  const { lawFiles, problems } = classifyDir(RAW_DIR);
  for (const p of problems) console.warn(`  ⚠ ${p}`);

  const chapters = [];
  for (const { file } of lawFiles.sort((a, b) => a.file.localeCompare(b.file))) {
    for (const law of parseLawTopic(readFileSync(join(RAW_DIR, file), "utf-8"), file)) {
      if (law.articles.length > 0) chapters.push({ title: law.title, articles: law.articles });
      console.log(`  ${law.title.slice(0, 70)} — статей: ${law.articles.length}`);
    }
  }

  const result = {
    codex: "laws",
    name: "Законы и Конституция штата",
    updated: new Date().toISOString().slice(0, 10),
    chapters,
  };
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(result, null, 2) + "\n", "utf-8");
  const total = chapters.reduce((n, c) => n + c.articles.length, 0);
  console.log(`\nИтого: законов ${chapters.length}, статей ${total} -> ${OUT}`);
}
