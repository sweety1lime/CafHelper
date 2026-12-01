import type { Article, RoleCitation } from "../types";
import { CODEX_LABELS } from "../types";

// Якорь ищется по словам через любые пробелы и переносы, без учёта регистра и «ё».
// Замена «ё» не меняет длину строки — индексы годятся и для исходного текста.
// Копия правил — в scripts/validate-data.mjs (anchorFound).
function anchorPattern(anchor: string): RegExp {
  const words = anchor
    .replace(/ё/gi, "е")
    .trim()
    .split(/\s+/)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(words.join("\\s+"), "iu");
}

export function findCitedArticle(articles: Article[], cite: RoleCitation): Article | undefined {
  return articles.find(
    (a) =>
      a.codex === cite.codex &&
      a.number === cite.number &&
      (!cite.law || a.chapter.toLowerCase().includes(cite.law.toLowerCase())),
  );
}

// Начала пунктов статьи: новая строка, «ч. 2», «а) …»
const POINT_START = /\n|\s(?=ч\.\s?\d)|\s(?=[а-яё]\)\s)/g;
const MAX_QUOTE = 420;

// Фрагмент статьи вокруг якоря — пункт, в котором он стоит. null — якоря в
// статье нет: норму переписали, ссылку нужно сверить.
export function citeQuote(article: Article, anchor: string): string | null {
  const text = article.text;
  const found = anchorPattern(anchor).exec(text.replace(/ё/gi, "е"));
  if (!found) return null;
  const at = found.index;
  const len = found[0].length;

  let start = 0;
  let end = text.length;
  for (const m of text.matchAll(POINT_START)) {
    const i = m.index + 1;
    if (i <= at) start = i;
    else if (i > at + len) {
      end = m.index;
      break;
    }
  }
  if (end - start > MAX_QUOTE) {
    const from = Math.max(start, at - 160);
    const to = Math.min(end, at + len + 200);
    return `${from > start ? "…" : ""}${text.slice(from, to).trim()}${to < end ? "…" : ""}`;
  }
  return text.slice(start, end).trim();
}

// «ПК ст. 24 ч. 1 п. «б»» / «Закон «Об адвокатской деятельности…», ст. 4 ч. 1 п. «в»»
export function citeLabel(cite: RoleCitation, article?: Article): string {
  const part = cite.part ? ` ${cite.part}` : "";
  if (cite.codex === "laws") return `${article?.chapter ?? cite.law ?? "Закон"}, ст. ${cite.number}${part}`;
  return `${CODEX_LABELS[cite.codex].short} ст. ${cite.number}${part}`;
}
