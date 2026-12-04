import {measure, type Body} from './catalog'

export const compareColors = ['#356c55', '#66528b', '#9b515c', '#3e6c8c', '#806025'];
type Reference = { label: string; short: string; height: number; cap?: number; width?: number };
const bottles = [
 {label: '农夫山泉 550 mL', short: '550 mL', height: 22.8, width: 6.5, cap: 3.2},
 {label: '小农夫山泉 380 mL', short: '380 mL', height: 17.5, width: 5.5, cap: 3}
];
export const comparisonReferences = [
 {id: '', label: '无', items: []},
 ...[10, 15, 20].map(height => ({id: String(height), label: height + ' cm 刻度尺',
  items: [{label: '刻度尺', short: '参照尺', height}]})),
 {id: 'bottle-large', label: bottles[0].label + '（22.8 cm）', items: [bottles[0]]},
 {id: 'bottle-small', label: bottles[1].label + '（17.5 cm）', items: [bottles[1]]},
 {id: 'both-bottles', label: '两款农夫山泉', items: bottles}
];

export function compareHeight(body: Body, key: string) {
 const value = measure(body, key);
 return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

export function drawBodyChart(canvas: HTMLCanvasElement, records: Body[], heightKey: string, references: Reference[]) {
 const context = canvas.getContext('2d');
 if (!context) return;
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
 const center = (index: number) => left + (index + 0.5) * stride;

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

function drawRuler(context: CanvasRenderingContext2D, height: number, x: number, y: number, bottom: number, unit: number) {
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

function drawBottle(context: CanvasRenderingContext2D, bottle: Reference, x: number, y: number, bottom: number, unit: number) {
 const cap = (bottle.cap ?? 0) * unit / 2;
 const half = (bottle.width ?? 0) * unit / 2;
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

function drawBodyShape(context: CanvasRenderingContext2D, body: Body, x: number, y: number, bottom: number, unit: number, color: string, heightKey: string) {
 const {shoulder, chest, waist, hip} = body.metrics;
 const measurements = [shoulder, chest, waist, hip];
 context.strokeStyle = color;
 context.fillStyle = color + '36';
 context.lineWidth = 2;
 if (heightKey !== 'height' || body.special || !measurements.every(value => typeof value === "number" && Number.isFinite(value) && value > 0)) {
  context.fillRect(x - 9, y, 18, bottom - y);
  context.strokeRect(x - 9, y, 18, bottom - y);
  return;
 }
 const height = bottom - y;
 const widths = [Number(shoulder), Number(chest) / Math.PI, Number(waist) / Math.PI, Number(hip) / Math.PI].map(value => value * unit / 2);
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
