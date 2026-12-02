// Накладывает поправки из data/amendments/<server>/*.json на кодексы сервера,
// сгенерированные convert-all.mjs из постов форума.
//
// Зачем отдельный слой: на многих серверах поправку публикуют не правкой
// основного поста, а ссылкой на Google Doc («Было / Стало», законопроект), и
// основной текст кодекса остаётся старым. Слой переживает перекачку форума,
// а у каждой операции есть ссылка на документ-источник.
//
// Формат файла слоя:
// {
//   "server": "lasvegas",
//   "patches": [                      // по порядку публикации, позже — сильнее
//     {
//       "source": "https://docs.google.com/document/d/…",
//       "thread": "Процессуальный Кодекс…", "post": 6,
//       "summary": "ст. 1.1: новые основания досмотра",
//       "ops": [
//         { "codex": "procedural", "op": "set", "number": "1.1",
//           "title": "…", "text": "…", "punishment": "…" },
//         { "codex": "laws", "op": "remove", "chapter": "Закон \"О…\"", "number": "5" },
//         { "codex": "laws", "op": "replaceChapter", "chapter": "Закон \"О…\"", "articles": [ … ] },
//         { "codex": "criminal", "op": "replaceCodex", "chapters": [ { "title": "…", "articles": [ … ] } ] }
//       ]
//     },
//     { "source": "…", "post": 7, "skipped": "почему не применено",
//       "open": [                     // поправка опубликована, но принята ли — неизвестно
//         { "codex": "criminal", "number": "16.10.1", "note": "в тексте ★★★★, в поправке ★★★★★" }
//       ] }
//   ]
// }
// open есть и у применённых, и у пропущенных записей: статья получает openAmendments
// ({ note, source }), и приложение показывает у неё пометку со ссылкой на документ.
// set: статья ищется по номеру (в законах — внутри chapter, chapter обязателен);
// найдена — заменяются переданные поля; нет — добавляется в chapter (или в конец),
// и тогда title обязателен.
//
// Использование:
//   node scripts/apply-amendments.mjs <serverId>
// Проверяет слой на свежем разборе выкачки (data/raw/<server>) в памяти и печатает
// отчёт, ничего не записывая. В базу слой пишет convert-all.mjs — сразу после разбора:
// на уже собранную базу remove и добавление статей второй раз не наложить.

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildLaws } from "./build-laws.mjs";
import { classifyDir } from "./lib/classify.mjs";
import { buildCodex } from "./majestic2json.mjs";

const CODEXES = ["criminal", "procedural", "administrative", "traffic", "laws"];
const FIELDS = ["title", "text", "punishment", "priority", "flags"];

const normTitle = (s) => s.toLowerCase().replace(/[«»"“”„'`]/g, "").replace(/\s+/g, " ").trim();

function findChapter(codexJson, title) {
  return (
    codexJson.chapters.find((c) => c.title === title) ??
    codexJson.chapters.find((c) => normTitle(c.title) === normTitle(title))
  );
}

function findArticle(codexJson, number, chapterTitle) {
  const chapters = chapterTitle ? [findChapter(codexJson, chapterTitle)].filter(Boolean) : codexJson.chapters;
  for (const ch of chapters) {
    const i = ch.articles.findIndex((a) => a.number === number);
    if (i !== -1) return { ch, i };
  }
  return null;
}

function toArticle(src) {
  const a = { number: String(src.number), title: src.title ?? "", text: src.text ?? "", tags: src.tags ?? [] };
  for (const f of ["punishment", "priority", "flags"]) if (src[f]) a[f] = src[f];
  return a;
}

function applyOp(codexes, op) {
  const codex = codexes[op.codex];
  if (!codex) return `нет кодекса «${op.codex}»`;
  const isLaws = op.codex === "laws";

  if (op.op === "replaceCodex") {
    if (!Array.isArray(op.chapters) || !op.chapters.length) return "replaceCodex без chapters";
    codex.chapters = op.chapters.map((c) => ({ title: c.title, articles: c.articles.map(toArticle) }));
    return null;
  }
  if (op.op === "replaceChapter") {
    if (!op.chapter || !Array.isArray(op.articles)) return "replaceChapter без chapter/articles";
    const articles = op.articles.map(toArticle);
    const ch = findChapter(codex, op.chapter);
    if (ch) ch.articles = articles;
    else codex.chapters.push({ title: op.chapter, articles });
    return null;
  }
  if (!op.number) return `${op.op} без number`;
  if (isLaws && !op.chapter) return `${op.op} в законах без chapter`;

  if (op.op === "remove") {
    const hit = findArticle(codex, String(op.number), op.chapter);
    if (!hit) return `remove: статьи ${op.number} нет`;
    hit.ch.articles.splice(hit.i, 1);
    return null;
  }
  if (op.op === "set") {
    const hit = findArticle(codex, String(op.number), op.chapter);
    if (hit) {
      const a = hit.ch.articles[hit.i];
      for (const f of FIELDS) if (op[f] !== undefined) a[f] = op[f];
      return null;
    }
    // без title это почти всегда правка существующей статьи, чей номер сдвинулся после
    // изменения разбора форума, — молча добавленная безымянная статья скрыла бы это
    if (!op.title) return `set: статьи ${op.number} нет, а для новой нужен title`;
    let ch = op.chapter ? findChapter(codex, op.chapter) : null;
    if (!ch && op.chapter) {
      ch = { title: op.chapter, articles: [] };
      codex.chapters.push(ch);
    }
    ch ??= codex.chapters.at(-1);
    ch.articles.push(toArticle(op));
    return null;
  }
  return `неизвестная операция «${op.op}»`;
}

function markOpen(codexes, item, source) {
  const codex = codexes[item.codex];
  if (!codex) return `open: нет кодекса «${item.codex}»`;
  if (item.codex === "laws" && !item.chapter) return `open ${item.number} в законах без chapter`;
  if (!item.note) return `open ${item.number} без note`;
  const hit = findArticle(codex, String(item.number), item.chapter);
  if (!hit) return `open: статьи ${item.number} нет`;
  const a = hit.ch.articles[hit.i];
  // слой может накладываться повторно (apply-amendments.mjs после convert-all) — без дублей
  a.openAmendments = [
    ...(a.openAmendments ?? []).filter((o) => o.source !== source || o.note !== item.note),
    { note: item.note, source },
  ];
  return null;
}

// codexes — кодексы сервера в памяти; без них читаются data/servers/<server>/*.json,
// только что собранные convert-all
export function applyAmendments(serverId, { write = true, log = console.log, codexes } = {}) {
  const dir = join("data/amendments", serverId);
  if (!existsSync(dir)) return { patches: 0, ops: 0, problems: [] };
  if (!codexes) {
    codexes = {};
    for (const c of CODEXES) {
      const path = join("data/servers", serverId, `${c}.json`);
      if (existsSync(path)) codexes[c] = JSON.parse(readFileSync(path, "utf-8"));
    }
  }

  const problems = [];
  let patches = 0;
  let ops = 0;
  let skipped = 0;
  let open = 0;
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
    const layer = JSON.parse(readFileSync(join(dir, file), "utf-8"));
    for (const p of layer.patches ?? []) {
      for (const item of p.open ?? []) {
        open++;
        const err = markOpen(codexes, item, p.source);
        if (err) problems.push(`${file} · пост ${p.post ?? "?"} · ${err} (${p.source ?? "без источника"})`);
      }
      if (p.skipped) {
        skipped++;
        continue;
      }
      patches++;
      for (const op of p.ops ?? []) {
        ops++;
        const err = applyOp(codexes, op);
        if (err) problems.push(`${file} · пост ${p.post ?? "?"} · ${err} (${p.source ?? "без источника"})`);
      }
    }
  }

  if (write) {
    for (const [c, json] of Object.entries(codexes)) {
      json.chapters = json.chapters.filter((ch) => ch.articles.length > 0);
      writeFileSync(join("data/servers", serverId, `${c}.json`), JSON.stringify(json, null, 2) + "\n", "utf-8");
    }
  }
  log(
    `  поправки ${serverId}: документов применено ${patches}, операций ${ops}, пропущено ${skipped}, ` +
      `с неясным статусом ${open}, проблем ${problems.length}`,
  );
  for (const pr of problems) log(`    ✗ ${pr}`);
  return { patches, ops, skipped, problems };
}

if (process.argv[1]?.endsWith("apply-amendments.mjs")) {
  const serverId = process.argv[2];
  if (!serverId) {
    console.error("Использование: node scripts/apply-amendments.mjs <serverId>");
    process.exit(1);
  }
  const rawDir = join("data/raw", serverId);
  const { codexFiles } = classifyDir(rawDir);
  const codexes = { laws: buildLaws(rawDir) };
  for (const [codex, f] of Object.entries(codexFiles)) codexes[codex] = buildCodex(readFileSync(f.path, "utf-8"), codex).result;
  const { problems } = applyAmendments(serverId, { write: false, codexes });
  if (problems.length) process.exit(1);
}
