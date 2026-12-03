function createHeadPanel() {
 const panel = element('section', null, 'head-panel');
 panel.append(element('h2', '头部'));
 const groups = element('div', null, 'head-tabs');
 groups.setAttribute('role', 'group');
 groups.setAttribute('aria-label','头部类型');
 const contents = new Map();
 const switches = new Map();
 function selectGroup(id) {
  for (const [key, button] of switches) button.setAttribute('aria-pressed', String(key === id));
  for (const [key, view] of contents) view.hidden = key !== id;
 }
 const editor = element('a', '录入植发头', 'choose head-editor-link');
 editor.href = '/head-intake';
 editor.hidden = true;
 const toolbar = element('div', null, 'head-toolbar');
 toolbar.append(groups, editor);
 panel.append(toolbar);
 getHeadEditor().then(result => { editor.hidden = !result.canEdit; }).catch(() => {});
 for (const {id, label} of headKinds) {
  const switcher = button(label, () => selectGroup(id));
  switches.set(id, switcher);
  groups.append(switcher);
  const view = element('section', null, 'head-type');
  contents.set(id, view);
  panel.append(view);
  const catalog = headData[id];
  if (!catalog.rows.length) {
   view.append(element('p', headEmpty(id, catalog), 'filter-hint head-empty'));
   continue;
  }
  const form = element('form', null, 'head-filters');
  form.onsubmit = event => event.preventDefault();
  const search = element('input');
  search.type = 'search';
  search.placeholder = '例如短发、雪见或标签未定义';
  form.append(labelled('检索', search));
  let currentRows = catalog.rows;
  const choices = headFilterOptions(currentRows, id).map(({label, property, values}) => {
   const select = selectOptions(label, [['','不限'], ...values.map(value => [value, value])]);
   form.append(labelled(label, select));
   return [property, select];
  });
  const textInputs = headTextFilters.map(({key, label, placeholder}) => {
   const field = element('input');
   field.type = 'search';
   field.placeholder = placeholder;
   if (id === 'rooted' && key === 'front') field.setAttribute('aria-describedby', 'rooted-front-hint');
   form.append(labelled(label, field));
   return [key, field];
  });
  const dimension = dimensionPicker(render, {fixedMetric: 'head', title: '头围（cm）'});
  form.append(dimension.root);
  const reset = button('重置筛选', () => {
   form.reset();
   render();
  });
  if (id === 'rooted') {
   const hint = element('p', '植发头出厂状态多为齐刘海，附图为经过搭理效果，仅供参考。', 'filter-hint rooted-front-hint');
   hint.id = 'rooted-front-hint';
   const footer = element('div', null, 'head-filter-footer');
   footer.append(reset, hint);
   form.append(footer);
  } else {
   form.append(reset);
  }
  const count = element('p', '', 'sheet-count');
  count.setAttribute('aria-live', 'polite');
  const grid = element('div', null, 'head-grid');
  view.append(form, count, grid);

  function render() {
   const terms = queryTerms(search.value);
   const filters = choices.map(([key, select]) => [key, select.value]);
   const textQueries = Object.fromEntries(textInputs.map(([key, input]) => [key, input.value]));
   const {active, valid} = dimension.read();
   const rows = valid ? currentRows.filter(row =>
    headRowsMatch(row, terms) && headFiltersMatch(row, filters, textQueries)
    && matchesDimensions({metrics: {head: row.head}}, active)) : [];
   count.textContent = rows.length + ' 款';
   grid.replaceChildren();
   if (!rows.length) grid.append(element('p', '没有符合当前条件的款式。', 'empty'));
   rows.forEach(row => grid.append(headCard(row, id)));
  }

  form.oninput = render;
  render();
  if (id === 'rooted') {
   getSavedHeads().then(saved => {
    currentRows = mergeRootedHeads(saved);
    const updatedOptions = new Map(headFilterOptions(currentRows, id).map(({property,values}) => [property, values]));
    for (const [property, select] of choices) {
     const selected = select.value;
     select.replaceChildren(new Option('不限',''), ...updatedOptions.get(property).map(value => new Option(value,value)));
     select.value = updatedOptions.get(property).includes(selected) ? selected : '';
    }
    render();
   }).catch(() => {});
  }
 }
 selectGroup('rooted');
 return panel;
}

function headCard(row, kind) {
 const title = headTitle(row);
 const article = element('article', null, 'head-card');
 const photoUrl = headImageUrl(row);
 if (photoUrl) {
  const image = element('img');
  image.src = photoUrl;
  image.alt = '查看' + title + '实物大图';
  image.loading = 'lazy';
  const photo = button('', () => {
   $('big').src = image.src;
   $('big').alt = title + '实物图';
   $('desc').textContent = [title, row.series].filter(Boolean).join(' · ');
   $('zoom').showModal();
  });
  photo.className = 'photo head-photo';
  photo.append(image);
  article.append(photo);
 } else {
  article.append(element('span', '暂无实物图', 'head-photo head-no-photo'));
 }
 const content = element('section');
 content.append(element('h3', title), element('p', row.series || '企划未填', 'head-series'));
 if (!row.name) content.append(element('p', '原表款名未填', 'head-series'));
 const description = element('dl');
 for (const {label, value} of headFacts(row, kind)) {
  const line = element('div');
  line.append(element('dt', label), element('dd', value));
  description.append(line);
 }
 content.append(description);
 if (row.source) {
  const source = element('a', '查看来源', 'head-source');
  source.href = row.source;
  source.target = '_blank';
  source.rel = 'noopener noreferrer';
  content.append(source);
 }
 article.append(content);
 return article;
}
