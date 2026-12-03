const bodyMetrics = [
 ['height', '身高（不含头）'], ['heightWithHead', '身高（含头）'],
 ['neck', '脖围'], ['neckWidth', '脖宽'], ['shoulder', '肩宽'],
 ['arm', '臂长（不含手）'], ['armWithHand', '臂长（含手）'], ['hand', '手长'],
 ['wrist', '腕围'], ['armCircumference', '臂围'],
 ['chest', '胸围'], ['waist', '腰围'], ['hip', '臀围'],
 ['thighCircumference', '大腿围'], ['calfCircumference', '小腿围'],
 ['leg', '腿长'], ['thighLength', '大腿长'], ['calfLength', '小腿长'],
 ['legRatio', '小腿长 ÷ 大腿长'], ['foot', '脚长'], ['footWidth', '脚宽']
];

const skinSource = standardBodies.find(body => body.series === '标签未定义');
const skinBodies = specialSkins.map(skin => ({...skinSource, ...skin}));
const bodyById = new Map([...standardBodies, ...specialBodies, ...skinBodies].map(body => [body.id, body]));
const unknown = '未记录';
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

function normalizeSearch(value) {
 return String(value ?? '').normalize('NFKC').toLowerCase().trim();
}

function queryTerms(value) {
 return normalizeSearch(value).split(/[\s、,]+/).filter(Boolean);
}

function matchBody(body, terms) {
 const fields = [body.series, body.name, body.size, body.mechanism, body.gender, body.special,
  body.skin, body.note, body.parts, body.material, body.head, body.name && body.name + '素体'];
 const exact = normalizeSearch(fields.join(' '));
 if (terms.every(term => exact.includes(term))) return 'direct';
 const skinAliases = skinGroups.find(group => group.includes(body.skin)) ?? [];
 const specialAliases = specialGroups
  .filter(group => body.special && group.some(term => body.special.includes(term))).flat();
 const related = normalizeSearch([...skinAliases, ...specialAliases, ...skinAliases.map(word => word + '素体')].join(' '));
 return terms.every(term => exact.includes(term) || related.includes(term)) ? 'related' : null;
}

function measure(body, key) {
 if (key === 'legRatio') {
  const {calfLength, thighLength} = body.metrics;
  return Number.isFinite(calfLength) && calfLength > 0 && Number.isFinite(thighLength) && thighLength > 0
   ? calfLength / thighLength : undefined;
 }
 return body.metrics[key];
}

function measurementText(body, key) {
 const value = measure(body, key);
 if (value == null) return '—';
 return key === 'legRatio' ? String(Number(value.toFixed(3))) : String(value);
}

function matchesDimensions(body, conditions) {
 return conditions.every(({metric, min, max}) => {
  const value = measure(body, metric);
  const options = typeof value === 'string' && /^\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)+$/.test(value)
   ? value.split('/').map(Number) : [value];
  return options.some(number => Number.isFinite(number) && (min == null || number >= min) && (max == null || number <= max));
 });
}

function bodyTitle(body) {
 if (body.skin) return body.name + '素体';
 return body.name ? body.name + ' · ' + body.series : body.series;
}

function dimensionPicker(onChange, {fixedMetric = null, title = '尺寸条件（cm，长度比除外）'} = {}) {
 const root = element('fieldset', null, 'dimension-filter');
 if (fixedMetric) root.classList.add('fixed-metric');
 const group = element('div', null, 'dimension-conditions');
 root.append(element('legend', title), group);
 const conditions = [];
 let available;
 const hint = element('p', '', 'filter-hint');
 if (!fixedMetric) root.append(button('添加尺寸条件', add));
 root.append(hint);

 function read() {
  const active = [];
  const errors = [];
  let ratio = false;
  conditions.forEach(({metric, mode, first, second, updateMode}) => {
   updateMode();
   const metricKey = fixedMetric || metric.value;
   const exact = mode.value === 'exact';
   const min = first.value === '' ? null : Number(first.value);
   const max = exact ? min : (second.value === '' ? null : Number(second.value));
   if (first.validity.badInput || (!exact && second.validity.badInput)) errors.push('请输入有效的数字。');
   if (min !== null && max !== null && min > max) errors.push('最小值须小于或等于最大值。');
   if ((min ?? 0) < 0 || (max ?? 0) < 0) errors.push('尺寸须为非负数。');
   if (metricKey === 'legRatio' && !available) ratio = true;
   if (min !== null || max !== null) active.push({metric: metricKey, min, max});
  });
  hint.textContent = errors[0] || (ratio ? '原表缺少大腿长、小腿长，当前没有可计算的比值。' : '');
  return {active, valid: errors.length === 0};
 }

 function add() {
  const row = element('div', null, 'dimension-row');
  const metric = fixedMetric ? null : selectOptions('尺寸项', bodyMetrics);
  const mode = selectOptions('匹配方式', [['range','范围'], ['exact','精确']]);
  const first = element('input');
  const second = element('input');
  for (const input of [first, second]) {
   input.type = 'number';
   input.min = '0';
   input.step = 'any';
  }
  second.setAttribute('aria-label', '最大值');
  second.placeholder = '最大值';
  function updateMode() {
   const exact = mode.value === 'exact';
   row.classList.toggle('exact-mode', exact);
   first.placeholder = exact ? '等于' : '最小值';
   first.setAttribute('aria-label', first.placeholder);
   second.hidden = exact;
   second.disabled = exact;
  }
  const entry = {metric, mode, first, second, row, updateMode};
  conditions.push(entry);
  if (metric) row.append(metric);
  row.append(mode, first, second);
  if (!fixedMetric) {
   const remove = button('移除', () => {
    conditions.splice(conditions.indexOf(entry), 1);
    row.remove();
    updateButtons();
    onChange();
   });
   remove.classList.add('dimension-remove');
   row.append(remove);
  }
  group.append(row);
  mode.onchange = updateMode;
  updateMode();
  updateButtons();
 }

 function updateButtons() {
  if (fixedMetric) return;
  conditions.forEach(entry => {entry.row.lastChild.hidden = conditions.length === 1;});
 }

 add();
 return {
  root,
  read,
  setRows(rows) { available = rows.some(row => measure(row, 'legRatio') != null); }
 };
}
