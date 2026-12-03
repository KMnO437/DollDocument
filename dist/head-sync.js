async function getSavedHeads() {
 const response = await fetch('/api/heads', {cache:'no-store'});
 if (!response.ok) throw new Error('无法读取已录入的款式。');
 return (await response.json()).rows;
}

function mergeRootedHeads(saved) {
 const originals = headData.rooted.rows;
 const byId = new Map(originals.map(row => [row.id, row]));
 for (const row of saved) byId.set(row.id, {...byId.get(row.id), ...row});
 return [...byId.values()];
}

function headImageUrl(row) {
 return row.imageUrl || (row.image ? '/head-images/' + row.image : '');
}

async function getHeadEditor() {
 const response = await fetch('/api/head-editor', {cache:'no-store'});
 if (!response.ok) throw new Error('无法读取录入权限。');
 return response.json();
}
