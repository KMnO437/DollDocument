<script setup lang="ts">
import {computed,nextTick,onMounted,ref,watch} from 'vue'
import {api, emptyPicks, type Part, type Picks, type Plan, type User} from './api'
import {asBody,bodyTitle,headTitle} from './catalog'
import {importLegacy,pickFields,readLocal,writeLocal} from './draft'
import BodyCatalog from './BodyCatalog.vue'
import ComparePanel from './ComparePanel.vue'
import VisualCatalog from './VisualCatalog.vue'

const tabs=[['body','素体数据'],['special','特体'],['compare','素体对比'],['head','头部'],['face','面妆'],['skin','特殊肤色']] as const
const tab=ref<typeof tabs[number][0]>(location.hash==='#heads'?'head':'body')
const parts=ref<Part[]>([]), user=ref<User|null>(null), plans=ref<Plan[]>([])
const loading=ref(true), catalogError=ref(''), busy=ref(false), accountError=ref(''), notice=ref(''), localError=ref('')
const byId=computed(()=>new Map(parts.value.map(part=>[part.id,part])))
const rawComparison:unknown=readLocal('doll-comparison-v2',null)
const comparison=ref<string[]>(Array.isArray(rawComparison)?rawComparison.filter(id=>typeof id==='string').slice(0,5):[])
const comparisonParts=computed(()=>comparison.value.flatMap(id=>{const part=byId.value.get(id);return part?[part]:[]}))
const draftKey='doll-draft-v2', oldKey='bjd-whole-doll-v1'
const rawDraft=readLocal<{picks?:unknown; name?:string}|null>(draftKey,null)
const draft=ref(pickFields(rawDraft?.picks)), draftName=ref(typeof rawDraft?.name==='string'?rawDraft.name:'')
const editing=ref<Plan|null>(null)
const picks=computed(()=>editing.value ?? draft.value)
const name=computed({get:()=>editing.value?.name ?? draftName.value,set:(value:string)=>{if(editing.value) editing.value.name=value;else draftName.value=value}})
const body=computed(()=>byId.value.get(picks.value.body??'')), head=computed(()=>byId.value.get(picks.value.head??'')), face=computed(()=>byId.value.get(picks.value.face??''))
const eyes=computed(()=>face.value?.details.type==='开眼' ? parts.value.filter(p=>p.kind==='face' && p.series===face.value?.series && p.details.type==='开眼' && p.details.eye && p.details.eye!=='未记录') : [])
const missing=computed(()=>Object.values(pickFields(picks.value)).filter(id=>id && !byId.value.has(id)))
const username=ref(''),password=ref('')
const oldText=ref(''),preview=ref<ReturnType<typeof importLegacy>|null>(null),legacyError=ref('')
const zoomed=ref<Part|null>(null),dialog=ref<HTMLDialogElement>()
const bodyKind=(part:Part)=>part.kind==='body'||part.kind==='special'||part.kind==='skin'
function title(part:Part) {return bodyKind(part)?bodyTitle(asBody(part)):part.kind==='face'?part.name:headTitle(part)}
watch([draft,draftName],()=>{localError.value=writeLocal(draftKey,{picks:draft.value,name:draftName.value})?'':'浏览器无法写入本地草稿，关闭页面后可能丢失。'},{deep:true})
watch(oldText,()=>{preview.value=null;legacyError.value=''},{flush:'sync'})
async function loadCatalog() {
  loading.value=true;catalogError.value=''
  try {
    parts.value=await api.catalog()
    if (rawComparison===null) {
      const old=readLocal<unknown>('bjd-body-comparison-v1',[])
      if (Array.isArray(old)) {
        const unknown: string[]=[]
        comparison.value=[...new Set(old.slice(0,5).flatMap(key=>{
          const options=parts.value.filter(part=>bodyKind(part)&&part.legacy_keys.includes(key))
          if(options.length===1) return [options[0].id]
          unknown.push(String(key));return []
        }))]
        if (unknown.length) localError.value='旧版对比中没有唯一映射：'+unknown.join('、')
      }
    }
    comparison.value=comparison.value.filter(id=>{const part=byId.value.get(id);return part && bodyKind(part)})
    writeLocal('doll-comparison-v2',comparison.value)
  } catch(error) {catalogError.value='无法读取图鉴。'+message(error)}
  finally {loading.value=false}
}
function message(error:unknown) {return error instanceof Error?error.message:'请求失败，请重试。'}
async function action(task:()=>Promise<void>) {
  if(busy.value) return
  busy.value=true;accountError.value='';notice.value=''
  try {await task()} catch(error) {accountError.value=message(error)} finally {busy.value=false}
}
onMounted(()=>{void loadCatalog();void action(async()=>{user.value=await api.me();if(user.value)plans.value=await api.plans()})})
function toggle(id:string) {
  if(comparison.value.includes(id)) comparison.value=comparison.value.filter(key=>key!==id)
  else if(comparison.value.length<5) comparison.value=[...comparison.value,id]
  writeLocal('doll-comparison-v2',comparison.value)
}
function select(part:Part) {
  if(bodyKind(part)) picks.value.body=part.id
  else if(part.kind==='face'){picks.value.face=part.id;picks.value.eye=null}
  else picks.value.head=part.id
  notice.value='已选用：'+title(part)+'（未写入服务器）'
}
async function zoom(part:Part) {zoomed.value=part;await nextTick();if(!dialog.value?.open)dialog.value?.showModal()}
function clear() {
  if (!window.confirm('清空当前搭配部件？')) return
  if(editing.value) Object.assign(editing.value,emptyPicks())
  else draft.value=emptyPicks()
  notice.value='已清空当前搭配部件。'
}
function parseLegacy() {
  try{preview.value=importLegacy(oldText.value,parts.value);legacyError.value=''}
  catch(error){preview.value=null;legacyError.value=error instanceof SyntaxError?'无法解析旧版草稿 JSON。':message(error)}
}
function loadLegacy() {
  try {oldText.value=localStorage.getItem(oldKey)??'';if(oldText.value)parseLegacy();else legacyError.value='当前站点未找到旧版草稿，可从旧站导出后粘贴。'}
  catch{legacyError.value='无法读取浏览器存储。'}
}
function applyLegacy() {
  if(!preview.value || !window.confirm('用预览中的可迁移部件替换本地草稿？旧站草稿不会被删除。'))return
  draft.value=preview.value.picks;draftName.value='';editing.value=null;preview.value=null;notice.value='已导入本地草稿。'
}
function login() {void action(async()=>{user.value=await api.login(username.value,password.value);password.value='';plans.value=await api.plans()})}
function leave() {void action(async()=>{await api.logout();user.value=null;plans.value=[];editing.value=null;password.value=''})}
function refresh() {void action(async()=>{plans.value=await api.plans()})}
function editPlan(plan:Plan) {editing.value={...plan};notice.value='正在编辑已存方案，修改仅在点击保存后生效。'}
function stopEdit() {editing.value=null;notice.value='已返回浏览器本地草稿。'}
function save() {
  void action(async()=>{
    const id=editing.value?.id??null
    const plan=await api.save(id,name.value.trim(),pickFields(picks.value))
    plans.value=[plan,...plans.value.filter(p=>p.id!==plan.id)]
    if(id && editing.value?.id===id) editing.value={...plan}
    notice.value='已保存「'+plan.name+'」。'
  })
}
function remove(plan:Plan) {
  if(!window.confirm('删除「'+plan.name+'」？'))return
  void action(async()=>{await api.remove(plan.id);plans.value=plans.value.filter(p=>p.id!==plan.id);if(editing.value?.id===plan.id)editing.value=null;notice.value='方案已删除。'})
}
</script>
<template>
  <header><strong>人偶档案DollDocument</strong><small>BJD BLIND BOX WIKI</small><a v-if="user?.is_staff" href="/admin/">图鉴管理</a></header>
  <main>
    <h1>素体查询与搭配</h1><p>按尺寸找素体，比较体型，再选部件搭配。</p>
    <nav aria-label="工作表查询"><button v-for="[key,label] in tabs" :key="key" :aria-pressed="tab===key" @click="tab=key">{{label}}{{key==='compare'&&comparison.length?'（'+comparison.length+'）':''}}</button></nav>
    <div class="workspace"><section class="panel" aria-label="图鉴">
      <p v-if="loading" role="status">正在读取图鉴…</p>
      <p v-else-if="catalogError" class="error" role="alert">{{catalogError}} <button @click="loadCatalog">重试</button></p>
      <template v-else>
        <BodyCatalog v-if="tab==='body'||tab==='special'||tab==='skin'" :key="tab" :kind="tab" :parts="parts" :comparison="comparison" @select="select" @toggle="toggle" @compare="tab='compare'" @zoom="zoom"/>
        <ComparePanel v-else-if="tab==='compare'" :parts="comparisonParts" @remove="toggle"/>
        <VisualCatalog v-else :key="tab" :tab="tab" :parts="parts" @select="select" @zoom="zoom"/>
      </template>
    </section><aside aria-labelledby="plans-heading">
      <h2 id="plans-heading">我的搭配</h2><h3>{{editing?'编辑方案':'我的整娃方案 · 本地草稿'}}</h3>
      <img v-if="face?.image_url" class="draft-photo" :src="face.image_url" :alt="face.name+'原装脸壳'">
      <dl>
        <div><dt>素体</dt><dd>{{body?title(body):'待选择'}} <button v-if="picks.body" @click="picks.body=null" aria-label="移除素体">×</button></dd></div>
        <div><dt>素体肤色</dt><dd>{{body?body.details.skin||'未记录':'待选择'}}</dd></div>
        <div><dt>头部</dt><dd>{{head?title(head):'待选择'}} <button v-if="picks.head" @click="picks.head=null" aria-label="移除头部">×</button></dd></div>
        <div v-if="head"><dt>前发 / 后发</dt><dd>{{[head.details.front?.join('、'),head.details.back?.join('、')].filter(Boolean).join(' / ')||'暂无记录'}}</dd></div>
        <div><dt>脸壳</dt><dd>{{face?face.name+' · '+face.details.type:'待选择'}} <button v-if="picks.face" @click="picks.face=picks.eye=null" aria-label="移除脸壳">×</button></dd></div>
        <div><dt>眼部</dt><dd>{{!face?'待选择脸壳':face.details.type==='印妆'?(face.details.eye||'未记录')+' · 随脸壳固定':'可选同系列眼片'}}</dd></div>
      </dl>
      <label v-if="eyes.length">同系列眼片<select v-model="picks.eye"><option :value="null">选择眼片</option><option v-for="item in eyes" :key="item.id" :value="item.id">{{item.name}} · {{item.details.eye}}</option></select></label>
      <p v-if="body&&face&&body.series!==face.series" class="muted">素体和脸壳来自不同企划，接口适配待确认。</p>
      <p v-if="head&&(body||face)" class="muted">头部、素体与脸壳接口适配需自行确认。</p>
      <p v-if="localError" class="error" role="status">{{localError}}</p>
      <p v-if="missing.length&&!loading&&!catalogError" class="error" role="alert">有 {{missing.length}} 个部件不在图鉴，请移除对应选择后再保存。</p>
      <div class="actions"><button @click="clear">清空方案</button><button v-if="editing" :disabled="busy" @click="stopEdit">返回本地草稿</button></div>
      <form v-if="user" @submit.prevent="save">
        <label>方案名称<input v-model="name" maxlength="100" required :readonly="busy"></label>
        <button :disabled="busy||!name.trim()||loading||!!catalogError||!!missing.length">{{editing?'保存修改':'保存为新方案'}}</button>
      </form>
      <p v-if="notice" class="notice" role="status">{{notice}}</p><p v-if="accountError" class="error" role="alert">{{accountError}}</p>
      <template v-if="user">
        <div class="actions"><span>已登录：{{user.username}}</span><button :disabled="busy" @click="leave">退出</button></div>
        <h3>已保存的方案</h3><button :disabled="busy" @click="refresh">刷新列表</button>
        <p v-if="!plans.length">暂无已保存方案。</p>
        <ul class="plans"><li v-for="plan in plans" :key="plan.id"><strong>{{plan.name}}</strong><div class="actions"><button :disabled="busy || loading" @click="editPlan(plan)">查看 / 编辑</button><button :disabled="busy" @click="remove(plan)">删除</button></div></li></ul>
      </template>
      <form v-else @submit.prevent="login">
        <h3>登录后保存</h3><p class="muted">账号由站点管理员创建。</p>
        <label>用户名<input v-model="username" autocomplete="username" required></label>
        <label>密码<input v-model="password" type="password" autocomplete="current-password" required></label>
        <button :disabled="busy">登录</button>
      </form>
      <details v-if="!editing"><summary>导入旧版草稿</summary>
        <p class="muted">同域名可从本浏览器读取。换域名后，请在旧站导出 JSON 后粘贴；导入不会自动写入服务器。</p>
        <button :disabled="loading||!!catalogError" @click="loadLegacy">读取当前站点旧草稿</button>
        <label>旧版草稿 JSON<textarea v-model="oldText" maxlength="50000" rows="4"></textarea></label>
        <button :disabled="loading||!!catalogError||!oldText.trim()" @click="parseLegacy">检查 JSON</button>
        <p v-if="legacyError" class="error" role="alert">{{legacyError}}</p>
        <div v-if="preview"><p>可迁移：{{Object.values(preview.picks).flatMap(id=>{const part=byId.get(id??'');return part?[title(part)]:[]}).join('、')||'无'}}</p>
          <ul v-if="preview.issues.length"><li v-for="issue in preview.issues" :key="issue">{{issue}}</li></ul>
          <button :disabled="!Object.values(preview.picks).some(Boolean)" @click="applyLegacy">导入可迁移部件</button>
        </div>
      </details>
    </aside></div>
    <dialog ref="dialog" aria-label="图片预览"><button @click="dialog?.close()">关闭</button><template v-if="zoomed"><img v-if="zoomed.image_url" :src="zoomed.image_url" :alt="title(zoomed)+'实物图'"><p>{{[title(zoomed),zoomed.series,zoomed.details.type,zoomed.details.eye?zoomed.details.eye+'瞳':''].filter(Boolean).join(' · ')}}</p></template></dialog>
  </main>
</template>
