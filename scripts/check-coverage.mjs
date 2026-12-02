// Полнота разбора: каждая содержательная строка выкачанной темы должна найтись
// в разобранной базе. Валидатор считает статьи, но не видит, что статья потеряла
// половину текста или что поздний пост затёр раздел с той же нумерацией, — а эта
// проверка видит. Разбор делается в памяти тем же кодом, что и конвейер, поэтому
// она проверяет парсер, а не слой поправок поверх него.
//
// Использование:
//   node scripts/check-coverage.mjs [serverId|--all] [--lines]
//   --lines — показать сами потерянные строки
// Темы выше порога -> exit 1. Также используется convert-all.mjs.

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { parseLawTopic } from "./build-laws.mjs";
import { classifyDir } from "./lib/classify.mjs";
import { CHAPTER_RE, TAIL_RE, parseCodex } from "./majestic2json.mjs";

const RAW_ROOT = "data/raw";
const POST_SEPARATOR = "===== СЛЕДУЮЩИЙ ПОСТ =====";
// Строки короче — заголовки и оформление; их пропуск не меняет смысла
const MIN_LINE = 15;
// Порог на тему: доля и абсолютный объём потерянного текста (в символах после нормализации)
const LOST_SHARE = 0.05;
const LOST_CHARS = 300;
// Прежние редакции, заменённые поправками из поздних постов, — не потеря. Но если «поправки»
// заменили большую часть темы, это скорее разные законы или разделы с одинаковой нумерацией,
// которые парсер принял за поправки (свод законов Майами, разделы закона Чикаго)
const REPLACED_SHARE = 0.25;
const REPLACED_CHARS = 2000;

const norm = (s) => s.toLowerCase().replace(/ё/g, "е").replace(/[^a-zа-я0-9]+/g, " ").trim();
// номер статьи, флаги и метки санкции парсер раскладывает по отдельным полям,
// поэтому строку «6.1 (F/R) Название» ищем без них
const LEAD_RE =
  /^(?:(?:[СC]татья|Section|Глава|Раздел)\.?\s+)?(?:[\dIVXLC]+\.?)*\s*(?:[-—–]\s*)?(?:\([^)]*\)\s*)*(?:(?:Наказание|Приоритет розыска)\s*[:—-]?\s*)?/i;

const corpusOf = (parts) => ` | ${parts.map(norm).join(" | ")} | `;

function topicCoverage(text, chapters, replacedTexts) {
  const corpus = corpusOf(
    chapters.flatMap((ch) => [
      ch.title,
      ...ch.articles.flatMap((a) => [a.title, a.text, a.punishment ?? "", a.priority ?? "", a.flags ?? ""]),
    ]),
  );
  const replacedCorpus = corpusOf(replacedTexts);
  let total = 0;
  let missing = 0;
  let replaced = 0;
  let post = 0;
  const lost = [];
  text.split("\n").forEach((raw, i) => {
    const line = raw.replace(/[​﻿]/g, "").trim();
    if (line === POST_SEPARATOR) {
      post++;
      return;
    }
    // первая строка — заголовок темы; подпись и журнал редакций парсер выбрасывает намеренно;
    // главы закона в laws.json не хранятся (закон — одна глава), их заголовки — не нормы
    if (i === 0 || /^https?:\/\//.test(line) || TAIL_RE.test(line) || CHAPTER_RE.test(line)) return;
    const n = norm(line.replace(LEAD_RE, ""));
    if (n.length < MIN_LINE) return;
    total += n.length;
    if (corpus.includes(n)) return;
    if (replacedCorpus.includes(n)) replaced += n.length;
    else {
      missing += n.length;
      lost.push({ post, line });
    }
  });
  return { total, missing, replaced, lost };
}

export function coverageReport(serverId) {
  const dir = join(RAW_ROOT, serverId);
  const { codexFiles, lawFiles } = classifyDir(dir);
  const topics = [
    ...Object.entries(codexFiles).map(([codex, f]) => ({ codex, file: f.file })),
    ...lawFiles.map((f) => ({ codex: "laws", file: f.file })),
  ];
  return topics.map(({ codex, file }) => {
    const text = readFileSync(join(dir, file), "utf-8");
    const parsed = codex === "laws" ? parseLawTopic(text, file) : [parseCodex(text, codex)];
    const chapters = codex === "laws" ? parsed : parsed[0].chapters;
    const res = topicCoverage(text, chapters, parsed.flatMap((p) => p.replaced));
    const flagged =
      (res.missing >= LOST_CHARS && res.missing >= res.total * LOST_SHARE) ||
      (res.replaced >= REPLACED_CHARS && res.replaced >= res.total * REPLACED_SHARE);
    return { codex, file, ...res, flagged };
  });
}

const pct = (part, total) => `${((100 * part) / (total || 1)).toFixed(1)}%`;
export const formatTopic = (t) =>
  `${t.codex} ${t.file}: потеряно ${pct(t.missing, t.total)} текста (${t.lost.length} строк)` +
  (t.replaced ? `, заменено поправками ${pct(t.replaced, t.total)}` : "");

// ---- CLI ----
if (process.argv[1]?.endsWith("check-coverage.mjs")) {
  const arg = process.argv[2] ?? "atlanta";
  const showLines = process.argv.includes("--lines");
  const targets =
    arg === "--all"
      ? readdirSync(RAW_ROOT, { withFileTypes: true })
          .filter((d) => d.isDirectory() && !d.name.startsWith("_"))
          .map((d) => d.name)
      : [arg];

  let flaggedCount = 0;
  const sum = { total: 0, missing: 0, replaced: 0 };
  for (const serverId of targets) {
    const topics = coverageReport(serverId);
    const flagged = topics.filter((t) => t.flagged);
    flaggedCount += flagged.length;
    for (const t of topics) for (const k of Object.keys(sum)) sum[k] += t[k];
    console.log(`\n=== ${serverId}: тем ${topics.length}, выше порога ${flagged.length}`);
    for (const t of showLines ? topics.filter((t) => t.lost.length || t.replaced) : flagged) {
      console.log(`  ${t.flagged ? "✗" : "·"} ${formatTopic(t)}`);
      if (showLines) for (const l of t.lost.slice(0, 40)) console.log(`      пост ${l.post}: ${l.line.slice(0, 120)}`);
    }
  }
  console.log(
    `\nНе найдено в базе ${pct(sum.missing, sum.total)} текста, заменено поправками ${pct(sum.replaced, sum.total)}; ` +
      `тем выше порога: ${flaggedCount}`,
  );
  process.exit(flaggedCount ? 1 : 0);
}
