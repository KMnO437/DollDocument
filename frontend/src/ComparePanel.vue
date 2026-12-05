<script setup lang="ts">
import {computed, ref, watchPostEffect} from 'vue'
import {asBody, bodyMetrics, bodyTitle, measurementText} from './catalog'
import {compareColors, comparisonReferences, compareHeight, drawBodyChart} from './chart'
import type {Part} from './api'
const props = defineProps<{parts:Part[]}>()
const emit = defineEmits<{remove:[number]}>()
const records = computed(() => props.parts.map(asBody))
const canvas = ref<HTMLCanvasElement>()
const heightKey = ref('height'), reference = ref('')
const refs = computed(() => comparisonReferences.find(item=>item.id===reference.value)?.items ?? [])
const showChart = computed(() => records.value.length && records.value.length+refs.value.length>=2)
const legend = computed(() => [...records.value.map(body => bodyTitle(body)+' '+(compareHeight(body,heightKey.value)??'未记录')), ...refs.value.map(item=>item.label+' '+item.height)].join('，'))
watchPostEffect(() => {if (canvas.value && showChart.value) drawBodyChart(canvas.value, records.value, heightKey.value, refs.value)})
</script>
<template>
  <h2>素体对比</h2>
  <p role="status">{{!records.length ? '从素体数据、特体或特殊肤色里选一款开始对比。' : showChart ? '已选 '+records.length+' / 5 款素体' : '再选一款素体，或添加参照物。'}}</p>
  <ol class="compare-picks"><li v-for="(body,i) in records" :key="body.id"><span :style="{color:compareColors[i]}">{{bodyTitle(body)}}</span> <button :aria-label="'移除'+bodyTitle(body)" @click="emit('remove',body.id)">移除</button></li></ol>
  <div v-if="records.length" class="filters">
    <label>身高口径<select v-model="heightKey"><option value="height">不含头</option><option value="heightWithHead">含头</option></select></label>
    <label>参照物<select v-model="reference"><option v-for="item in comparisonReferences" :key="item.id" :value="item.id">{{item.label}}</option></select></label>
  </div>
  <template v-if="showChart">
    <div class="scroll" tabindex="0" aria-label="高度对比图"><canvas ref="canvas" width="680" height="365" role="img" :aria-label="(heightKey==='height'?'不含头':'含头')+'身高对比（cm）：'+legend"></canvas></div>
    <p class="muted">根据录入数据绘制的示意图，非官方图片。肩宽按原值，胸腰臀宽按围度 ÷ π 估算，纵向位置仅作示意。特体、含头身高及胸腰臀等数据不全的记录用高度条表示。</p>
    <div class="scroll" tabindex="0" aria-label="详细尺寸对比表"><table><thead><tr><th scope="col">尺寸项</th><th v-for="body in records" :key="body.id" scope="col">{{bodyTitle(body)}}</th></tr></thead><tbody>
      <tr v-for="[key,label] in bodyMetrics" :key="key"><th scope="row">{{label}}{{key==='legRatio'?'':'（cm）'}}</th><td v-for="body in records" :key="body.id">{{measurementText(body,key)}}</td></tr>
    </tbody></table></div>
  </template>
</template>
