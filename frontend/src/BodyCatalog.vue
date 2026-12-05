<script setup lang="ts">
import {computed, ref, watch} from 'vue'
import DimensionFilters from './DimensionFilters.vue'
import {asBody, bodyMetrics, bodyTitle, matchBody, measure, measurementText, matchesDimensions, queryTerms, unknown, type Condition} from './catalog'
import type {Part} from './api'
const props = defineProps<{parts: Part[]; kind: 'body'|'special'|'skin'; comparison: number[]}>()
const emit = defineEmits<{select:[Part]; toggle:[number]; compare:[]; zoom:[Part]}>()
const query = ref(''), size = ref(''), mechanism = ref(''), extra = ref('')
const conditions = ref<Condition[]>([]), valid = ref(true), limit = ref(24)
const terms = computed(() => queryTerms(query.value))
const records = computed(() => props.parts.filter(row => row.kind === props.kind).map(asBody))
const skins = computed(() => props.parts.filter(row => row.kind === 'skin').map(asBody))
const available = computed(() => props.kind === 'body' && (terms.value.length || extra.value) ? [...records.value, ...skins.value] : records.value)
const values = (items: (string|undefined)[]) => [...new Set(items.map(value => value || unknown))].sort((a,b) => a.localeCompare(b, 'zh-CN'))
const extras = computed(() => props.kind === 'special' ? values(records.value.map(p => p.special)) : values(skins.value.map(p => p.skin)))
const matches = computed(() => {
  if (!valid.value) return []
  const found = available.value.filter(p => (!size.value || (p.size || unknown) === size.value) &&
    (!mechanism.value || (p.mechanism || unknown) === mechanism.value) &&
    (!extra.value || ((props.kind === 'special' ? p.special : p.skin) || unknown) === extra.value) && matchesDimensions(p,conditions.value))
    .map(body => ({body, match:matchBody(body,terms.value)}))
  return [...found.filter(row=>row.match==='direct'), ...found.filter(row=>row.match==='related')]
})
watch(matches, () => limit.value = 24)
const title = computed(() => ({body:'素体数据',special:'特体',skin:'特殊肤色'}[props.kind]))
function dimensions(value: Condition[], ok: boolean) {conditions.value = value; valid.value = ok}
</script>
<template>
  <h2>{{title}}</h2>
  <div class="filters">
    <label>检索<input v-model="query" type="search" :placeholder="{body:'如小町茶屋、萌菟体、浅烧',special:'如鸟、羽翼体、四足',skin:'如浅烧、棕皮、超白肌'}[kind]"></label>
    <label>大小<select v-model="size"><option value="">不限</option><option v-for="value in values(records.map(p=>p.size))" :key="value">{{value}}</option></select></label>
    <label>关节类型<select v-model="mechanism"><option value="">不限</option><option v-for="value in ['BJD','MJD',unknown]" :key="value">{{value}}</option></select></label>
    <label>{{kind==='special'?'特体':'肤色'}}<select v-model="extra"><option value="">不限</option><option v-for="value in extras" :key="value">{{value}}</option></select></label>
  </div>
  <DimensionFilters :ratio-available="available.some(row=>measure(row,'legRatio')!=null)" @change="dimensions"/>
  <div class="actions"><p role="status">{{matches.length}} 条查询结果</p><button @click="emit('compare')">查看对比（{{comparison.length}} / 5）</button><span v-if="comparison.length===5">对比已选满，移除一项后可继续添加。</span></div>
  <p v-if="!matches.length" class="empty">没有符合当前条件的记录。</p>
  <div class="cards">
    <article v-for="{body,match} in matches.slice(0,limit)" :key="body.id">
      <button v-if="body.image_url" class="photo" @click="emit('zoom',body)"><img :src="body.image_url" :alt="'查看'+bodyTitle(body)+'原图'" loading="lazy"></button>
      <h3>{{bodyTitle(body)}}</h3><p class="muted">{{[body.size,body.mechanism || '关节类型未记录',body.gender,body.special,body.skin].filter(Boolean).join(' · ')}}</p>
      <p v-if="match==='related'">{{kind==='special'?'特体相关匹配':'肤色相关匹配'}}</p>
      <p v-if="body.skin" class="muted">{{body.series}} · 尺寸为旧表参考</p>
       <p v-if="body.source_project" class="muted">来源：{{[body.source_project.brand?.name,body.source_project.name].filter(Boolean).join(' · ')}}</p>
      <dl class="quick"><template v-for="[key,label] in [[body.metrics.height!=null?'height':'heightWithHead',body.metrics.height!=null?'不含头身高':'含头身高'],['shoulder','肩宽'],['chest','胸围']]" :key="key"><div v-if="measure(body,key)!=null"><dt>{{label}}</dt><dd>{{measurementText(body,key)}} cm</dd></div></template></dl>
      <details><summary>完整数据</summary><dl><template v-for="[key,label] in bodyMetrics" :key="key"><div v-if="measure(body,key)!=null"><dt>{{label}}</dt><dd>{{measurementText(body,key)}} {{key==='legRatio'?'':'cm'}}</dd></div></template></dl>
        <p v-if="!Object.keys(body.metrics).length">原表暂无尺寸记录。</p>
        <template v-for="[label,value] in [['可替换配件',body.parts],['特殊材质',body.material],['可插头',body.head],['备注',body.note]]" :key="label"><p v-if="value!=null">{{label}} · {{value}}</p></template>
      </details>
      <div class="actions"><button @click="emit('select',body)">选用此素体</button><button :aria-pressed="comparison.includes(body.id)" :disabled="comparison.length>=5 && !comparison.includes(body.id)" @click="emit('toggle',body.id)">{{comparison.includes(body.id)?'已加入对比':'加入对比'}}</button></div>
    </article>
  </div>
  <button v-if="limit<matches.length" @click="limit+=24">显示更多（还剩 {{matches.length-limit}} 条）</button>
</template>
