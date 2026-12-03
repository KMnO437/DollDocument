const headKinds = [
 {id: 'rooted', label: '植发头'},
 {id: 'sculpted', label: '建模头'}
];
const headTextFilters = [
 {key:'color', label:'发色', placeholder:'例如 蓝、棕色或浅紫'},
 {key:'front', label:'前发发型', placeholder:'例如 刘海或三七分'},
 {key:'back', label:'后发发型', placeholder:'例如 短发或罗马卷'}
];
const headSearchFields = [...headTextFilters.map(({key}) => key), 'head', 'size'];

function headAttribute(row, key) {
 const value = row[key];
 if (key === 'blankHead') return value === true ? ['是'] : value === false ? ['否'] : [];
 return Array.isArray(value) ? value : value == null ? [] : [String(value)];
}

function headFilterOptions(rows, kind) {
 const filters = [{
  property:'size', label:'大小',
  values:[...new Set(rows.flatMap(row => headAttribute(row, 'size')))]
 }];
 if (kind === 'rooted') filters.push({property:'blankHead', label:'是否有空白植发头', values:['是','否']});
 return filters;
}

function headFiltersMatch(row, selections, textQueries = {}) {
 return selections.every(([key, value]) => !value || headAttribute(row, key).includes(value))
  && headTextFilters.every(({key}) => {
   const terms = String(textQueries[key] || '').normalize('NFKC').toLowerCase().split(/[\s、,;\/]+/).filter(Boolean);
   if (!terms.length) return true;
   const values = headAttribute(row, key);
   const text = (key === 'color' ? [...values, row.colorDetail] : values).join(' ').normalize('NFKC').toLowerCase();
   return terms.every(term => text.includes(term));
  });
}

function headTitle(row) {
 return row.name || [row.color.join('、'), row.back.join('、') || row.front.join('、')].filter(Boolean).join(' · ') || row.series;
}

function headRowsMatch(row, terms) {
 const text = [row.name, row.series, row.colorDetail, ...headSearchFields.flatMap(key => headAttribute(row, key))]
  .join(' ').normalize('NFKC').toLowerCase();
 return terms.every(term => text.includes(term));
}

function headFacts(row, kind) {
 return [
  {label:'发色', value: [row.color.join('、'), row.colorDetail].filter(Boolean).join(' · ')},
  {label:'前发', value:row.front.join('、')},
  {label:'后发', value:row.back.join('、')},
  {label:'规格', value:[row.size, row.head == null ? '' : row.head + ' cm' + (row.headReference ? '（系列参考）' : '')].filter(Boolean).join(' · ')},
  {label:'空白植发头', value:kind === 'rooted' ? headAttribute(row, 'blankHead')[0] || '待确认' : ''}
 ].filter(fact => fact.value);
}

function headEmpty(kind, catalog) {
 const type = headKinds.find(value => value.id === kind);
 return '「' + type.label + '」已列出 ' + catalog.projectCount + ' 个企划，款式资料与实物图待录入。';
}

if (typeof module !== 'undefined') module.exports = {headKinds, headTextFilters, headFilterOptions, headFiltersMatch, headTitle, headRowsMatch, headFacts, headEmpty};
