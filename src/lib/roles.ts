import type { RuleCategory } from "../types";

// Кто пользуется помощником. От роли зависит стартовый экран поиска, порядок
// выдачи и порядок разделов правил. Роль появляется здесь, только когда для неё
// есть материалы, иначе её экраны были бы пустыми.
export type UserRole = "officer" | "lawyer" | "crime";

export const ROLES: { id: UserRole; title: string; hint: string }[] = [
  {
    id: "officer",
    title: "Сотрудник",
    hint: "Госструктуры: порядок действий в ситуации, статьи, готовые фразы для чата",
  },
  {
    id: "lawyer",
    title: "Адвокат",
    hint: "Что требовать от сотрудника, на что ссылаться, что делать, если отказали",
  },
  {
    id: "crime",
    title: "Крайм",
    hint: "Правила ограблений, похищений, зон и крим. организаций; статьи и наказания",
  },
];

export function roleTitle(role: UserRole): string {
  return ROLES.find((r) => r.id === role)?.title ?? role;
}

// Разделы правил, которые роль открывает чаще всего: идут первыми во вкладке
// «Правила» и выносятся на стартовый экран поиска. Сотруднику вместо них
// показывается мастер ситуаций.
const RULES_FIRST: Record<UserRole, string[]> = {
  officer: [],
  lawyer: ["state", "rp"],
  crime: ["robbery", "banks", "business", "kidnapping", "criminal", "zones"],
};

export function roleRuleCategories(role: UserRole, categories: RuleCategory[]): RuleCategory[] {
  return RULES_FIRST[role]
    .map((id) => categories.find((c) => c.id === id))
    .filter((c) => c != null);
}

export function orderRuleCategories(role: UserRole, categories: RuleCategory[]): RuleCategory[] {
  const first = roleRuleCategories(role, categories);
  return [...first, ...categories.filter((c) => !first.includes(c))];
}
