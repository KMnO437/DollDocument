<script setup lang="ts">
import {computed, ref} from 'vue'
import type { Part } from './api'
import DimensionFilters from './DimensionFilters.vue'
import {headAttribute, headFacts, headFiltersMatch, headKinds, headRowsMatch, headTextFilters, headTitle, matchesDimensions, normalizeSearch, queryTerms, type Condition} from './catalog'
const props = defineProps<{parts:Part[]; tab:'face'|'head'}>()
const emit = defineEmits<{select:[Part]; zoom:[Part]}>()
const kind = ref<'rooted'|'sculpted'>('rooted')
const query=ref(''), size=ref(''), blank=ref(''), faceType=ref(''), eye=ref('')
const hair=ref<Record<string,string>>({}), conditions=ref<Condition[]>([]), valid=ref(true), resetKey=ref(0)
const records=computed(()=>props.parts.filter(p=>p.kind===(props.tab==='face'?'face':kind.value)))
const uniques=(items:string[])=>[...new Set(items.filter(Boolean))]
const matches=computed(()=> {
  const terms=queryTerms(query.value)
  if (props.tab==='face') return records.value.filter(p=>(!faceType.value || p.details.type===faceType.value) &&
    (!eye.value || p.details.eye===eye.value) && terms.every(t=>normalizeSearch([p.name,p.series,p.details.type,p.details.eye,p.details.note].join(' ')).includes(t)))
  return valid.value ? records.value.filter(p=>headRowsMatch(p,terms) &&
    headFiltersMatch(p,[['size',size.value],['blankHead',blank.value]],hair.value) && matchesDimensions({metrics:{head:p.details.head}},conditions.value)) : []
})
function reset() {query.value=size.value=blank.value=faceType.value=eye.value='';hair.value={};conditions.value=[];valid.value=true;resetKey.value++}
function change(values: Condition[], ok: boolean) {conditions.value=values;valid.value=ok}
</script>
<template>
  <h2>{{tab==='face'?'面妆':'头部'}}</h2>
  <div v-if="tab==='head'" class="actions" role="group" aria-label="头部类型">
    <button v-for="item in headKinds" :key="item.id" :aria-pressed="kind===item.id" @click="kind=item.id; reset()">{{item.label}}</button>
  </div>
  <p v-if="tab==='head' && !records.length" class="empty">{{kind==='sculpted'?'「建模头」已列出 138 个企划，款式资料与实物图待录入。':'暂无植发头款式。'}}</p>
  <template v-else>
    <div class="filters">
      <label>检索<input v-model="query" type="search" :placeholder="tab==='face'?'企划、娃名或款别':'例如短发、雪见或标签未定义'"></label>
      <template v-if="tab==='face'">
        <label>脸壳结构<select v-model="faceType"><option value="">不限</option><option>印妆</option><option>开眼</option></select></label>
        <label>瞳色<select v-model="eye"><option value="">不限</option><option v-for="item in uniques(records.map(p=>p.details.eye??''))" :key="item">{{item}}</option></select></label>
      </template>
      <template v-else>
        <label>大小<select v-model="size"><option value="">不限</option><option v-for="item in uniques(records.flatMap(p=>headAttribute(p.details,'size')))" :key="item">{{item}}</option></select></label>
        <label v-if="kind==='rooted'">是否有空白植发头<select v-model="blank"><option value="">不限</option><option>是</option><option>否</option></select></label>
        <label v-for="item in headTextFilters" :key="item.key">{{item.label}}<input v-model="hair[item.key]" type="search" :placeholder="item.placeholder"></label>
      </template>
    </div>
    <DimensionFilters v-if="tab==='head'" :key="resetKey" fixed="head" @change="change"/>
    <div class="actions"><button @click="reset">重置筛选</button><p v-if="tab==='head' && kind==='rooted'" class="muted">植发头出厂状态多为齐刘海，附图为经过搭理效果，仅供参考。</p></div>
    <p role="status">{{tab==='head'?matches.length+' 款':matches.length+' 条查询结果'}}</p>
    <p v-if="!matches.length" class="empty">没有符合当前条件的款式。</p>
    <div class="cards">
      <article v-for="part in matches" :key="part.id">
        <button v-if="part.image_url" class="photo" @click="emit('zoom',part)"><img :src="part.image_url" :alt="'查看'+(tab==='head'?headTitle(part):part.name)+'原图'" loading="lazy"></button>
        <p v-else class="empty">暂无实物图</p>
        <h3>{{tab==='head'?headTitle(part):part.name}}</h3><p class="muted">{{part.source_project ? [part.source_project.brand?.name,part.source_project.name].filter(Boolean).join(' · ') : part.series}}</p>
        <template v-if="tab==='head'">
          <p v-if="!part.name" class="muted">原表款名未填</p>
          <dl><div v-for="fact in headFacts(part)" :key="fact.label"><dt>{{fact.label}}</dt><dd>{{fact.value}}</dd></div></dl>
          <a v-if="part.details.source" :href="part.details.source" target="_blank" rel="noopener noreferrer">查看来源</a>
          <div class="actions"><button @click="emit('select',part)">选用此头部</button></div>
        </template>
        <template v-else>
          <p>{{[part.details.type,part.details.eye?part.details.eye+'瞳':'',part.details.note].filter(Boolean).join(' · ')}}</p>
          <button @click="emit('select',part)">选用此脸壳</button>
        </template>
      </article>
    </div>
  </template>
</template>
