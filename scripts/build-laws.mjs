// Собирает все законы штата (кроме 4 кодексов) из data/raw/<server>/*.txt
// в один data/servers/<server>/laws.json: каждый закон = глава, статьи «Статья N.»
//
// Использование: node scripts/build-laws.mjs [server=atlanta]

import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { classifyDir } from "./lib/classify.mjs";
import { chapterNumber, parseCodex } from "./majestic2json.mjs";

// Закон разбирается тем же парсером, что и кодексы (голые номера «1.1 …», подпункты,
// поправки в поздних постах). Закон в laws.json — одна глава, поэтому при нумерации
// «Статья 1» заново в каждой главе номер статьи становится «глава.статья» (гл. X ст. 2 → 10.2);
// повтор номера главы («Глава III» дважды) сдвигает нумерацию дальше.
// Название главы закона («Глава VI. Ордера») сохраняется у статьи в поле part.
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
      const article = chapterNo ? { ...a, number: `${chapterNo}.${a.number}` } : { ...a };
      if (ch.label) article.part = ch.title;
      articles.push(article);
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

// Тема судебных прецедентов и толкований — сборник решений, а не закон: пост — решение (NY),
// и строки «Статья 16.14 …» внутри — цитаты, а не статьи. Бывает, что тема — перечень ссылок на
// посты в других темах (толкования Верховного суда, Сиэтл): тогда решения берутся из постов,
// выкачанных fetch-linked-posts.mjs
const RULINGS_TITLE_RE = /прецедент|толковани/i;
const normLine = (s) => s.toLowerCase().replace(/ё/g, "е").replace(/[^a-zа-я0-9]+/g, " ").trim();

// Шапка решения — несколько коротких строк заглавными («ПОСТАНОВЛЕНИЕ / ВЕРХОВНОГО СУДА /
// от 22 января 2026 года / ПО ДЕЛУ О ТОЛКОВАНИИ …»): из неё и название
const isHeaderLine = (l) => {
  const letters = l.replace(/[^A-Za-zА-Яа-яЁё]/g, "");
  return l.length <= 120 && (/^от\s+\d/i.test(l) || (letters.length > 0 && letters.replace(/[^A-ZА-ЯЁ]/g, "").length / letters.length > 0.6));
};

function ruling(number, lines) {
  // длинная первая строка — уже текст решения, а не его название
  if (lines[0].length > 160) return { number: String(number), title: `${lines[0].slice(0, 150).trim()}…`, text: lines.join("\n"), tags: [] };
  let n = 1;
  while (n < lines.length && n < 6 && isHeaderLine(lines[n])) n++;
  const header = lines.slice(0, n);
  if (header.length > 1 && /^верховный суд штата/i.test(header[0])) header.shift();
  return { number: String(number), title: header.join(" ").replace(/\.$/, ""), text: lines.slice(n).join("\n"), tags: [] };
}

function parseRulings(text, title, linked) {
  const posts = text.split(POST_SEPARATOR).map((post) =>
    post
      .replace(/[​﻿]/g, "")
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && !/^https?:\/\/\S+$/.test(l)),
  );
  const byLabel = new Map(linked.map((l) => [normLine(l.label), l]));
  const articles = [];
  // первая строка темы — её заголовок; до текста бывают повторы названия без точки
  const intro = posts[0].slice(1);
  while (intro.length && intro[0].length < 70 && !/[.;:!?»"”]$/.test(intro[0])) intro.shift();
  if (intro.join("\n").length > 80) articles.push({ number: "0", title: "Общие положения", text: intro.join("\n"), tags: [] });

  let number = 0;
  for (const lines of posts.slice(1)) {
    const own = lines.filter((l) => !byLabel.has(normLine(l)));
    // от поста-перечня остаются только его заголовки («СУДЕБНЫЕ ТОЛКОВАНИЯ:») — короткие строки
    const listPost = own.length < lines.length;
    if (own.length && (!listPost || own.some((l) => l.length >= 70))) articles.push(ruling(++number, own));
    const done = new Set();
    for (const l of lines) {
      const link = byLabel.get(normLine(l));
      if (!link || done.has(link)) continue;
      done.add(link);
      const body = link.text.split("\n").map((t) => t.trim()).filter(Boolean);
      // часть решений Верховного суда выложена картинкой — текста нет, остаётся ссылка
      const text = body.join("").length >= 20 ? body.join("\n") : `Текст решения опубликован на форуме картинкой: ${link.url}`;
      articles.push({ number: String(++number), title: link.label.replace(/\.$/, ""), text, tags: [] });
    }
  }
  return { title, articles, replaced: [] };
}

// Выкачанные посты, на которые ссылаются темы сервера: { "<тема>.txt": [{ label, url, text }] }
export function loadLinked(rawDir) {
  const indexPath = join(rawDir, "linked", "_index.json");
  if (!existsSync(indexPath)) return {};
  const index = JSON.parse(readFileSync(indexPath, "utf-8"));
  return Object.fromEntries(
    Object.entries(index).map(([topic, links]) => [
      topic,
      links
        .filter((l) => l.file)
        .map((l) => ({ label: l.label, url: l.url, text: readFileSync(join(rawDir, "linked", l.file), "utf-8") })),
    ]),
  );
}

// Тема форума -> законы (обычно один, у сборника — несколько);
// replaced — прежние редакции статей, заменённые поправками
export function parseLawTopic(text, fallbackTitle, linked = []) {
  const title = text.split("\n", 1)[0].trim() || fallbackTitle;
  if (RULINGS_TITLE_RE.test(title)) return [parseRulings(text, title, linked)];
  return splitCompilation(text).map((part) => parseLaw(part.text, part.title || fallbackTitle));
}

// Все законы сервера -> содержимое data/servers/<id>/laws.json.
// Кодексы (УК/ПК/КоАП/ДК) определяются по заголовку темы и конвертируются
// отдельно (majestic2json.mjs); сюда идёт всё остальное.
export function buildLaws(rawDir, log = () => {}) {
  const { lawFiles, problems } = classifyDir(rawDir);
  for (const p of problems) log(`  ⚠ ${p}`);

  const linked = loadLinked(rawDir);
  const chapters = [];
  for (const { file } of lawFiles.sort((a, b) => a.file.localeCompare(b.file))) {
    for (const law of parseLawTopic(readFileSync(join(rawDir, file), "utf-8"), file, linked[file])) {
      if (law.articles.length > 0) chapters.push({ title: law.title, articles: law.articles });
      log(`  ${law.title.slice(0, 70)} — статей: ${law.articles.length}`);
    }
  }
  return {
    codex: "laws",
    name: "Законы и Конституция штата",
    updated: new Date().toISOString().slice(0, 10),
    chapters,
  };
}

if (process.argv[1]?.endsWith("build-laws.mjs")) {
  const server = process.argv[2] ?? "atlanta";
  const OUT = `data/servers/${server}/laws.json`;
  const result = buildLaws(`data/raw/${server}`, console.log);
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(result, null, 2) + "\n", "utf-8");
  const total = result.chapters.reduce((n, c) => n + c.articles.length, 0);
  console.log(`\nИтого: законов ${result.chapters.length}, статей ${total} -> ${OUT}`);
}
