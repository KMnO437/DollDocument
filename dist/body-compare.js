const compareColors = ['#356c55', '#66528b', '#9b515c', '#3e6c8c', '#806025'];
const bottles = [
 {label: '农夫山泉 550 mL', short: '550 mL', height: 22.8, width: 6.5, cap: 3.2},
 {label: '小农夫山泉 380 mL', short: '380 mL', height: 17.5, width: 5.5, cap: 3}
];
const comparisonReferences = [
 {id: '', label: '无', items: []},
 ...[10, 15, 20].map(height => ({id: String(height), label: height + ' cm 刻度尺',
  items: [{label: '刻度尺', short: '参照尺', height}]})),
 {id: 'bottle-large', label: bottles[0].label + '（22.8 cm）', items: [bottles[0]]},
 {id: 'bottle-small', label: bottles[1].label + '（17.5 cm）', items: [bottles[1]]},
 {id: 'both-bottles', label: '两款农夫山泉', items: bottles}
];

function compareHeight(body, key) {
 const value = measure(body, key);
 return Number.isFinite(value) && value > 0 ? value : undefined;
}

function drawBodyChart(canvas, records, heightKey, references) {
 const context = canvas.getContext('2d');
 const width = canvas.width;
 const height = canvas.height;
 const left = 62;
 const baseline = height - 36;
 const ordered = records.map(body => compareHeight(body, heightKey));
 const maxHeight = Math.max(...ordered.map(value => value ?? 0), ...references.map(item => item.height), 5);
 const tickStep = maxHeight > 30 ? 10 : 5;
 const top = Math.ceil(maxHeight / tickStep) * tickStep;
 const unit = (baseline - 34) / top;
 const count = records.length + references.length;
 const stride = (width - left - 18) / count;
 const center = index => left + (index + 0.5) * stride;

 context.clearRect(0, 0, width, height);
 context.font = '15px system-ui, sans-serif';
 context.textAlign = 'right';
 context.fillStyle = '#50655b';
 for (let value = 0; value <= top; value += tickStep) {
  const y = baseline - value * unit;
  context.strokeStyle = value === 0 ? '#a1b0a4' : '#dce3d9';
  context.beginPath();
  context.moveTo(left, y);
  context.lineTo(width - 18, y);
  context.stroke();
  context.fillText(value + ' cm', left - 8, y + 5);
 }

 context.textAlign = 'center';
 records.forEach((body, index) => {
  const bodyHeight = ordered[index];
  const x = center(index);
  context.fillStyle = compareColors[index];
  if (bodyHeight === undefined) {
   context.fillText('缺该口径', x, baseline - 12);
  } else {
   const y = baseline - bodyHeight * unit;
   drawBodyShape(context, body, x, y, baseline, unit, compareColors[index], heightKey);
   context.fillStyle = compareColors[index];
   context.fillText(bodyHeight + ' cm', x, y - 8);
  }
  context.fillText(String(index + 1), x, baseline + 22);
 });

 references.forEach((item, index) => {
  const x = center(records.length + index);
  const y = baseline - item.height * unit;
  if (item.cap) drawBottle(context, item, x, y, baseline, unit);
  else drawRuler(context, item.height, x, y, baseline, unit);
  context.fillStyle = '#504b46';
  context.fillText(item.height + ' cm', x, y - 8);
  context.fillText(item.short, x, baseline + 22);
 });
}

function drawRuler(context, height, x, y, bottom, unit) {
 context.fillStyle = '#e9d9a8';
 context.fillRect(x - 15, y, 30, bottom - y);
 context.strokeStyle = '#8e773f';
 context.lineWidth = 1;
 for (let step = 0; step <= height; step++) {
  const tick = bottom - step * unit;
  context.beginPath();
  context.moveTo(x - 15, tick);
  context.lineTo(x + (step % 5 ? -6 : 5), tick);
  context.stroke();
 }
}

function drawBottle(context, bottle, x, y, bottom, unit) {
 const cap = bottle.cap * unit / 2;
 const half = bottle.width * unit / 2;
 const capBottom = y + 1.75 * unit;
 const shoulder = y + (bottom - y) * 0.34;
 const corner = 0.45 * unit;
 context.lineWidth = 1.5;
 context.strokeStyle = '#76877d';
 context.fillStyle = '#dfe8e3';
 context.beginPath();
 context.moveTo(x - cap, capBottom);
 context.bezierCurveTo(x - cap, capBottom + 2 * unit, x - half, shoulder - 2 * unit, x - half, shoulder);
 context.lineTo(x - half, bottom - corner);
 context.quadraticCurveTo(x - half, bottom, x - half + corner, bottom);
 context.lineTo(x + half - corner, bottom);
 context.quadraticCurveTo(x + half, bottom, x + half, bottom - corner);
 context.lineTo(x + half, shoulder);
 context.bezierCurveTo(x + half, shoulder - 2 * unit, x + cap, capBottom + 2 * unit, x + cap, capBottom);
 context.closePath();
 context.fill();
 context.stroke();
 context.fillStyle = '#a95150';
 context.fillRect(x - cap, y, cap * 2, capBottom - y);
}

function drawBodyShape(context, body, x, y, bottom, unit, color, heightKey) {
 const {shoulder, chest, waist, hip} = body.metrics;
 const measurements = [shoulder, chest, waist, hip];
 context.strokeStyle = color;
 context.fillStyle = color + '36';
 context.lineWidth = 2;
 if (heightKey !== 'height' || body.special || !measurements.every(value => Number.isFinite(value) && value > 0)) {
  context.fillRect(x - 9, y, 18, bottom - y);
  context.strokeRect(x - 9, y, 18, bottom - y);
  return;
 }
 const height = bottom - y;
 const widths = [shoulder, chest / Math.PI, waist / Math.PI, hip / Math.PI].map(value => value * unit / 2);
 const levels = [0, 0.15, 0.30, 0.43].map(fraction => y + fraction * height);
 context.beginPath();
 context.moveTo(x - widths[0], levels[0]);
 for (let i = 1; i < levels.length; i++) context.lineTo(x - widths[i], levels[i]);
 for (let i = levels.length - 1; i >= 0; i--) context.lineTo(x + widths[i], levels[i]);
 context.closePath();
 context.fill();
 context.stroke();
 context.beginPath();
 context.moveTo(x, levels[3]);
 context.lineTo(x, bottom);
 context.stroke();
}

function buildComparePanel(toggle, selected) {
 const tray = element('section', null, 'compare-panel');
 tray.append(element('h2', '素体对比'));
 const status = element('p', '', 'filter-hint');
 status.setAttribute('aria-live', 'polite');
 const picks = element('div', null, 'compare-picks');
 const settings = element('div', null, 'compare-settings');
 const heights = selectOptions('图表身高口径', [['height','不含头'], ['heightWithHead','含头']]);
 const reference = selectOptions('高度参照物', comparisonReferences.map(({id, label}) => [id, label]));
 settings.append(labelled('身高口径', heights), labelled('参照物', reference));
 const chartArea = element('div', null, 'chart-scroll');
 chartArea.tabIndex = 0;
 chartArea.setAttribute('aria-label', '高度对比图');
 const canvas = element('canvas');
 canvas.width = 680;
 canvas.height = 365;
 canvas.setAttribute('role', 'img');
 chartArea.append(canvas);
 const diagramNote = element('p', '根据录入数据绘制的示意图，非官方图片。肩宽按原值，胸腰臀宽按围度 ÷ π 估算，纵向位置仅作示意。特体、含头身高及胸腰臀等数据不全的记录用高度条表示。', 'filter-hint');
 const referenceNote = element('p', '', 'filter-hint');
 const tableArea = element('div', null, 'comparison-scroll');
 tableArea.tabIndex = 0;
 tableArea.setAttribute('aria-label', '详细尺寸对比表');
 tray.append(status, picks, settings, chartArea, referenceNote, diagramNote, tableArea);
 heights.onchange = reference.onchange = render;

 function render() {
  const records = selected.map(id => bodyById.get(id));
  const references = comparisonReferences.find(option => option.id === reference.value).items;
  const showChart = records.length > 0 && records.length + references.length >= 2;
  status.textContent = !records.length ? '从素体数据、特体或特殊肤色里选一款开始对比。'
   : showChart ? '已选 ' + records.length + ' / 5 款素体' : '再选一款素体，或添加参照物。';
  picks.replaceChildren();
  records.forEach((body, index) => {
   const remove = button('移除', () => toggle(body.id));
   remove.setAttribute('aria-label', '移除' + bodyTitle(body));
   const pick = element('div', null, 'compare-pick');
   const identifier = element('span', String(index + 1), 'compare-id');
   identifier.style.backgroundColor = compareColors[index];
   pick.append(identifier, element('span', bodyTitle(body)), remove);
   picks.append(pick);
  });
  settings.hidden = !records.length;
  for (const area of [chartArea, diagramNote, tableArea, referenceNote]) area.hidden = !showChart;
  if (!showChart) return;
  const heightKey = heights.value;
  const legend = records.map(body => bodyTitle(body) + ' ' + (compareHeight(body, heightKey) ?? '未记录'));
  legend.push(...references.map(item => item.label + ' ' + item.height));
  canvas.setAttribute('aria-label', heights.selectedOptions[0].text + '身高对比（cm）：' + legend.join('，'));
  drawBodyChart(canvas, records, heightKey, references);
  referenceNote.textContent = references.filter(item => item.cap).map(item => item.label + ' · 高 ' + item.height + ' cm').join('　');

  const table = element('table');
  const header = element('tr');
  header.append(element('th', '尺寸项'));
  records.forEach(body => {
   const cell = element('th', bodyTitle(body));
   cell.scope = 'col';
   header.append(cell);
  });
  const head = element('thead');
  head.append(header);
  const rows = element('tbody');
  for (const [key, label] of bodyMetrics) {
   const row = element('tr');
   const title = element('th', key === 'legRatio' ? label : label + '（cm）');
   title.scope = 'row';
   row.append(title);
   records.forEach(body => row.append(element('td', measurementText(body, key))));
   rows.append(row);
  }
  table.append(head, rows);
  tableArea.replaceChildren(table);
 }
 render();
 return {tray, render};
}
