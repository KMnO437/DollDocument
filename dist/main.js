const $ = id => document.getElementById(id);
const savedPlan = 'bjd-whole-doll-v1';
const savedComparison = 'bjd-body-comparison-v1';

function loadState(key, fallback) {
 try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
 catch { return fallback; }
}

function saveState(key, value) {
 try { localStorage.setItem(key, JSON.stringify(value)); }
 catch { /* The site also works without browser storage. */ }
}

let state = loadState(savedPlan, {});
if (state.body === true || state.body === 'series-body') state.body = skinSource.id;
const selected = loadState(savedComparison, []).filter(id => bodyById.has(id)).slice(0, 5);

function element(tag, text, className) {
 const el = document.createElement(tag);
 if (text != null) el.textContent = text;
 if (className) el.className = className;
 return el;
}

function button(text, handler) {
 const el = element('button', text, 'choose');
 el.type = 'button';
 el.onclick = handler;
 return el;
}

function labelled(text, control) {
 const label = element('label', text);
 label.append(control);
 return label;
}

function selectOptions(label, options) {
 const select = element('select');
 select.setAttribute('aria-label', label);
 options.forEach(([value, text]) => select.add(new Option(text, value)));
 return select;
}

function filterOptions(label, values) {
 return selectOptions(label, [['','不限'], ...values.map(value => [value, value])]);
}

function addQueryControls(form, placeholder, filters) {
 const input = element('input');
 input.type = 'search';
 input.placeholder = placeholder;
 form.append(labelled('检索', input));
 const choices = filters.map(([label, property, values]) => {
  const select = filterOptions(label, values);
  form.append(labelled(label, select));
  return {select, property};
 });
 return {
  terms: () => queryTerms(input.value),
  matches: row => choices.every(({select, property}) => !select.value || (row[property] ?? unknown) === select.value),
  uses: property => choices.some(choice => choice.property === property && choice.select.value)
 };
}

function drawPlan() {
 const face = dolls.find(doll => doll.name === state.face);
 const body = bodyById.get(state.body);
 const values = [
  ['素体', body ? bodyTitle(body) : '待选择'],
  ['素体肤色', body ? body.skin || unknown : '待选择'],
  ['前发', state.front || '暂无记录'],
  ['后发', state.back || '暂无记录'],
  ['脸壳', face ? face.name + ' · ' + face.type : '待选择'],
  ['眼部', face ? (face.type === '印妆' ? face.eye + ' · 随脸壳固定' : state.eye || '待选同系列眼片') : '待选择脸壳'],
  ['配件及特殊设计', state.accessories?.join('、') || '暂无记录']
 ];
 const plan = $('plan');
 plan.replaceChildren();
 if (face) {
  const image = element('img');
  image.src = face.img;
  image.alt = face.name + '原装脸壳';
  plan.append(image);
 }
 const list = element('dl');
 for (const [label, value] of values) {
  const row = element('div');
  row.append(element('dt', label), element('dd', value));
  list.append(row);
 }
 plan.append(list);
 if (body && face && body.series !== face.series) {
  plan.append(element('p', '素体和脸壳来自不同企划，接口适配待确认。', 'filter-hint'));
 }
 if (face?.type === '开眼') {
  const eyes = selectOptions('同系列眼片', [['','选择眼片'], ...dolls
   .filter(doll => doll.series === face.series && doll.type === '开眼' && doll.eye !== unknown)
   .map(doll => {
    const option = doll.name + ' · ' + doll.eye;
    return [option, option];
   })]);
  eyes.value = state.eye || '';
  eyes.onchange = () => {state.eye = eyes.value; drawPlan();};
  plan.append(eyes);
 }
 saveState(savedPlan, state);
}

function selectBody(body) {
 state.body = body.id;
 drawPlan();
}

function selectFace(doll) {
 state.face = doll.name;
 delete state.eye;
 drawPlan();
}

const panels = new Map();
const tabs = new Map();
const comparisonLinks = [];
let compare;
let activePanel = 'bodies';

function activate(id) {
 activePanel = id;
 if (id === 'compare') compare.render();
 for (const [key, panel] of panels) panel.hidden = key !== id;
 for (const [key, tab] of tabs) tab.setAttribute('aria-pressed', String(key === id));
}

function registerPanel(id, title, panel) {
 const tab = button(title, () => activate(id));
 panels.set(id, panel);
 tabs.set(id, tab);
 $('tabs').append(tab);
 $('panels').append(panel);
}

function toggleComparison(id) {
 const index = selected.indexOf(id);
 if (index >= 0) selected.splice(index, 1);
 else if (selected.length < 5) selected.push(id);
 else return;
 saveState(savedComparison, selected);
 syncComparison();
 if (activePanel === 'compare') compare.render();
}

function syncComparison() {
 tabs.get('compare').textContent = '素体对比' + (selected.length ? '（' + selected.length + '）' : '');
 for (const {button, count, choices} of comparisonLinks) {
  button.textContent = '查看对比（' + selected.length + ' / 5）';
  count.textContent = selected.length === 5 ? '对比已选满，移除一项后可继续添加。' : '';
  for (const [id, control] of choices) {
   const isSelected = selected.includes(id);
   control.textContent = isSelected ? '已加入对比' : '加入对比';
   control.setAttribute('aria-pressed', String(isSelected));
   control.disabled = !isSelected && selected.length >= 5;
  }
 }
}

function renderBodyCard(body, kind, match, comparison) {
 const card = element('article', null, 'body-card');
 const content = element('section');
 const tags = [body.size, body.mechanism || '关节类型未记录', body.gender, body.special, body.skin].filter(Boolean);
 content.append(element('h3', bodyTitle(body)), element('p', tags.join(' · '), 'body-tags'));
 if (match === 'related') content.append(element('p', kind === 'special' ? '特体相关匹配' : '肤色相关匹配', 'filter-hint'));
 if (body.skin) content.append(element('p', body.series + ' · 尺寸为同企划参考', 'filter-hint'));

 const quick = element('dl', null, 'quick-metrics');
 const height = body.metrics.height != null ? ['height','不含头身高'] : ['heightWithHead','含头身高'];
 for (const [key, label] of [height, ['shoulder','肩宽'], ['chest','胸围']]) {
  if (body.metrics[key] == null) continue;
  const row = element('div');
  row.append(element('dt', label), element('dd', measurementText(body, key) + ' cm'));
  quick.append(row);
 }
 if (quick.childElementCount) content.append(quick);

 const details = element('details', null, 'body-details');
 details.append(element('summary', '完整数据'));
 const measures = element('dl');
 for (const [key, label] of bodyMetrics) {
  if (measure(body, key) == null) continue;
  const row = element('div');
  row.append(element('dt', label), element('dd', measurementText(body, key) + (key === 'legRatio' ? '' : ' cm')));
  measures.append(row);
 }
 details.append(measures.childElementCount ? measures : element('p', '原表暂无尺寸记录。'));
 for (const [label, value] of [['可替换配件',body.parts], ['特殊材质',body.material], ['可插头',body.head], ['备注',body.note]]) {
  if (value != null) details.append(element('p', label + ' · ' + value));
 }
 const actions = element('div', null, 'body-actions');
 const pick = button('加入对比', () => toggleComparison(body.id));
 comparison.choices.set(body.id, pick);
 actions.append(button('选用此素体', () => selectBody(body)), pick);
 content.append(details, actions);
 card.append(content);
 return card;
}

function filterValues(rows, key) {
 return [...new Set(rows.map(row => row[key] || unknown))].sort((a, b) => a.localeCompare(b, 'zh-CN'));
}

function createBodyPanel(kind, title, records) {
 const panel = element('section');
 panel.append(element('h2', title));
 const form = element('form', null, 'catalog-form');
 form.onsubmit = event => event.preventDefault();
 const filters = [['大小','size',filterValues(records, 'size')], ['关节类型','mechanism',['BJD','MJD',unknown]]];
 if (kind === 'special') filters.push(['特体','special',filterValues(records, 'special')]);
 else filters.push(['肤色','skin',filterValues(skinBodies, 'skin')]);
 const placeholders = {standard: '如小町茶屋、萌菟体、浅烧', special: '如鸟、羽翼体、四足', skin: '如浅烧、棕皮、超白肌'};
 const controls = addQueryControls(form, placeholders[kind], filters);
 const dimensions = dimensionPicker(() => redraw());
 dimensions.setRows(records);
 form.append(dimensions.root);
 panel.append(form);
 const summary = element('p', '', 'sheet-count');
 summary.setAttribute('aria-live', 'polite');
 const count = element('span', '', 'filter-hint');
 count.setAttribute('aria-live', 'polite');
 const compareLink = button('查看对比', () => activate('compare'));
 const toolbar = element('div', null, 'catalog-toolbar');
 toolbar.append(summary, compareLink, count);
 const comparison = {button: compareLink, count, choices: new Map()};
 comparisonLinks.push(comparison);
 const results = element('div', null, 'body-results');
 const more = button('显示更多', () => {
  limit += 24;
  const alreadyVisible = results.childElementCount;
  appendCards(alreadyVisible);
 });
 let matching = [];
 let limit = 24;
 panel.append(toolbar, results, more);

 function appendCards(start) {
  for (const {row, match} of matching.slice(start, limit)) results.append(renderBodyCard(row, kind, match, comparison));
  more.hidden = matching.length <= limit;
  more.textContent = '显示更多（还剩 ' + Math.max(0, matching.length - limit) + ' 条）';
  syncComparison();
 }

 function redraw() {
  const terms = controls.terms();
  const {active, valid} = dimensions.read();
  const available = kind === 'standard' && (terms.length || controls.uses('skin'))
   ? records.concat(skinBodies) : records;
  const matches = valid ? available
   .filter(row => controls.matches(row) && matchesDimensions(row, active))
   .map(row => ({row, match: matchBody(row, terms)})) : [];
  matching = matches.filter(entry => entry.match === 'direct').concat(matches.filter(entry => entry.match === 'related'));
  limit = 24;
  summary.textContent = matching.length + ' 条查询结果';
  results.replaceChildren();
  comparison.choices.clear();
  if (!matching.length) results.append(element('p', '没有符合当前条件的记录。', 'empty'));
  appendCards(0);
 }
 form.oninput = redraw;
 return {panel, redraw};
}

function zoom(doll) {
 $('big').src = doll.img;
 $('big').alt = doll.name;
 $('desc').textContent = [doll.name, doll.type, doll.eye + '瞳'].join(' · ');
 $('zoom').showModal();
}

function createOtherPanel(title, records, placeholder, filters) {
 const panel = element('section');
 const form = element('form');
 form.onsubmit = event => event.preventDefault();
 const query = addQueryControls(form, placeholder, filters);
 const result = element('div', null, 'result-grid');
 const summary = element('p', '', 'sheet-count');
 summary.setAttribute('aria-live', 'polite');
 panel.append(element('h2', title), form, summary, result);
 function redraw() {
  const terms = query.terms();
  const matching = records.filter(row => query.matches(row)
   && terms.every(term => normalizeSearch(Object.values(row).join(' ')).includes(term)));
  summary.textContent = matching.length + ' 条查询结果';
  result.replaceChildren();
  if (!matching.length) result.append(element('p', records.length ? '没有符合当前条件的记录。' : title + '工作表尚未录入条目。', 'empty'));
  for (const doll of matching) {
   const card = element('article');
   const photo = button('', () => zoom(doll));
   photo.className = 'photo';
   const image = element('img');
   image.src = doll.img;
   image.alt = '查看' + doll.name + '原图';
   photo.append(image);
   const content = element('section');
   content.append(element('h3', doll.name), element('small', doll.series),
    element('p', [doll.type, doll.eye + '瞳', doll.note].filter(Boolean).join(' · ')),
    button('选用此脸壳', () => selectFace(doll)));
   card.append(photo, content);
   result.append(card);
  }
 }
 form.oninput = redraw;
 redraw();
 return panel;
}

const standard = createBodyPanel('standard', '素体数据', standardBodies);
const special = createBodyPanel('special', '特体', specialBodies);
const skins = createBodyPanel('skin', '特殊肤色', skinBodies);
registerPanel('bodies', '素体数据', standard.panel);
registerPanel('special', '特体', special.panel);
compare = buildComparePanel(toggleComparison, selected);
registerPanel('compare', '素体对比', compare.tray);
registerPanel('hair', '头部', createHeadPanel());
registerPanel('face', '面妆', createOtherPanel('面妆', dolls, '企划、娃名或款别', [
 ['脸壳结构','type',['印妆','开眼']], ['瞳色','eye',[...new Set(dolls.map(doll => doll.eye))]]
]));
registerPanel('accessories', '配件及特殊设计', createOtherPanel('配件及特殊设计', [], '配件、适配大小、佩戴方式或特设', [
 ['类别','type',['配件','特殊设计']]
]));
registerPanel('skin', '特殊肤色', skins.panel);
standard.redraw();
special.redraw();
skins.redraw();
$('reset').onclick = () => {state = {}; drawPlan();};
$('close').onclick = () => $('zoom').close();
activate(location.hash === '#heads' ? 'hair' : 'bodies');
drawPlan();
