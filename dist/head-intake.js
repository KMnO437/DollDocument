const picker = document.getElementById('head-picker');
const form = document.getElementById('intake-form');
const pasteBox = document.getElementById('photo-paste');
const fileInput = document.getElementById('photo-file');
const preview = document.getElementById('photo-preview');
const photoEmpty = document.getElementById('photo-empty');
const undoPhoto = document.getElementById('undo-photo');
const saveHead = document.getElementById('save-head');
const saveNext = document.getElementById('save-next');
const notice = document.getElementById('intake-status');
let heads = [];
let drafts = [];
let current;
let newId;
let pendingPhoto;
let pendingUrl;
let changingFields = false;
let busy = false;

function status(message, problem = false) {
 notice.textContent = message;
 notice.classList.toggle('intake-error', problem);
}

function setBusy(value) {
 busy = value;
 for (const control of [picker, fileInput, undoPhoto, pasteBox, saveHead, saveNext]) control.disabled = value;
}

function remainingDrafts() {
 const published = new Set(heads.map(row => row.id));
 return drafts.filter(row => !published.has(row.id));
}

function nextDraft() {
 const remaining = remainingDrafts().filter(row => row.id !== current?.id);
 return remaining.find(row => row.series === field('series').value.trim()) || remaining[0];
}

function optionGroup(title, rows) {
 const group = document.createElement('optgroup');
 group.label = title;
 group.append(...rows.map(row => new Option(
  row.series + ' · ' + (row.name || row.color?.join('、') || '款名待补')
  + (headImageUrl(row) ? '（已有图）' : '（待补图）'), row.id)));
 return group;
}

function renderPicker() {
 const currentValue = current?.id || '';
 const todo = remainingDrafts();
 picker.replaceChildren(new Option('新增一款', ''));
 if (todo.length) picker.append(optionGroup('表格已列出的款式', todo));
 if (heads.length) picker.append(optionGroup('图鉴中的款式', heads));
 picker.value = currentValue;
}

function field(key) {
 return form.elements.namedItem(key);
}

function updatePreview() {
 const url = pendingUrl || headImageUrl(current || {});
 if (url) preview.src = url;
 else preview.removeAttribute('src');
 preview.hidden = !url;
 photoEmpty.hidden = Boolean(url);
 undoPhoto.hidden = !pendingPhoto;
}

function resetPendingPhoto() {
 if (pendingUrl) URL.revokeObjectURL(pendingUrl);
 pendingPhoto = undefined;
 pendingUrl = undefined;
}

function selectRecord(id) {
 current = heads.find(row => row.id === id) ?? drafts.find(row => row.id === id);
 newId = current?.id || crypto.randomUUID();
 resetPendingPhoto();
 const data = current || {};
 for (const key of ['series','name','size','head','colorDetail','source']) field(key).value = data[key] ?? '';
 for (const key of ['color','front','back']) field(key).value = data[key]?.join('、') || '';
 field('headReference').value = data.headReference ? 'yes' : 'no';
 field('blankHead').value = data.blankHead === true ? 'yes' : data.blankHead === false ? 'no' : '';
 changingFields = false;
 picker.value = id;
 updatePreview();
 saveNext.hidden = !nextDraft();
}

async function encodePhoto(file) {
 const url = URL.createObjectURL(file);
 try {
  const image = new Image();
  image.src = url;
  await image.decode();
  const scale = Math.min(1, 1300 / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext('2d', {alpha:false});
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const encoded = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .88));
  if (!encoded || encoded.size > 2 * 1024 * 1024) throw new Error('图片无法缩小');
  return encoded;
 } finally {
  URL.revokeObjectURL(url);
 }
}

async function placePhoto(file) {
 if (!file || busy || form.hidden) return;
 setBusy(true);
 try {
  const photo = await encodePhoto(file);
  resetPendingPhoto();
  pendingPhoto = photo;
  pendingUrl = URL.createObjectURL(photo);
  updatePreview();
  status('图片已贴入，保存后会显示在图鉴。');
 } catch {
  status('无法读取这张图，请重新截屏或选择 JPG、PNG 图片。', true);
 } finally {
  setBusy(false);
 }
}

document.addEventListener('paste', event => {
 if (form.hidden) return;
 const transfer = event.clipboardData;
 const files = Array.from(transfer?.items || [])
  .filter(item => item.kind === 'file' && item.type.startsWith('image/'))
  .map(item => item.getAsFile()).filter(Boolean);
 const photo = files[0] || Array.from(transfer?.files || []).find(file => file.type.startsWith('image/'));
 if (photo) {
  event.preventDefault();
  if (busy) status('正在处理这一款，请稍等后再粘贴。');
  else placePhoto(photo);
 } else if (event.target === pasteBox) {
  event.preventDefault();
  status('剪贴板里没有可读取的图片，请复制图片后再粘贴。', true);
 }
});

pasteBox.addEventListener('input', () => {pasteBox.value = '';});
fileInput.addEventListener('change', () => {
 placePhoto(fileInput.files[0]);
 fileInput.value = '';
});
undoPhoto.addEventListener('click', () => {
 resetPendingPhoto();
 updatePreview();
 status('已撤销尚未保存的图片。');
});
picker.addEventListener('change', () => {
 if ((changingFields || pendingPhoto) && !confirm('切换款式会丢失本次未保存的修改。继续切换？')) {
  picker.value = current?.id || '';
  return;
 }
 selectRecord(picker.value);
 status('');
});
form.addEventListener('input', event => {
 if (event.target === pasteBox || event.target === fileInput) return;
 changingFields = true;
 if (event.target === field('head')) field('headReference').value = 'no';
});
window.addEventListener('beforeunload', event => {
 if (!changingFields && !pendingPhoto) return;
 event.preventDefault();
 event.returnValue = '';
});

form.addEventListener('submit', async event => {
 event.preventDefault();
 if (busy) return;
 const fields = new FormData(form);
 const recipient = event.submitter === saveNext ? nextDraft() : undefined;
 const head = fields.get('head');
 const blankHead = fields.get('blankHead');
 const record = {
  ...Object.fromEntries(fields),
  version:current?.version ?? 0,
  head:head ? Number(head) : null,
  headReference:fields.get('headReference') === 'yes',
  blankHead:blankHead === 'yes' ? true : blankHead === 'no' ? false : null
 };
 const body = new FormData();
 body.append('record', JSON.stringify(record));
 if (pendingPhoto) body.append('photo', pendingPhoto, 'photo.jpg');
 setBusy(true);
 status('正在保存…');
 try {
  const response = await fetch('/api/heads/' + newId, {
   method:'POST', headers:{'X-Doll-Edit':'1'}, body
  });
  const saved = await response.json();
  if (!response.ok) throw new Error(saved.message || '暂时无法保存，请重试。');
  const index = heads.findIndex(row => row.id === saved.id);
  if (index >= 0) heads[index] = {...heads[index], ...saved};
  else heads.push(saved);
  selectRecord(recipient?.id ?? saved.id);
  renderPicker();
  status('已保存「' + (saved.name || saved.series) + '」。' + (recipient ? '现在可以补下一款。' : '在头部图鉴中可以查到。'));
 } catch (failure) {
  status(failure.message || '暂时无法保存，请重试。', true);
 } finally {
  setBusy(false);
 }
});

async function startIntake() {
 try {
  const [access, saved] = await Promise.all([getHeadEditor(), getSavedHeads()]);
  if (!access.canEdit) throw new Error('请使用人偶档案的管理账号打开此页。');
  heads = mergeRootedHeads(saved);
  drafts = access.drafts;
  selectRecord(remainingDrafts()[0]?.id ?? '');
  renderPicker();
  form.hidden = false;
  setBusy(false);
 } catch (failure) {
  status(failure.message || '录入页暂时无法打开，请刷新重试。', true);
 }
}

startIntake();
