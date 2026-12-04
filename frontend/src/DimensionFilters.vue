<script setup lang="ts">
import {computed, ref, watchEffect} from 'vue'
import {bodyMetrics, type Condition} from './catalog'
const props = defineProps<{fixed?: string; ratioAvailable?: boolean}>()
const emit = defineEmits<{change: [conditions: Condition[], valid: boolean]}>()
let nextId = 0
const make = () => ({id:nextId++, metric:props.fixed ?? 'height', mode:'range', first:'', second:''})
const rows = ref([make()])
const message = computed(() => {
  for (const row of rows.value) {
    const values = [row.first, row.mode === 'exact' ? row.first : row.second].map(value => value === '' ? null : Number(value))
    const [min,max] = values
    if (values.some(value => value !== null && (!Number.isFinite(value) || value < 0))) return '请输入有效的非负尺寸。'
    if (min !== null && max !== null && min > max) return '最小值须小于或等于最大值。'
  }
  return ''
})
watchEffect(() => emit('change', rows.value.map(({metric,mode,first,second}) => ({
  metric, min:first === '' ? null : Number(first), max:(mode === 'exact' ? first : second) === '' ? null : Number(mode === 'exact' ? first : second),
})).filter(row => row.min !== null || row.max !== null), !message.value))
</script>
<template>
  <fieldset><legend>{{fixed ? '头围（cm）' : '尺寸条件（cm，长度比除外）'}}</legend>
    <div v-for="(row,index) in rows" :key="row.id" class="filters dimensions">
      <label v-if="!fixed">尺寸项<select v-model="row.metric"><option v-for="[key,label] of bodyMetrics" :key="key" :value="key">{{label}}</option></select></label>
      <label>匹配方式<select v-model="row.mode"><option value="range">范围</option><option value="exact">精确</option></select></label>
      <label>{{row.mode === 'exact' ? '等于' : '最小值'}}<input v-model.trim="row.first" inputmode="decimal"></label>
      <label v-if="row.mode !== 'exact'">最大值<input v-model.trim="row.second" inputmode="decimal"></label>
      <button v-if="rows.length > 1" type="button" @click="rows.splice(index,1)">移除</button>
    </div>
    <button v-if="!fixed" type="button" @click="rows.push(make())">添加尺寸条件</button>
    <p v-if="message" class="error" role="status">{{message}}</p>
    <p v-else-if="!ratioAvailable && rows.some(row=>row.metric==='legRatio')" class="muted">原表缺少大腿长、小腿长，当前没有可计算的比值。</p>
  </fieldset>
</template>
