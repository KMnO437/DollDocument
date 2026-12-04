import type { Details, Part } from './api'
export type Body = Part & Details & {metrics: Record<string, string | number>}
export const asBody = (part: Part): Body => ({...part, ...part.details, metrics: part.details.metrics ?? {}})
export interface Condition {metric: string; min: number | null; max: number | null}

export const bodyMetrics = [
 ['height', '身高（不含头）'], ['heightWithHead', '身高（含头）'],
 ['neck', '脖围'], ['neckWidth', '脖宽'], ['shoulder', '肩宽'],
 ['arm', '臂长（不含手）'], ['armWithHand', '臂长（含手）'], ['hand', '手长'],
 ['wrist', '腕围'], ['armCircumference', '臂围'],
 ['chest', '胸围'], ['waist', '腰围'], ['hip', '臀围'],
 ['thighCircumference', '大腿围'], ['calfCircumference', '小腿围'],
 ['leg', '腿长'], ['thighLength', '大腿长'], ['calfLength', '小腿长'],
 ['legRatio', '小腿长 ÷ 大腿长'], ['foot', '脚长'], ['footWidth', '脚宽']
];

export const unknown = '未记录';
const skinGroups = [
 ['烧肌', '烧皮', '浅烧', '浅烧肌', '浅烧皮', '棕皮', '浅棕皮', '棕肤', '棕色皮肤', '小麦色', '小麦肌', 'tan'],
 ['超白肌', '超白皮', '超白肤', '雪白肌', '雪白皮']
];
const specialGroups = [
 ['羽翼体', '羽翼', '鸟', '鸟类', '鸟翼', '翅膀', '飞鸟', '鸟体', '鸟型', '飞羽'],
 ['人马', '半人马', '马体', '马身', '四足', '四脚'],
 ['鹿体', '鹿身', '小鹿', '四足', '四脚'],
 ['龙体', '龙身', '小龙', '龙尾'],
 ['人鱼', '人鱼体', '鱼尾', '美人鱼', '鱼体'],
 ['兽体', '兽掌', '兽脚', '兽爪', '爪子', '爪爪', '动物体']
];

export function normalizeSearch(value: unknown) {
 return String(value ?? '').normalize('NFKC').toLowerCase().trim();
}

export function queryTerms(value: unknown) {
 return normalizeSearch(value).split(/[\s、,]+/).filter(Boolean);
}

export function matchBody(body: Body, terms: string[]) {
 const fields = [body.series, body.name, body.size, body.mechanism, body.gender, body.special,
  body.skin, body.note, body.parts, body.material, body.head, body.name && body.name + '素体'];
 const exact = normalizeSearch(fields.join(' '));
 if (terms.every(term => exact.includes(term))) return 'direct';
 const skinAliases = skinGroups.find(group => group.includes(body.skin ?? "")) ?? [];
 const specialAliases = specialGroups
  .filter(group => body.special && group.some(term => body.special?.includes(term))).flat();
 const related = normalizeSearch([...skinAliases, ...specialAliases, ...skinAliases.map(word => word + '素体')].join(' '));
 return terms.every(term => exact.includes(term) || related.includes(term)) ? 'related' : null;
}

export function measure(body: {metrics: Record<string, unknown>}, key: string) {
 if (key === 'legRatio') {
  const {calfLength, thighLength} = body.metrics;
  return typeof calfLength === "number" && Number.isFinite(calfLength) && calfLength > 0 && typeof thighLength === "number" && Number.isFinite(thighLength) && thighLength > 0
   ? calfLength / thighLength : undefined;
 }
 return body.metrics[key];
}

export function measurementText(body: Body, key: string) {
 const value = measure(body, key);
 if (value == null) return '—';
 return key === 'legRatio' && typeof value === 'number' ? String(Number(value.toFixed(3))) : String(value);
}

export function matchesDimensions(body: {metrics: Record<string, unknown>}, conditions: Condition[]) {
 return conditions.every(({metric, min, max}) => {
  const value = measure(body, metric);
  const options = typeof value === 'string' && /^\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)+$/.test(value)
   ? value.split('/').map(Number) : [value];
  return options.some(number => typeof number === "number" && Number.isFinite(number) && (min == null || number >= min) && (max == null || number <= max));
 });
}

export function bodyTitle(body: Body) {
 if (body.skin) return body.name + '素体';
 return body.name ? body.name + ' · ' + body.series : body.series;
}

export const headKinds = [
 {id: 'rooted', label: '植发头'},
 {id: 'sculpted', label: '建模头'}
] as const;
export const headTextFilters = [
 {key:'color', label:'发色', placeholder:'例如 蓝、棕色或浅紫'},
 {key:'front', label:'前发发型', placeholder:'例如 刘海或三七分'},
 {key:'back', label:'后发发型', placeholder:'例如 短发或罗马卷'}
] as const;
const headSearchFields = [...headTextFilters.map(({key}) => key), 'head', 'size'] as const;

export function headAttribute(row: Details, key: keyof Details) {
 const value = row[key];
 if (key === 'blankHead') return value === true ? ['是'] : value === false ? ['否'] : [];
 return Array.isArray(value) ? value : value == null ? [] : [String(value)];
}

export function headFiltersMatch(row: Part, selections: [keyof Details, string][], textQueries: Record<string, string>) {
 return selections.every(([key, value]) => !value || headAttribute(row.details, key).includes(value))
  && headTextFilters.every(({key}) => {
   const terms = String(textQueries[key] || '').normalize('NFKC').toLowerCase().split(/[\s、,;\/]+/).filter(Boolean);
   if (!terms.length) return true;
   const values = headAttribute(row.details, key);
   const text = (key === 'color' ? [...values, row.details.colorDetail] : values).join(' ').normalize('NFKC').toLowerCase();
   return terms.every(term => text.includes(term));
  });
}

export function headTitle(row: Part) {
 return row.name || [(row.details.color ?? []).join('、'), (row.details.back ?? []).join('、') || (row.details.front ?? []).join('、')].filter(Boolean).join(' · ') || row.series;
}

export function headRowsMatch(row: Part, terms: string[]) {
 const text = [row.name, row.series, row.details.colorDetail, ...headSearchFields.flatMap(key => headAttribute(row.details, key))]
  .join(' ').normalize('NFKC').toLowerCase();
 return terms.every(term => text.includes(term));
}

export function headFacts(row: Part) {
 return [
  {label:'发色', value: [(row.details.color ?? []).join('、'), row.details.colorDetail].filter(Boolean).join(' · ')},
  {label:'前发', value:(row.details.front ?? []).join('、')},
  {label:'后发', value:(row.details.back ?? []).join('、')},
  {label:'规格', value:[row.details.size, row.details.head == null ? '' : row.details.head + ' cm' + (row.details.headReference ? '（系列参考）' : '')].filter(Boolean).join(' · ')},
  {label:'空白植发头', value:row.kind === 'rooted' ? headAttribute(row.details, 'blankHead')[0] || '待确认' : ''}
 ].filter(fact => fact.value);
}
