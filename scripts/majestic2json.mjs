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
// бывает «Cтатья» с латинской C и «Статья. 75» с точкой после слова (Сиэтл)
const STATYA_RE = /^(?:[СC]татья|Section)\.?\s+(\d+(?:\.\d+)*)\.?\s*(?:[-—–]\s*(?=\())?((?:\([A-ZА-Яa-zа-я/.,\s]*\)\s*)+)?(.*)$/i;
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
export const TAIL_RE =
  /^(Подписано|Редакция от|Авторство принадлежит|Вступает в (юридическую )?силу|Нормативн(?:о-|ый\s+)правовой акт (был )?подписан)(?![а-яё])/i;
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
// Текст до первой главы/статьи сохраняется статьёй «0»: у законов там «Общие положения»,
// у кодексов — цели кодекса, его принципы и определения терминов.
// Возвращает непустые главы; у глав «Глава N» есть label (номер главы как в тексте).
export function parseCodex(text, codex, { perChapterThreshold = 5 } = {}) {
  const lines = text
    .replace(/\r\n/g, "\n")
    .replace(/={5} СЛЕДУЮЩИЙ ПОСТ ={5}/g, `\n${POST_MARK}\n`)
    .replace(/[​﻿]/g, "") // zero-width из форумной разметки
    .split("\n")
    .map((l) => l.trim());

  const hasGlava = lines.some((l) => CHAPTER_RE.test(l));
  // При «Главах» «Раздел …» обычно заголовок над ними или над «Статьями». Но «Раздел 1. Все люди
  // по своей природе свободны…» (Конституция Бостона) и «Раздел 7.1. Иск бывает:» (закон о
  // судебной системе Орландо) — сами нормы. Заголовок узнаётся по римскому номеру или по тому,
  // что следом идёт «Глава»/«Статья»
  const razdelText = new Set();
  lines.forEach((line, i) => {
    if (!hasGlava || !/^Раздел\s+\d/i.test(line) || CHAPTER_RE.test(line)) return;
    const next = lines.slice(i + 1).find((l) => l && l !== POST_MARK) ?? "";
    if (!CHAPTER_RE.test(next) && !STATYA_RE.test(next)) razdelText.add(i);
  });

  // ---- Пре-скан: выбор режима ----
  let bareUkCount = 0;
  let statyaDotted = 0;
  let statyaInt = 0;
  // перезапуск нумерации: одинаковые номера статей в разных главах основного поста
  const chaptersByNumber = new Map();
  // первый номер статьи в каждой главе: при поглавной нумерации главы начинаются заново с 1
  const firstInChapter = new Map();
  const recordNumber = (number) => {
    const set = chaptersByNumber.get(number) ?? new Set();
    set.add(chapterIdx);
    chaptersByNumber.set(number, set);
    if (!firstInChapter.has(chapterIdx)) firstInChapter.set(chapterIdx, number);
  };
  let chapterIdx = 0;
  let prePost = 0;
  let statyaInChapter = false;
  // Закон бывает разложен по постам главами и разделами (закон о гостерриториях Чикаго — пост
  // на раздел; у Далласа последний пост — «Раздел 14. Заключительные положения» со своими
  // «Статья 1–3»). Такой пост-продолжение открывается заголовком, которого раньше не было, а
  // пост-поправка — повтором бывшего заголовка или сразу статьёй. Номер открывающего заголовка
  // запоминаем: повтор номеров статьи в продолжении — новые статьи, а не поправки
  const continuationPosts = new Map();
  const seenHeadings = new Set();
  let glavaNo = 0;
  let postOpening = true;
  const openHeading = (key, headingNo) => {
    if (postOpening && prePost > 0 && !seenHeadings.has(key)) continuationPosts.set(prePost, headingNo);
    postOpening = false;
    seenHeadings.add(key);
  };
  for (const [i, line] of lines.entries()) {
    if (line === POST_MARK) {
      prePost++;
      postOpening = true;
      continue;
    }
    if (!line) continue;
    const counted = prePost === 0 || continuationPosts.has(prePost);
    if (CHAPTER_RE.test(line)) {
      glavaNo = chapterNumber(line.match(CHAPTER_RE)[1]);
      openHeading(`глава ${glavaNo}`, glavaNo);
      chapterIdx++;
      statyaInChapter = false;
      continue;
    }
    if (razdelText.has(i)) {
      // вне «Статьи» раздел-норма сам статья главы, внутри — её пункт
      if (!statyaInChapter && counted) recordNumber(line.match(/^Раздел\s+(\d+(?:\.\d+)*)/i)[1]);
      continue;
    }
    if (RAZDEL_RE.test(line)) {
      const razdelNo = chapterNumber(line.match(RAZDEL_RE)[1]);
      openHeading(`глава ${glavaNo} раздел ${razdelNo}`, razdelNo);
      chapterIdx++;
      continue;
    }
    const st = line.match(STATYA_RE);
    if (st && !STATYA_REFERENCE_RE.test(st[3])) {
      if (st[1].includes(".")) statyaDotted++;
      else statyaInt++;
      statyaInChapter = true;
      postOpening = false;
      if (counted) recordNumber(st[1]);
      continue;
    }
    if (UK_ARTICLE_RE.test(line)) bareUkCount++;
  }
  const dupAcrossChapters = [...chaptersByNumber.values()].filter((s) => s.size > 1).length;
  const restarts = [...firstInChapter.values()].slice(1).filter((n) => n.split(".")[0] === "1").length;

  // uk-bare — не только УК: на Vegas/SF процессуальный и административный
  // кодексы тоже размечены голыми номерами «1.1. Текст» без слова «Статья».
  // grouped — только без «Глав»: при главах «Статья 1.» — обычная статья (АК Вашингтона)
  const mode =
    codex === "administrative" && !hasGlava && statyaDotted >= 5 && statyaInt >= 2 && statyaDotted > statyaInt
      ? "grouped"
      : bareUkCount >= 10 && bareUkCount > statyaDotted + statyaInt
        ? "uk-bare"
        : "statya";
  // поправки в поздних постах (Атланта) vs перезапуск нумерации в главах (Чикаго).
  // Одних повторов мало: их дают и опечатки сквозной нумерации («Статья 6» в главах 2 и 3,
  // адвокатура Сиэтла), и цитаты чужих статей внутри статьи (закон о ФБР) — поэтому
  // ещё нужно, чтобы хотя бы половина глав после первой начиналась со «Статьи 1»
  const perChapterNumbering =
    dupAcrossChapters >= perChapterThreshold && restarts > 0 && restarts * 2 >= firstInChapter.size - 1;

  const chapters = [];
  const byKey = new Map();
  // прежние редакции статей, заменённые поправками из поздних постов (для check-coverage)
  const replaced = [];
  const sanctionByPriority = new Map();
  let chapter = null;
  let article = null;
  let post = 0;
  // перенумерация статей поста-продолжения при сквозной нумерации: { post, prefix }
  let renumber = null;
  let inPunishment = false;
  const preambleLines = [];

  const ensureChapter = (title) => {
    chapter = {
      title,
      articles: [],
      intro: [],
      label: (title.match(CHAPTER_RE) ?? title.match(RAZDEL_RE))?.[1],
      statyaCount: 0,
      section: 1,
      // «Глава III.» без названия — название стоит следующей строкой (ДК Сиэтла)
      needsTitle: /^(?:Раздел\s+\d+\.?\s*)?Глава\s+[IVXLC\d]+\.?$/i.test(title.trim()),
    };
    chapters.push(chapter);
  };

  const keyOf = (number) =>
    perChapterNumbering ? `${chapters.length}:${chapter?.section ?? 1}:${number}` : number;

  // Повтор номера в том же посте — подпункт текущей статьи, а не поправка
  const isSubItem = (number) => article !== null && byKey.get(keyOf(number))?.post === post;

  const flush = () => {
    inPunishment = false;
    if (!article) return;
    article.text = article.text.trim().replace(/\n{3,}/g, "\n\n");
    if (!chapter) ensureChapter("Общие положения");
    const key = keyOf(article.number);
    const existing = byKey.get(key);
    const head = (a) => Number(a.number.split(".")[0]);
    // «6.1 …» в главе V и снова «6.1 …» в главе VI того же поста (закон о госдокументах
    // Финикса и Vegas): номер совпадает с главой только у второй — первая пронумерована в
    // источнике с ошибкой. Это разные нормы, склеивать нельзя: первая получает пометку главы
    if (
      existing &&
      existing.post === article.post &&
      article.number.includes(".") &&
      article.chapterNo &&
      existing.chapterNo &&
      existing.chapterNo !== article.chapterNo &&
      head(article) === article.chapterNo &&
      head(existing) !== existing.chapterNo
    ) {
      byKey.delete(key);
      existing.number = `${existing.number} (гл. ${existing.chapterLabel})`;
      byKey.set(keyOf(existing.number), existing);
      chapter.articles.push(article);
      byKey.set(key, article);
    } else if (existing && existing.post === article.post) {
      // тот же номер дважды в одном посте — опечатка источника («Статья 2» дважды в главе),
      // а не поправка: вторую дописываем к первой, чтобы не потерять текст
      const heading = article.text.startsWith(article.title) ? "" : `${article.title}\n`;
      existing.text = `${existing.text}\n\n${heading}${article.text}`.trim();
      existing.punishment ??= article.punishment;
    } else if (existing) {
      // поправка: обновляем содержимое, сохраняя место статьи в исходной главе
      replaced.push([existing.title, existing.text, existing.punishment ?? ""].join("\n"));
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
    const prior = byKey.get(keyOf(number));
    // номер уже был в раннем посте, но этот пост — продолжение закона, а не поправка
    const restartInContinuation = codex === "laws" && prior && prior.post !== post && continuationPosts.has(post);
    // «Статья 1» второй раз в той же главе того же поста: глава закона поделена на разделы
    // со своей нумерацией (гл. VI «Ордера» закона о госдокументах: типы, сроки, порядок
    // авторизации) — номер раздела становится частью номера статьи, иначе статьи слиплись бы.
    // То же в посте-продолжении («Раздел 2» со «Статьи 1» в следующем посте, Чикаго)
    if (
      codex === "laws" &&
      perChapterNumbering &&
      !bare &&
      number === "1" &&
      chapter &&
      (prior?.post === post || restartInContinuation)
    ) {
      chapter.section++;
      // заголовок раздела «3. Срок действия ордера» иначе остался бы хвостом предыдущей статьи
      const prev = chapter.articles.at(-1);
      const prevLines = prev?.text.split("\n") ?? [];
      if (new RegExp(`^${chapter.section}\\.\\s+\\S`).test(prevLines.at(-1) ?? ""))
        prev.text = prevLines.slice(0, -1).join("\n").trim();
    }
    // при сквозной нумерации («Раздел 14. Заключительные положения», Даллас) статьи
    // продолжения получают номер открывшего пост раздела: «Статья 1» -> 14.1
    if (!perChapterNumbering && restartInContinuation && renumber?.post !== post)
      renumber = { post, prefix: continuationPosts.get(post) };
    if (renumber?.post === post) number = `${renumber.prefix}.${number}`;
    const { title, text: body } = splitTitle(rest, number);
    article = { number, title, text: body, tags: [], post, section: chapter?.section ?? 1 };
    if (chapter?.label) {
      article.chapterNo = chapterNumber(chapter.label);
      article.chapterLabel = chapter.label;
    }
    if (bare) article.bare = true;
    const flags = cleanFlags(flagsRaw);
    if (flags) article.flags = flags;
  };

  const appendText = (line) => {
    if (article) article.text += (article.text.endsWith("\n") || !article.text ? "" : "\n") + line;
  };

  for (const [i, line] of lines.entries()) {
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
    if (razdelText.has(i)) {
      if (article && !article.razdel) {
        appendText(line);
        continue;
      }
      const [, number, rest] = line.match(/^Раздел\s+(\d+(?:\.\d+)*)\.?\s*(.*)$/i);
      startArticle(number, rest, undefined, false);
      article.razdel = true;
      if (!rest) article.title = `Раздел ${number}`;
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
        // в законе «Статья 2. Основные понятия» и под ней «2.1 …», «2.2 …» — пункты этой статьи,
        // как и в statya-режиме (закон о Weazel News, Финикс); в кодексах голый номер — отдельный
        // состав со своей санкцией, поэтому только для законов
        const pointOfStatya =
          codex === "laws" && article !== null && !article.bare && !m[2] && m[1].startsWith(`${article.number}.`);
        // «4.2.1 …» после статьи 4.1, а статьи 4.2 нет: пункты подраздела, у которого в тексте
        // только заголовок «2. Первичный досмотр.» (ПК Vegas/Финикса, гл. IV «Обыск и досмотр»).
        // Без этого весь подраздел ушёл бы в текст 4.1 — он становится статьёй 4.2
        const parent = m[1].split(".").slice(0, -1).join(".");
        if (
          depth === 3 &&
          !m[2] &&
          m[1].endsWith(".1") &&
          article?.bare &&
          article.number.split(".").length === 2 &&
          head === article.number.split(".")[0] &&
          parent !== article.number &&
          !byKey.has(keyOf(parent))
        ) {
          // подзаголовок стоит прямо перед пунктом — его и берём, даже если номер не совпадает
          // (в ПК Финикса «5. Ректальное освидетельствование» над пунктами 4.4.x); если перед
          // пунктом вводная строка («2. Типы ордеров.», «Существуют следующие типы…», 6.2.1),
          // подзаголовок ищем выше по номеру подраздела
          const prevLines = article.text.trimEnd().split("\n");
          const HEADING_RE = /^(\d+)\.\s+(.{2,80}?)\.?$/;
          const section = parent.split(".").at(-1);
          let at = prevLines.length - 1;
          if (!HEADING_RE.test(prevLines[at] ?? "")) {
            for (let k = at - 1; k >= Math.max(0, prevLines.length - 4); k--) {
              if (prevLines[k].match(HEADING_RE)?.[1] === section) {
                at = k;
                break;
              }
            }
          }
          const heading = prevLines[at]?.match(HEADING_RE);
          if (heading) article.text = prevLines.slice(0, at).join("\n");
          startArticle(parent, heading?.[2] ?? m[3], undefined, true);
          for (const l of heading ? prevLines.slice(at + 1).filter(Boolean) : []) appendText(l);
          appendText(line);
          continue;
        }
        if ((depth >= 3 && !m[2]) || isSubItem(m[1]) || underStatya || pointOfStatya) {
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

    if (!article && chapter?.needsTitle) {
      chapter.title = `${chapter.title} ${line}`;
      chapter.needsTitle = false;
      continue;
    }
    if (article) appendText(line);
    else if (chapter) chapter.intro.push(line);
    // первый пост бывает одним заголовком, и текст закона начинается со второго (NY);
    // в теме без статей (перечень судебных толкований, Сиэтл) весь текст — преамбула
    else if (post === 0 || continuationPosts.has(post) || byKey.size === 0) preambleLines.push(line);
  }
  flush();

  // первая строка темы — её заголовок; следом обычно повтор названия кодекса или
  // «Преамбула» — короткие строки без точки в конце, это тоже заголовки
  const body = preambleLines.slice(1);
  while (body.length && body[0].length < 70 && !/[.;:!?»"”]$/.test(body[0])) body.shift();
  const preambleText = body.join("\n").trim();
  if (preambleText.length > 80) {
    chapters.unshift({
      title: "Общие положения",
      preamble: true,
      articles: [{ number: "0", title: "Общие положения", text: preambleText, tags: [] }],
      intro: [],
    });
  }

  for (const ch of chapters) {
    for (const a of ch.articles) {
      if (ch.section > 1) a.number = `${a.section}.${a.number}`;
      delete a.section;
      delete a.razdel;
    }
    delete ch.section;
  }

  // Текст между заголовком главы и первой статьёй — тоже норма: определения (закон о ЧП),
  // вводный пункт «1. Коллегия адвокатов — …» перед 1.1 (закон об адвокатуре, Сан-Франциско)
  // или вся глава сплошной прозой (ПК Vegas, гл. III). Сохраняем его первой статьёй главы
  // с номером главы (или «N.0», если такой номер уже занят статьёй)
  const taken = new Set(chapters.flatMap((c) => c.articles.map((a) => a.number)));
  for (const ch of chapters) {
    const intro = ch.intro.join("\n");
    if (ch.label && intro.length > 80) {
      const [first, ...rest] = ch.intro;
      // при поглавной нумерации номер главы допишет build-laws: «0» станет «глава.0»
      const number = perChapterNumbering && ch.articles.length ? "0" : taken.has(ch.label) ? `${ch.label}.0` : ch.label;
      const lead = first.replace(new RegExp(`^${ch.label}\\.\\s+`), "").replace(/^["«“]|["»”]$/g, "");
      const { title, text } = lead.length > 90 ? splitTitle(lead, number) : { title: lead, text: "" };
      ch.articles.unshift({ number, title, text: [text, ...rest].filter(Boolean).join("\n"), tags: [] });
    }
    delete ch.intro;
    delete ch.statyaCount;
    delete ch.needsTitle;
    for (const a of ch.articles) {
      delete a.post;
      delete a.bare;
      delete a.chapterNo;
      delete a.chapterLabel;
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

  return { chapters: chapters.filter((c) => c.articles.length > 0), mode, perChapterNumbering, replaced };
}

// Тема кодекса -> содержимое data/servers/<id>/<codex>.json
export function buildCodex(text, codex, codexName) {
  const { chapters, mode, perChapterNumbering } = parseCodex(text, codex);
  for (const ch of chapters) {
    delete ch.label;
    delete ch.preamble;
  }
  const result = {
    codex,
    name: codexName ?? NAMES[codex],
    updated: new Date().toISOString().slice(0, 10),
    chapters,
  };
  return { result, mode, perChapterNumbering };
}

if (process.argv[1]?.endsWith("majestic2json.mjs")) {
  const [inputPath, codex, outputPath, codexName] = process.argv.slice(2);
  if (!inputPath || !NAMES[codex] || !outputPath) {
    console.error("Использование: node scripts/majestic2json.mjs <input.txt> <codex> <output.json>");
    process.exit(1);
  }
  const { result, mode, perChapterNumbering } = buildCodex(readFileSync(inputPath, "utf-8"), codex, codexName);
  const { chapters } = result;
  writeFileSync(outputPath, JSON.stringify(result, null, 2) + "\n", "utf-8");
  const total = chapters.reduce((n, c) => n + c.articles.length, 0);
  const withPunishment = chapters.reduce((n, c) => n + c.articles.filter((a) => a.punishment).length, 0);
  console.log(
    `${codex} [${mode}${perChapterNumbering ? ", нумерация по главам" : ""}]: глав ${chapters.length}, статей ${total} (с наказанием: ${withPunishment}) -> ${outputPath}`,
  );
}
