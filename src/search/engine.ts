import MiniSearch from "minisearch";
import type { Article, CodexId, RoleCard, Rule, Scenario, ServerDataBundle } from "../types";
import { CODEX_IDS, CODEX_LABELS } from "../types";
import { getRules } from "../data/loader";
import { expandQuery, normalizeTerm, queryVariants } from "./normalize";

// Результат с релевантностью: weak — совпадение сильно хуже лучшего,
// в UI такие прячутся под «Слабые совпадения»
export interface Scored<T> {
  item: T;
  score: number;
  weak: boolean;
  matchedTerms: string[];
}

// Правило проекта, обогащённое категорией — для показа в общем поиске
export interface RuleHit extends Rule {
  docId: string; // `${categoryId}:${rule.id}` — уникально между категориями
  categoryId: string;
  categoryTitle: string;
  source: string;
}

// Карточка ролевого набора с названием набора — для показа в общем поиске
export interface RoleCardHit extends RoleCard {
  docId: string; // `${packId}:${card.id}`
  packId: string;
  packTitle: string;
}

export interface SearchResults {
  // запрос — номер статьи («12.8», «ук 12.8»): статьи с ровно этим номером
  exactArticles: Article[];
  scenarios: Scored<Scenario>[];
  roleCards: Scored<RoleCardHit>[];
  rules: Scored<RuleHit>[];
  articles: Scored<Article>[];
}

const EMPTY: SearchResults = { exactArticles: [], scenarios: [], roleCards: [], rules: [], articles: [] };
const MAX_SCENARIOS = 4;
const MAX_ROLE_CARDS = 3;
const MAX_RULES = 5;
const MAX_ARTICLES = 15;
// во вкладке «Правила» поиск идёт только по своду, места под выдачу больше
const MAX_RULES_IN_RULES_TAB = 20;
// во вкладке «Кодексы» совпадения раскладываются по кодексам и главам
const MAX_ARTICLES_IN_CODEX_TAB = 100;

// Номер статьи с необязательным кодексом впереди: «12.8», «ук 12.8», «КоАП 5.1»
const NUMBER_QUERY = /^(?:(ук|пк|коап|дк|закон)\s*)?(\d+(?:\.\d+)*)\.?$/;
const CODEX_BY_PREFIX: Record<string, CodexId> = Object.fromEntries(
  CODEX_IDS.map((id) => [CODEX_LABELS[id].short.toLowerCase(), id]),
);
// результат слабее WEAK_RATIO × (лучший score) считается мусорным
const WEAK_RATIO = 0.25;

// Поля-массивы (tags, keywords и т.п.) склеиваем в строку для индексации
function extractField<T>(doc: T, fieldName: string): string {
  const value = (doc as Record<string, unknown>)[fieldName];
  if (Array.isArray(value)) return value.join(" ");
  return value == null ? "" : String(value);
}

// Разворачиваем категории правил в плоский список для индексации
function flattenRules(): RuleHit[] {
  const out: RuleHit[] = [];
  for (const cat of getRules().categories) {
    for (const r of cat.rules) {
      out.push({
        ...r,
        docId: `${cat.id}:${r.id}`,
        categoryId: cat.id,
        categoryTitle: cat.title,
        source: cat.source,
      });
    }
  }
  return out;
}

export class SearchEngine {
  private articleIndex: MiniSearch<Article>;
  private scenarioIndex: MiniSearch<Scenario>;
  private ruleIndex: MiniSearch<RuleHit>;
  private roleIndex: MiniSearch<RoleCardHit>;
  private articleById = new Map<string, Article>();
  private scenarioById = new Map<string, Scenario>();
  private ruleById = new Map<string, RuleHit>();
  private roleById = new Map<string, RoleCardHit>();

  constructor(bundle: ServerDataBundle) {
    this.articleIndex = new MiniSearch<Article>({
      fields: ["number", "title", "text", "punishment", "tags", "chapter"],
      extractField,
      processTerm: normalizeTerm,
      searchOptions: {
        boost: { number: 6, tags: 4, title: 3 },
        fuzzy: 0.2,
        prefix: true,
      },
    });
    this.scenarioIndex = new MiniSearch<Scenario>({
      fields: ["title", "keywords", "situation", "steps", "phrases", "pitfalls"],
      extractField,
      processTerm: normalizeTerm,
      searchOptions: {
        boost: { keywords: 5, title: 3 },
        fuzzy: 0.2,
        prefix: true,
      },
    });
    // правила общие для всех серверов; docId уникален между категориями
    this.ruleIndex = new MiniSearch<RuleHit>({
      idField: "docId",
      fields: ["title", "text", "forOfficer", "tags", "code", "categoryTitle"],
      extractField,
      processTerm: normalizeTerm,
      searchOptions: {
        boost: { title: 4, tags: 4, categoryTitle: 2 },
        fuzzy: 0.2,
        prefix: true,
      },
    });

    this.roleIndex = new MiniSearch<RoleCardHit>({
      idField: "docId",
      fields: ["question", "keywords", "answer"],
      extractField,
      processTerm: normalizeTerm,
      searchOptions: {
        boost: { question: 4, keywords: 4 },
        fuzzy: 0.2,
        prefix: true,
      },
    });

    const rules = flattenRules();
    const roleCards = bundle.roles.flatMap((pack) =>
      pack.cards.map((c) => ({
        ...c,
        docId: `${pack.id}:${c.id}`,
        packId: pack.id,
        packTitle: pack.title,
      })),
    );
    this.articleIndex.addAll(bundle.articles);
    this.scenarioIndex.addAll(bundle.scenarios);
    this.ruleIndex.addAll(rules);
    this.roleIndex.addAll(roleCards);
    for (const a of bundle.articles) this.articleById.set(a.id, a);
    for (const s of bundle.scenarios) this.scenarioById.set(s.id, s);
    for (const r of rules) this.ruleById.set(r.docId, r);
    for (const c of roleCards) this.roleById.set(c.docId, c);
  }

  search(query: string): SearchResults {
    const variants = searchVariants(query);
    if (variants.length === 0) return EMPTY;

    const exactArticles = this.findByNumber(query);
    const exactIds = new Set(exactArticles.map((a) => a.id));
    return {
      exactArticles,
      scenarios: mergeSearch(this.scenarioIndex, variants, MAX_SCENARIOS, this.scenarioById),
      roleCards: mergeSearch(this.roleIndex, variants, MAX_ROLE_CARDS, this.roleById),
      rules: mergeSearch(this.ruleIndex, variants, MAX_RULES, this.ruleById),
      articles: mergeSearch(this.articleIndex, variants, MAX_ARTICLES, this.articleById).filter(
        (a) => !exactIds.has(a.item.id),
      ),
    };
  }

  searchRules(query: string): Scored<RuleHit>[] {
    const variants = searchVariants(query);
    if (variants.length === 0) return [];
    return mergeSearch(this.ruleIndex, variants, MAX_RULES_IN_RULES_TAB, this.ruleById);
  }

  // Для вкладки «Кодексы» каждый кодекс ищется отдельно: «слабость» считается
  // внутри кодекса, иначе десятки статей закона об оружии, где слово «оружие»
  // встречается по много раз, отправляют единственную подходящую статью УК в мусор
  searchArticlesByCodex(query: string): Map<CodexId, Scored<Article>[]> {
    const out = new Map<CodexId, Scored<Article>[]>();
    const variants = searchVariants(query);
    if (variants.length === 0) return out;
    for (const codex of CODEX_IDS) {
      const inCodex = (id: string) => this.articleById.get(id)?.codex === codex;
      out.set(codex, mergeSearch(this.articleIndex, variants, MAX_ARTICLES_IN_CODEX_TAB, this.articleById, inCodex));
    }
    return out;
  }

  // Полнотекстовый индекс режет «12.8» на «12» и «8» и находит десятки статей,
  // поэтому номер сверяется напрямую. Номера статей законов повторяются в каждом
  // из двух десятков законов, их ищем только с явным «закон» впереди.
  private findByNumber(query: string): Article[] {
    const m = normalizeTerm(query.trim()).match(NUMBER_QUERY);
    if (!m) return [];
    const codex = m[1] ? CODEX_BY_PREFIX[m[1]] : undefined;
    const out: Article[] = [];
    for (const a of this.articleById.values()) {
      if (a.number !== m[2]) continue;
      if (codex ? a.codex !== codex : a.codex === "laws") continue;
      out.push(a);
    }
    return out.slice(0, MAX_ARTICLES);
  }
}

// Ищем по исходному запросу и по варианту, перебитому из EN-раскладки,
// затем сливаем результаты по лучшему score
function searchVariants(query: string): string[] {
  if (!query.trim()) return [];
  return queryVariants(query)
    .map((v) => expandQuery(v))
    .filter((v) => v.trim());
}

function mergeSearch<T>(
  index: MiniSearch<T>,
  variants: string[],
  limit: number,
  byId: Map<string, T>,
  only?: (id: string) => boolean,
): Scored<T>[] {
  const best = new Map<string, { score: number; terms: Set<string> }>();
  const options = only ? { filter: (r: { id: unknown }) => only(r.id as string) } : undefined;
  for (const variant of variants) {
    for (const result of index.search(variant, options)) {
      const id = result.id as string;
      const prev = best.get(id);
      if (!prev) {
        best.set(id, { score: result.score, terms: new Set(result.terms) });
      } else {
        prev.score = Math.max(prev.score, result.score);
        for (const t of result.terms) prev.terms.add(t);
      }
    }
  }
  const sorted = [...best.entries()].sort((a, b) => b[1].score - a[1].score).slice(0, limit);
  // опорный score — ВТОРОЙ результат: один аномально жирный топ (статья,
  // где искомое слово встречается десятки раз) не должен утаскивать
  // нормальные результаты в «слабые»
  const refScore = sorted[Math.min(1, sorted.length - 1)]?.[1].score ?? 0;
  const out: Scored<T>[] = [];
  for (const [id, { score, terms }] of sorted) {
    const item = byId.get(id);
    if (!item) continue;
    out.push({ item, score, weak: score < refScore * WEAK_RATIO, matchedTerms: [...terms] });
  }
  return out;
}
