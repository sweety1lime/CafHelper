// Пометки у статей УК. Расшифровка взята из общей части кодексов серверов:
// «Региональная юрисдикция (R)», «Военная юрисдикция (M)», «Финансовая
// юрисдикция (E)», «предусматривающие присвоение гражданину судимости имеют
// пометку (S)», «создание записи о судимости… символом (CR)», «межведомственного
// реагирования… символом (A)», «юрисдикции (U)… только сотрудники USSS»,
// «военным преступлениям (N)» (Dallas).

export interface FlagInfo {
  label: string;
  hint: string;
  tone: "federal" | "record" | "plain";
}

const FEDERAL: FlagInfo = { label: "Федеральная", hint: "Федеральная юрисдикция", tone: "federal" };
const REGIONAL: FlagInfo = { label: "Региональная", hint: "Региональная юрисдикция", tone: "plain" };
const MILITARY: FlagInfo = { label: "Военная", hint: "Военная юрисдикция", tone: "plain" };
const FINANCIAL: FlagInfo = { label: "Финансовая", hint: "Финансовая юрисдикция", tone: "plain" };
const RECORD: FlagInfo = { label: "Судимость", hint: "По статье назначается судимость", tone: "record" };
const JOINT: FlagInfo = {
  label: "Межведомственная",
  hint: "Смежная юрисдикция: требует межведомственного реагирования",
  tone: "plain",
};
const USSS: FlagInfo = { label: "USSS", hint: "Юрисдикция Секретной службы (USSS)", tone: "plain" };

const FLAGS: Record<string, FlagInfo> = {
  f: FEDERAL,
  федеральная: FEDERAL,
  федеральный: FEDERAL,
  r: REGIONAL,
  региональная: REGIONAL,
  региональный: REGIONAL,
  m: MILITARY,
  n: MILITARY,
  военная: MILITARY,
  военный: MILITARY,
  e: FINANCIAL,
  финансовая: FINANCIAL,
  финансовый: FINANCIAL,
  s: RECORD,
  cr: RECORD,
  a: JOINT,
  а: JOINT, // кириллическая «А» — опечатка в кодексе Detroit
  u: USSS,
};

export function flagTokens(flags: string): string[] {
  // разделители у серверов разные: «F/R», «A,/CR», «F\R» (Dallas)
  return flags.split(/[/\\,.\s()]+/).filter(Boolean);
}

export function flagInfo(token: string): FlagInfo | undefined {
  return FLAGS[token.toLowerCase()];
}

// «★★★★ [Федеральная/Региональная] Незаконный оборот оружия»: у части серверов
// приоритет розыска и юрисдикция записаны прямо в названии статьи, а отдельные
// поля пусты. Скобка снимается, только если в ней одни пометки юрисдикции —
// «(нокаут)» и подобное остаётся в названии.
const TITLE_PREFIX = /^\s*(★+)?\s*(?:[[(]([^\])]{1,40})[\])])?\s*/;

export function splitTitle(raw: string): { title: string; stars: number; flags?: string } {
  const m = TITLE_PREFIX.exec(raw);
  const stars = m?.[1]?.length ?? 0;
  const bracket = m?.[2];
  const isFlags = bracket != null && flagTokens(bracket).every((t) => flagInfo(t));
  if (!m || (!stars && !isFlags)) return { title: raw, stars: 0 };
  const rest = isFlags ? raw.slice(m[0].length) : raw.replace(/^\s*★+\s*/, "");
  return { title: rest || raw, stars, flags: isFlags ? bracket : undefined };
}
