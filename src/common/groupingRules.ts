import { MatchTypeEnum, type RuleItem } from '../pages/Background/types'

const textOperators = ['equals', 'contains', 'notContains', 'startsWith', 'endsWith', 'regexp'] as const

export const groupingOperators = {
  title: textOperators,
  domain: ['equals', 'domainOrSubdomain', 'contains', 'notContains', 'regexp'],
  url: textOperators,
  path: textOperators,
  query: ['exists', 'notExists', 'equals', 'contains', 'regexp'],
  fragment: textOperators,
} as const

export type GroupingField = keyof typeof groupingOperators
export type GroupingOperator = typeof groupingOperators[GroupingField][number]
export interface GroupingCondition {
  field: GroupingField
  operator: GroupingOperator
  parameter?: string
  value?: string
}

export interface GroupingConditions {
  conditionMode: 'any' | 'all'
  conditions: GroupingCondition[]
}

type ConditionError = { error: { field: string; code: 'format' | 'regexp' | 'domain' } }

export const groupingOperatorNeedsValue = (operator: GroupingOperator) => operator !== 'exists' && operator !== 'notExists'
export const isGroupingRuleEnabled = (rule: RuleItem) => rule.enabled !== false
export const ruleUsesTabTitle = (rule: RuleItem | undefined) => rule?.matchType === MatchTypeEnum.Condition && Array.isArray(rule.conditions) && rule.conditions.some(condition => condition?.field === 'title')
export const orderGroupingRules = (rules: RuleItem[]) => [...rules].sort((left, right) => (right.priority ?? 0) - (left.priority ?? 0))
export const isGroupingTitle = (title: string) => !['__proto__', 'constructor', 'prototype'].includes(title)

const nonEmpty = (value: unknown): value is string => typeof value === 'string' && Boolean(value.trim())
const usesCaseInsensitiveText = (field: GroupingField) => field === 'domain' || field === 'title'

function normalizeDomain(value: string) {
  if (!/^(?:[^/:?#@\\\s]+|\[[0-9a-f:.]+\])$/i.test(value)) return undefined
  try { return new URL(`http://${value}`).hostname.replace(/\.$/, '') || undefined } catch { return undefined }
}

export function readGroupingConditions(conditionMode: unknown, input: unknown): GroupingConditions | ConditionError {
  const invalid = (field: string, code: ConditionError['error']['code'] = 'format'): ConditionError => ({ error: { field, code } })
  if (conditionMode !== 'all' && conditionMode !== 'any') return invalid('conditionMode')
  if (!Array.isArray(input) || !input.length) return invalid('conditions')

  const conditions: GroupingCondition[] = []
  for (let index = 0; index < input.length; index += 1) {
    const raw = input[index]
    const path = `conditions[${index}]`
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return invalid(path)
    if (typeof raw.field !== 'string' || !Object.prototype.hasOwnProperty.call(groupingOperators, raw.field)) return invalid(`${path}.field`)
    const field = raw.field as GroupingField
    if (!groupingOperators[field].some(operator => operator === raw.operator)) return invalid(`${path}.operator`)
    const operator = raw.operator as GroupingOperator
    const condition: GroupingCondition = { field, operator }
    if (field === 'query') {
      if (!nonEmpty(raw.parameter)) return invalid(`${path}.parameter`)
      condition.parameter = raw.parameter.trim()
    }
    if (groupingOperatorNeedsValue(operator)) {
      if (!nonEmpty(raw.value)) return invalid(`${path}.value`)
      const value = operator === 'regexp' ? raw.value : raw.value.trim()
      if (field === 'domain' && (operator === 'equals' || operator === 'domainOrSubdomain') && !normalizeDomain(value)) return invalid(`${path}.value`, 'domain')
      if (operator === 'regexp') {
        try { new RegExp(value, usesCaseInsensitiveText(field) ? 'i' : '') } catch { return invalid(`${path}.value`, 'regexp') }
      }
      condition.value = value
    }
    conditions.push(condition)
  }
  return { conditionMode, conditions }
}

interface GroupingPage {
  url: string
  address: URL
  title?: string
}

function compileCondition({ field, operator, parameter, value = '' }: GroupingCondition) {
  if (field === 'query' && (operator === 'exists' || operator === 'notExists')) {
    return ({ address }: GroupingPage) => address.searchParams.has(parameter!) === (operator === 'exists')
  }

  const ignoreCase = usesCaseInsensitiveText(field)
  const expected = field === 'domain' && (operator === 'equals' || operator === 'domainOrSubdomain')
    ? normalizeDomain(value) || value
    : ignoreCase ? value.toLowerCase() : value
  const regexp = operator === 'regexp' ? new RegExp(value, ignoreCase ? 'i' : '') : undefined
  const matches = (candidate: string) => {
    const actual = ignoreCase ? candidate.toLowerCase() : candidate
    switch (operator) {
      case 'equals': return actual === expected
      case 'contains': return actual.includes(expected)
      case 'notContains': return !actual.includes(expected)
      case 'startsWith': return actual.startsWith(expected)
      case 'endsWith': return actual.endsWith(expected)
      case 'regexp': return regexp!.test(candidate)
      case 'domainOrSubdomain': return actual === expected || actual.endsWith(`.${expected}`)
      default: return false
    }
  }

  if (field === 'query') return ({ address }: GroupingPage) => address.searchParams.getAll(parameter!).some(matches)
  return ({ url, address, title }: GroupingPage) => {
    const candidate = {
      title, domain: address.hostname.replace(/\.$/, ''), url,
      path: address.pathname, fragment: address.hash.slice(1),
    }[field]
    return Boolean(candidate && matches(candidate))
  }
}

/** Compile once per settings load and retain the original priority and legacy comparisons. */
export function createGroupingRuleMatcher(rules: RuleItem[]) {
  const compiled: Array<{ rule: RuleItem; matches: (page: GroupingPage) => boolean }> = []
  for (const rule of orderGroupingRules(rules.filter(isGroupingRuleEnabled))) {
    if (rule.matchType === MatchTypeEnum.Domain) {
      compiled.push({ rule, matches: ({ address }) => address.host === rule.matchContent })
    } else if (rule.matchType === MatchTypeEnum.RegExp) {
      try {
        const pattern = new RegExp(rule.matchContent)
        compiled.push({ rule, matches: ({ url }) => pattern.test(url) })
      } catch { /* Skip invalid expressions from older saved rules. */ }
    } else if (rule.matchType === MatchTypeEnum.Condition) {
      const result = readGroupingConditions(rule.conditionMode, rule.conditions)
      if ('error' in result) continue
      const predicates = result.conditions.map(compileCondition)
      compiled.push({ rule, matches: result.conditionMode === 'any'
        ? page => predicates.some(test => test(page))
        : page => predicates.every(test => test(page)) })
    }
  }
  return (url: string, address: URL, title?: string) => {
    const page = { url, address, title }
    return compiled.find(entry => entry.matches(page))?.rule
  }
}
