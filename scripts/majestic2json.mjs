// Конвертер реальных кодексов Majestic RP (выкачанных scrape-forum.mjs)
// в JSON-формат CafHelper (data/servers/<id>/<codex>.json). Тот же разбор
// (parseCodex) используется для законов штата в build-laws.mjs.
//
// Разметка различается не только между кодексами, но и между СЕРВЕРАМИ,
// поэтому режим определяется автоматически по пре-скану файла:
//   uk-bare   УК Атланты/Детройта: статьи «6.2 (F/R/CR) Текст» + Приоритет розыска + Наказание
//   grouped   КоАП Атланты: группы «Статья 7. Название», статьи «Статья 7.1. Текст»
//   statya    всё остальное: статьи «Статья 13. …» / «Статья 15.1 (R/F) Название»,
//             главы «Глава I.» и/или «Раздел 1 - …»
// Отдельно детектится перезапуск нумерации в каждой главе (ПК Чикаго):
// тогда одинаковые номера в разных главах — разные статьи, а не поправки.
//
// Использование:
//   node scripts/majestic2json.mjs <input.txt> <codex> <output.json> ["Название кодекса"]

import { readFileSync, writeFileSync } from "node:fs";

const NAMES = {
  criminal: "Уголовный кодекс штата SA",
  procedural: "Процессуальный кодекс штата SA",
  administrative: "Административный кодекс штата SA",
  traffic: "Дорожный кодекс штата SA",
};

// граница постов нужна парсеру: повтор номера в ПОЗДНЕМ посте — поправка,
// а в том же посте — подпункт («Стадия 3: 2.1 … 2.2 …» внутри статьи 2.6)
const POST_MARK = "\u0000POST";

export const CHAPTER_RE = /^(?:Раздел\s+\d+\.?\s*)?Глава\s+([IVXLC\d]+)(?:[.\s-]|$)/i;
// «Раздел 1 - Общая часть» как самостоятельная глава (Детройт) — только
// если в файле нет «Глав»
const RAZDEL_RE = /^Раздел\s+([IVXLC\d]+)\s*[-—.:]/i;
// флаги бывают и через запятую: «13.1 (R, CR) …» (Детройт)
// дата «17.10.2024 …» — не номер статьи
const UK_ARTICLE_RE = /^(?!\d{1,2}\.\d{1,2}\.\d{2,4}(?!\d))(\d+(?:\.\d+)+)\.?\s*(\([A-ZА-Я/.,\s]+\))?\s*[.\s—-]*(.+)$/;
// «Статья 15.1 (R/F) (S) Название» — флаги бывают и в статья-формате (Чикаго);
// «Section 1.» — статьи Конституции (Сан-Франциско)
// «Статья 6.1 - (R/S) Название» — тире перед флагами (Даллас)
const STATYA_RE = /^(?:Статья|Section)\s+(\d+(?:\.\d+)*)\.?\s*(?:[-—–]\s*(?=\())?((?:\([A-ZА-Яa-zа-я/.,\s]*\)\s*)+)?(.*)$/i;
// «Статья 31 главы 5: уточнен контроль…» — запись журнала правок, а не заголовок статьи
const STATYA_REFERENCE_RE = /^(главы|гл\.)(?![а-яё])/i;
const PUNISHMENT_RE = /^Наказание\s*[:—-]?\s*(.*)$/i;
const PRIORITY_RE = /^Приоритет розыска\s*[:—-]?\s*(.*)$/i;
// «Приоритет розыска 2 - до 20 месяцев либо штраф…» — таблица санкций в общей
// части (УК Чикаго): у статей особенной части тогда указан только приоритет
const PRIORITY_SANCTION_RE = /^Приоритет розыска\s+([1-6])\s*[-—–:]\s*(.{6,})$/i;
// продолжение санкции на следующих строках: «штраф до $6750 при скорости 280-319 км/ч;»
const SANCTION_LINE_RE =
  /^([-—•]|штраф|лишени|арест|изъяти|конфискац|предупрежд|исправит|обязательн)|\d\s*(\$|лет|год|месяц)|\$\s?\d/i;
const NOTE_LINE_RE = /^(Примечание|Пояснение|Исключение|Часть|Приоритет)/i;
// санкция без метки «Наказание:» — отдельной строкой под составом (Даллас):
// «– 40 месяцев лишения свободы.», «Лишение свободы сроком на 30 месяцев, либо …»
const UNLABELED_SANCTION_RE =
  /^(?:[-–—]\s*\d+\s*(?:месяц|лет|год)|(?:лишение свободы|уголовный штраф|штраф)[^.]*\d+\s*(?:месяц|лет|год|\$|долл))/i;
// после последней статьи: подпись, журнал редакций — не текст статьи
const TAIL_RE =
  /^(Подписано|Редакция от|Авторство принадлежит|Вступает в (юридическую )?силу|Нормативно-правовой акт (был )?подписан)(?![а-яё])/i;
// «Часть II. Исключительные права…» — заголовок раздела закона; «Часть 1. …» с арабским
// номером — часть статьи, её не трогаем
const PART_HEADING_RE = /^Часть\s+[IVXLC]+\s*[.:]?(\s|$)/;

const ROMAN = { I: 1, V: 5, X: 10, L: 50, C: 100 };
// номер главы из её заголовка: «X» -> 10, «3» -> 3
export function chapterNumber(label) {
  if (/^\d+$/.test(label)) return Number(label);
  let n = 0;
  for (let i = 0; i < label.length; i++) {
    const v = ROMAN[label[i].toUpperCase()] ?? 0;
    n += v < (ROMAN[label[i + 1]?.toUpperCase()] ?? 0) ? -v : v;
  }
  return n;
}

// У статьи вида «Статья 13. Правило Миранды.» короткий хвост — это название;
// длинный хвост — это сразу текст диспозиции.
function splitTitle(rest, number) {
  const cleaned = rest.trim();
  if (cleaned && cleaned.length <= 90) return { title: cleaned.replace(/\.$/, ""), text: "" };
  const firstSentence = cleaned.split(/(?<=\.)\s/)[0] ?? cleaned;
  const title =
    firstSentence.length <= 110 ? firstSentence.replace(/\.$/, "") : `${cleaned.slice(0, 100).trim()}…`;
  return { title: title || `Статья ${number}`, text: cleaned };
}

const cleanFlags = (s) => s?.replace(/[()]/g, " ").trim().replace(/\s+/g, "/") || undefined;

// text — содержимое темы с постами через «===== СЛЕДУЮЩИЙ ПОСТ =====».
// perChapterThreshold — сколько номеров должно повториться в разных главах, чтобы
// нумерация считалась поглавной (у законов главы короткие — порог ниже).
// preamble — сохранить текст до первой главы/статьи статьёй «0» (у законов там
// «Общие положения»; у кодексов — заголовок и оформление, поэтому по умолчанию нет).
// Возвращает непустые главы; у глав «Глава N» есть label (номер главы как в тексте).
export function parseCodex(text, codex, { perChapterThreshold = 5, preamble = false } = {}) {
  const lines = text
    .replace(/\r\n/g, "\n")
    .replace(/={5} СЛЕДУЮЩИЙ ПОСТ ={5}/g, `\n${POST_MARK}\n`)
    .replace(/[​﻿]/g, "") // zero-width из форумной разметки
    .split("\n")
    .map((l) => l.trim());

  // ---- Пре-скан: выбор режима ----
  let bareUkCount = 0;
  let statyaDotted = 0;
  let statyaInt = 0;
  let hasGlava = false;
  // перезапуск нумерации: одинаковые номера статей в разных главах основного поста
  const chaptersByNumber = new Map();
  let chapterIdx = 0;
  let prePost = 0;
  for (const line of lines) {
    if (line === POST_MARK) {
      prePost++;
      continue;
    }
    if (!line) continue;
    if (CHAPTER_RE.test(line)) {
      hasGlava = true;
      chapterIdx++;
      continue;
    }
    if (RAZDEL_RE.test(line)) {
      chapterIdx++;
      continue;
    }
    const st = line.match(STATYA_RE);
    if (st && !STATYA_REFERENCE_RE.test(st[3])) {
      if (st[1].includes(".")) statyaDotted++;
      else statyaInt++;
      if (prePost === 0) {
        const set = chaptersByNumber.get(st[1]) ?? new Set();
        set.add(chapterIdx);
        chaptersByNumber.set(st[1], set);
      }
      continue;
    }
    if (UK_ARTICLE_RE.test(line)) bareUkCount++;
  }
  const dupAcrossChapters = [...chaptersByNumber.values()].filter((s) => s.size > 1).length;

  // uk-bare — не только УК: на Vegas/SF процессуальный и административный
  // кодексы тоже размечены голыми номерами «1.1. Текст» без слова «Статья».
  // grouped — только без «Глав»: при главах «Статья 1.» — обычная статья (АК Вашингтона)
  const mode =
    codex === "administrative" && !hasGlava && statyaDotted >= 5 && statyaInt >= 2 && statyaDotted > statyaInt
      ? "grouped"
      : bareUkCount >= 10 && bareUkCount > statyaDotted + statyaInt
        ? "uk-bare"
        : "statya";
  // поправки в поздних постах (Атланта) vs перезапуск нумерации в главах (Чикаго)
  const perChapterNumbering = dupAcrossChapters >= perChapterThreshold;

  const chapters = [];
  const byKey = new Map();
  const sanctionByPriority = new Map();
  let chapter = null;
  let article = null;
  let post = 0;
  let inPunishment = false;
  const preambleLines = [];

  const ensureChapter = (title) => {
    chapter = {
      title,
      articles: [],
      intro: [],
      label: (title.match(CHAPTER_RE) ?? title.match(RAZDEL_RE))?.[1],
      statyaCount: 0,
    };
    chapters.push(chapter);
  };

  // Повтор номера в том же посте — подпункт текущей статьи, а не поправка
  const isSubItem = (number) => {
    const key = perChapterNumbering ? `${chapters.length}:${number}` : number;
    return article !== null && byKey.get(key)?.post === post;
  };

  const flush = () => {
    inPunishment = false;
    if (!article) return;
    article.text = article.text.trim().replace(/\n{3,}/g, "\n\n");
    if (!chapter) ensureChapter("Общие положения");
    const key = perChapterNumbering ? `${chapters.length}:${article.number}` : article.number;
    const existing = byKey.get(key);
    if (existing && existing.post === article.post) {
      // тот же номер дважды в одном посте — опечатка источника («Статья 2» дважды в главе),
      // а не поправка: вторую дописываем к первой, чтобы не потерять текст
      const heading = article.text.startsWith(article.title) ? "" : `${article.title}\n`;
      existing.text = `${existing.text}\n\n${heading}${article.text}`.trim();
      existing.punishment ??= article.punishment;
    } else if (existing) {
      // поправка: обновляем содержимое, сохраняя место статьи в исходной главе
      Object.assign(existing, article);
    } else {
      chapter.articles.push(article);
      byKey.set(key, article);
    }
    article = null;
  };

  const startArticle = (number, rest, flagsRaw, bare) => {
    flush();
    if (!bare && chapter) chapter.statyaCount++;
    const { title, text: body } = splitTitle(rest, number);
    article = { number, title, text: body, tags: [], post };
    if (bare) article.bare = true;
    const flags = cleanFlags(flagsRaw);
    if (flags) article.flags = flags;
  };

  const appendText = (line) => {
    if (article) article.text += (article.text.endsWith("\n") || !article.text ? "" : "\n") + line;
  };

  for (const line of lines) {
    if (line === POST_MARK) {
      post++;
      continue;
    }
    if (!line) {
      inPunishment = false;
      if (article) article.text += "\n";
      continue;
    }

    // главы: «Глава …» всегда; «Раздел …» — только если «Глав» в файле нет
    // (иначе «Раздел I. Уголовный закон» дал бы пустую главу-обёртку)
    if (mode !== "grouped" && (CHAPTER_RE.test(line) || (!hasGlava && RAZDEL_RE.test(line)))) {
      flush();
      ensureChapter(line.replace(/\s+/g, " "));
      continue;
    }
    // при «Главах» «Раздел 2. …» — заголовок над ними; подпись, журнал редакций и
    // посты-ссылки (Google Doc с поправкой) идут после последней статьи —
    // всё это не текст статьи, к которой иначе приклеилось бы
    if (RAZDEL_RE.test(line) || TAIL_RE.test(line) || PART_HEADING_RE.test(line)) {
      flush();
      continue;
    }
    if (/^https?:\/\/\S+$/.test(line)) continue;

    const sanction = line.match(PRIORITY_SANCTION_RE);
    if (sanction) {
      // «приоритет розыска 4 — ★★★★: лишение свободы…» (Сиэтл) — звёзды перед санкцией не нужны
      sanctionByPriority.set(sanction[1], sanction[2].replace(/^★+\s*:?\s*/, "").replace(/[.;]\s*$/, ""));
      appendText(line);
      continue;
    }

    // санкций у статьи бывает несколько («Часть 1 … Наказание: …», «Часть 2 … Наказание: …»)
    const punishment = line.match(PUNISHMENT_RE);
    if (punishment && article) {
      const p = punishment[1].trim();
      if (p) article.punishment = article.punishment ? `${article.punishment}; ${p}` : p;
      inPunishment = true;
      continue;
    }
    const priority = line.match(PRIORITY_RE);
    if (priority && article) {
      article.priority = priority[1];
      continue;
    }

    const st = line.match(STATYA_RE);
    const statya = st && !STATYA_REFERENCE_RE.test(st[3]) ? st : null;

    if (mode === "uk-bare") {
      // общая часть «Статья 1.1 …» при голых номерах в особенной (УК Детройта, Лос-Анджелеса)
      if (statya) {
        startArticle(statya[1], statya[3], statya[2], false);
        continue;
      }
      const m = line.match(UK_ARTICLE_RE);
      if (m) {
        const depth = m[1].split(".").length;
        // «12.8.1 (F/CR) …» — отдельный состав преступления (есть флаги) -> своя статья;
        // «4.3.1 …» без флагов — пункт-перечисление общей части -> текст родительской статьи;
        // так же перечень «1.1 Надеть наручники…», «2.2 …» без флагов внутри «Статья 8.»/«8.1.»
        // (ПК Детройта): его нумерация не из главы статьи. А после «Статья 15.5.» голое
        // «15.6 …» — соседняя статья той же главы (УК Лос-Анджелеса), и так же пункты «5.1 …»
        // под заголовком «Статья 7.» в главе V — статьи этой главы (закон о SANG, Vegas: там
        // на главу один такой заголовок; в ПК Детройта «Статей» в главе много — там подпункты)
        const head = m[1].split(".")[0];
        const chapterItem =
          chapter?.label && Number(head) === chapterNumber(chapter.label) && chapter.statyaCount <= 1;
        const underStatya =
          article !== null && !article.bare && !m[2] && head !== article.number.split(".")[0] && !chapterItem;
        if ((depth >= 3 && !m[2]) || isSubItem(m[1]) || underStatya) {
          appendText(line);
          continue;
        }
        startArticle(m[1], m[3], m[2], true);
        continue;
      }
    } else {
      if (statya) {
        if (mode === "grouped" && !statya[1].includes(".")) {
          // КоАП Атланты: «Статья 7. Название» — заголовок группы
          flush();
          ensureChapter(line.replace(/\s+/g, " "));
          continue;
        }
        startArticle(statya[1], statya[3], statya[2], false);
        continue;
      }
      // Глава в голых номерах «1.1 …» посреди кодекса со «Статья N.» (ДК Vegas, гл. I–II).
      // Под «Статья 39.» строка «39.1 …» — её подпункт, поэтому новая статья — только
      // если текущей нет или она сама голая и номер не вложен в её номер
      const b = mode === "statya" ? line.match(UK_ARTICLE_RE) : null;
      if (b && (!article || (article.bare && !b[1].startsWith(`${article.number}.`))) && !isSubItem(b[1])) {
        startArticle(b[1], b[3], b[2], true);
        continue;
      }
    }

    // санкция без метки — только у состава (флаги или звёзды в заголовке), чтобы
    // определения общей части («Лишение свободы — это… на срок до…») не стали наказанием
    if (
      codex !== "laws" &&
      article &&
      !article.punishment &&
      (article.flags || /^★/.test(article.title)) &&
      line.length < 300 &&
      UNLABELED_SANCTION_RE.test(line)
    ) {
      article.punishment = line.replace(/^[-–—]\s*/, "").replace(/[​]/g, "").trim();
      inPunishment = true;
      continue;
    }

    if (inPunishment && article && SANCTION_LINE_RE.test(line) && !NOTE_LINE_RE.test(line)) {
      article.punishment = `${article.punishment ?? ""} ${line}`.trim();
      continue;
    }
    inPunishment = false;

    if (article) appendText(line);
    else if (chapter) chapter.intro.push(line);
    else if (post === 0) preambleLines.push(line);
  }
  flush();

  // первая строка темы — её заголовок, не преамбула
  const preambleText = preambleLines.slice(1).join("\n").trim();
  if (preamble && preambleText.length > 80) {
    chapters.unshift({
      title: "Общие положения",
      preamble: true,
      articles: [{ number: "0", title: "Общие положения", text: preambleText, tags: [] }],
      intro: [],
    });
  }

  // Глава без нумерованных статей, но с текстом (ПК Vegas, гл. III «Основания для
  // освобождения» — сплошной прозой) иначе исчезла бы целиком: сохраняем её одной статьёй
  // с номером главы (или «N.0», если такой номер уже занят статьёй)
  const taken = new Set(chapters.flatMap((c) => c.articles.map((a) => a.number)));
  for (const ch of chapters) {
    const intro = ch.intro.join("\n");
    if (ch.articles.length === 0 && ch.label && intro.length > 80) {
      const [first, ...rest] = ch.intro;
      const number = taken.has(ch.label) ? `${ch.label}.0` : ch.label;
      ch.articles.push({ number, title: first.replace(/^["«“]|["»”]$/g, ""), text: rest.join("\n"), tags: [] });
    }
    delete ch.intro;
    delete ch.statyaCount;
    for (const a of ch.articles) {
      delete a.post;
      delete a.bare;
      // приоритет звёздами в заголовке «★★★★ (ФЕДЕРАЛЬНЫЙ) …» (Сиэтл) — когда в кодексе есть
      // таблица санкций по приоритету; «от ★ до ★★★★★» начинается не со звезды и не считается
      const stars = !a.priority && sanctionByPriority.size > 0 ? a.title.match(/^(★{1,6})(?!\s*до)/) : null;
      if (stars) a.priority = String(stars[1].length);
      if (a.punishment || !a.priority) continue;
      const p = String(parseInt(a.priority, 10));
      const s = sanctionByPriority.get(p);
      if (s) a.punishment = `${s} (по приоритету розыска ${p})`;
    }
  }

  return { chapters: chapters.filter((c) => c.articles.length > 0), mode, perChapterNumbering };
}

if (process.argv[1]?.endsWith("majestic2json.mjs")) {
  const [inputPath, codex, outputPath, codexName] = process.argv.slice(2);
  if (!inputPath || !NAMES[codex] || !outputPath) {
    console.error("Использование: node scripts/majestic2json.mjs <input.txt> <codex> <output.json>");
    process.exit(1);
  }
  const { chapters, mode, perChapterNumbering } = parseCodex(readFileSync(inputPath, "utf-8"), codex);
  for (const ch of chapters) delete ch.label;
  const result = {
    codex,
    name: codexName ?? NAMES[codex],
    updated: new Date().toISOString().slice(0, 10),
    chapters,
  };
  writeFileSync(outputPath, JSON.stringify(result, null, 2) + "\n", "utf-8");
  const total = chapters.reduce((n, c) => n + c.articles.length, 0);
  const withPunishment = chapters.reduce((n, c) => n + c.articles.filter((a) => a.punishment).length, 0);
  console.log(
    `${codex} [${mode}${perChapterNumbering ? ", нумерация по главам" : ""}]: глав ${chapters.length}, статей ${total} (с наказанием: ${withPunishment}) -> ${outputPath}`,
  );
}
