import type { Article } from "../types";
import { CODEX_LABELS } from "../types";

export interface ParsedPunishment {
  months: number; // верхняя граница срока
  fine: number; // верхняя граница штрафа, $
  inMonths: boolean; // срок в статье записан в месяцах — так его и показываем
}

// Сроки на серверах записаны по-разному: «до 4 лет», «3 года лишения свободы»,
// «до 50 месяцев», «от 10 до 50 месяцев», «до 10 месяцев за каждый приоритет
// (вплоть до 50 месяцев)»; штрафы — «$2000», «5.000$», «от 20.000$ до 40.000$», «50.000 долларов».
// Калькулятор показывает максимум, поэтому берётся наибольшее из найденных чисел.
// Копия регекспов — в scripts/validate-data.mjs (parsesAsPunishment).
const TERM_RE = /(\d+)\s*(лет|года?|месяц[а-яё]*|мес\.)(?![а-яё])/gi;
// «$2000», «5.000$», «50.000 долларов»
const FINE_RE = /\$\s?(\d[\d\s.,]*\d|\d)|(\d[\d\s.,]*\d|\d)\s?(?:\$|долл)/g;

export function parsePunishment(p?: string): ParsedPunishment {
  const out: ParsedPunishment = { months: 0, fine: 0, inMonths: false };
  if (!p) return out;
  for (const m of p.matchAll(TERM_RE)) {
    const n = parseInt(m[1], 10);
    const inMonths = m[2].toLowerCase().startsWith("мес");
    const months = inMonths ? n : n * 12;
    if (months > out.months) {
      out.months = months;
      out.inMonths = inMonths;
    }
  }
  for (const m of p.matchAll(FINE_RE)) {
    out.fine = Math.max(out.fine, parseInt((m[1] ?? m[2]).replace(/\D/g, ""), 10) || 0);
  }
  return out;
}

export interface CalcSummary {
  months: number;
  fine: number;
  inMonths: boolean;
  unparsed: Article[]; // статьи без распознанного наказания
}

export function summarizeCalc(articles: Article[]): CalcSummary {
  const sum: CalcSummary = { months: 0, fine: 0, inMonths: false, unparsed: [] };
  for (const a of articles) {
    const p = parsePunishment(a.punishment);
    if (p.months === 0 && p.fine === 0) sum.unparsed.push(a);
    sum.months += p.months;
    sum.fine += p.fine;
    sum.inMonths ||= p.inMonths;
  }
  return sum;
}

// «до 7 лет» или «до 90 месяцев» — в той единице, в которой пишет кодекс сервера
export function formatTerm(sum: CalcSummary): string {
  if (sum.inMonths || sum.months % 12 !== 0) return `до ${sum.months} ${monthsWord(sum.months)}`;
  const years = sum.months / 12;
  return `до ${years} ${yearsWord(years)}`;
}

// Строка для рапорта: «УК 12.8, УК 17.5 | срок: до 7 лет | штраф: до $3000»
export function calcClipboardString(articles: Article[], sum: CalcSummary): string {
  const refs = articles.map((a) => `${CODEX_LABELS[a.codex].short} ${a.number}`).join(", ");
  const parts = [refs];
  if (sum.months > 0) parts.push(`срок: ${formatTerm(sum)}`);
  if (sum.fine > 0) parts.push(`штраф: до $${sum.fine.toLocaleString("en-US")}`);
  return parts.join(" | ");
}

// после «до»: «до 1 года», «до 21 года», но «до 2 лет», «до 11 лет»
function yearsWord(n: number): string {
  return n % 10 === 1 && n % 100 !== 11 ? "года" : "лет";
}

function monthsWord(n: number): string {
  return n % 10 === 1 && n % 100 !== 11 ? "месяца" : "месяцев";
}
