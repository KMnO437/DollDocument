const photoLimit = 2 * 1024 * 1024;
const requestLimit = photoLimit + 32 * 1024;
const idPattern = /^[a-z0-9-]{1,64}$/;
const columns = 'id, details, image_key, version';

function canEdit(request, env) {
  const email = request.headers.get('oai-authenticated-user-email')?.trim().toLowerCase();
  const owner = env.DOLLDOCUMENT_EDITOR_EMAIL?.trim().toLowerCase();
  return Boolean(owner && email === owner && request.headers.get('oai-authenticated-user-id'));
}

function json(value, status = 200) {
  return Response.json(value, {status, headers:{'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff'}});
}

function error(message, status) {
  return json({message}, status);
}

function asset(path, method) {
  const item = Object.hasOwn(assets, path) ? assets[path] : null;
  if (!item) return error('页面不存在。', 404);
  const body = item.binary ? Uint8Array.from(atob(item.body), character => character.charCodeAt(0)) : item.body;
  return new Response(method === 'HEAD' ? null : body, {headers:{
    'Content-Type':item.type,
    'Cache-Control':item.binary ? 'private, max-age=86400' : 'no-cache',
    'X-Content-Type-Options':'nosniff'
  }});
}

function readRow(db, id) {
  return db.prepare('SELECT ' + columns + ' FROM rooted_heads WHERE id = ?').bind(id).first();
}

function asRecord(row) {
  return {
    ...JSON.parse(row.details),
    id:row.id,
    version:row.version,
    imageUrl:row.image_key ? '/api/heads/' + row.id + '/image?v=' + row.version : null
  };
}

function textField(value, limit) {
  return typeof value === 'string' ? value.trim().slice(0, limit) : '';
}

function tags(value) {
  const items = textField(value, 160).split(/[、\/，,\n]+/).map(item => item.trim()).filter(Boolean);
  return [...new Set(items)];
}

function sourceUrl(value) {
  const text = textField(value, 2048);
  if (!text) return '';
  const url = new URL(text);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('Invalid source URL');
  return url.href;
}

async function readForm(request) {
  if (!request.body || Number(request.headers.get('Content-Length')) > requestLimit) throw new Error('Request too large');
  const chunks = [];
  let size = 0;
  for await (const chunk of request.body) {
    size += chunk.byteLength;
    if (size > requestLimit) throw new Error('Request too large');
    chunks.push(chunk);
  }
  return new Response(new Blob(chunks), {
    headers:{'Content-Type':request.headers.get('Content-Type') || ''}
  }).formData();
}

async function readPhoto(file) {
  if (file === null) return null;
  if (typeof file === 'string' || file.type !== 'image/jpeg' || file.size < 4 || file.size > photoLimit) {
    throw new Error('Invalid image');
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes[0] !== 255 || bytes[1] !== 216 || bytes.at(-2) !== 255 || bytes.at(-1) !== 217) {
    throw new Error('Invalid JPEG');
  }
  return bytes;
}

async function save(request, env, id) {
  const form = await readForm(request).catch(() => null);
  if (!form) return error('无法读取提交内容。图片须小于 2 MB。', 400);
  const input = form.get('record');
  let fields, photo;
  try {
    fields = JSON.parse(input);
    photo = await readPhoto(form.get('photo'));
  } catch {
    return error('录入内容或图片格式有误，请重新粘贴图片。', 400);
  }
  if (!fields || !Number.isSafeInteger(fields.version) || fields.version < 0) {
    return error('请刷新录入页，再重新编辑这一款。', 400);
  }
  const version = fields.version;
  const current = await readRow(env.DB, id);
  if ((current?.version ?? 0) !== version) return error('这款已在另一处更新，请刷新后再保存。', 409);
  const series = textField(fields.series, 100);
  const name = textField(fields.name, 100);
  if (!series) return error('请填写企划名称。', 400);
  const head = fields.head;
  if (head !== null && (typeof head !== 'number' || !Number.isFinite(head) || head <= 0 || head > 100)) {
    return error('头围请填写 0 到 100 cm 之间的正数。', 400);
  }
  let source;
  try { source = sourceUrl(fields.source); }
  catch { return error('来源请填写以 http 或 https 开头的网页链接。', 400); }

  const existingDetails = current ? JSON.parse(current.details) : {};
  const blankHead = Object.hasOwn(fields, 'blankHead') ? fields.blankHead : existingDetails.blankHead;
  const details = {
    ...existingDetails,
    series, name:name || null, size:textField(fields.size,40) || null, head,
    headReference:head !== null && fields.headReference === true,
    color:tags(fields.color), front:tags(fields.front), back:tags(fields.back),
    colorDetail:textField(fields.colorDetail,80) || null,
    blankHead:[true,false].includes(blankHead) ? blankHead : null,
    source:source || null
  };
  if (!name && !photo && !current && !details.color.length && !details.front.length && !details.back.length) {
    return error('请补充娃名、发型或图片中的至少一项。', 400);
  }
  let imageKey = current?.image_key ?? null;
  if (photo) {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', photo));
    const hex = Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('');
    imageKey = 'rooted/' + id + '/' + hex + '.jpg';
    await env.BUCKET.put(imageKey, photo, {httpMetadata:{contentType:'image/jpeg'}});
  }

  const row = await env.DB.prepare(`
    INSERT INTO rooted_heads (id, details, image_key, version, updated_at)
    VALUES (?, ?, ?, 1, ?)
    ON CONFLICT(id) DO UPDATE SET details = excluded.details, image_key = excluded.image_key,
      version = rooted_heads.version + 1, updated_at = excluded.updated_at
    WHERE rooted_heads.version = ?
    RETURNING id, details, image_key, version
  `).bind(id, JSON.stringify(details), imageKey, new Date().toISOString(), version).first();
  if (!row) return error('这款已在另一处更新，请刷新后再保存。', 409);
  return json(asRecord(row));
}

async function route(request, env) {
  const path = new URL(request.url).pathname;
  const method = request.method;
  if (path === '/head-intake' || path === '/head-intake.html') {
    if (!canEdit(request, env)) return error('请使用人偶档案的管理账号登录。', 403);
    if (method === 'GET' || method === 'HEAD') return asset('/head-intake.html', method);
    return error('此入口只支持打开录入页。', 405);
  }
  if (path === '/api/head-editor' && method === 'GET') {
    return json(canEdit(request, env) ? {canEdit:true, drafts:rootedDrafts} : {canEdit:false});
  }
  if (path === '/api/heads' && method === 'GET') {
    const {results} = await env.DB.prepare('SELECT ' + columns + ' FROM rooted_heads ORDER BY updated_at DESC, id').all();
    return json({rows:results.map(asRecord)});
  }
  const parts = path.match(/^\/api\/heads\/([^/]+)(\/image)?$/);
  if (parts && idPattern.test(parts[1])) {
    const [, id, imagePath] = parts;
    if (imagePath && method === 'GET') {
      const row = await readRow(env.DB, id);
      const object = row?.image_key ? await env.BUCKET.get(row.image_key) : null;
      if (!object) return error('图片不存在。', 404);
      return new Response(object.body, {headers:{
        'Content-Type':'image/jpeg', 'Cache-Control':'private, max-age=3600', 'X-Content-Type-Options':'nosniff'
      }});
    }
    if (!imagePath && method === 'POST') {
      if (!canEdit(request, env) || request.headers.get('x-doll-edit') !== '1') return error('没有录入权限。', 403);
      return save(request, env, id);
    }
  }
  if (method !== 'GET' && method !== 'HEAD') return error('该地址不支持此操作。', 405);
  return asset(path === '/' ? '/index.html' : path, method);
}

export default {
  async fetch(request, env) {
    try { return await route(request, env); }
    catch (failure) {
      console.error('DollDocument intake:', failure?.message);
      return error('数据暂时无法读取或保存，请稍后重试。', 503);
    }
  }
};
