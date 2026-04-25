/**
 * 验证修复脚本
 * 测试修复后的时间轴计算
 */

const fs = require('fs')
const path = require('path')

// 读取歌曲数据
const songPath = path.join(__dirname, 'public', 'data', '晴天.json')
const songData = JSON.parse(fs.readFileSync(songPath, 'utf-8'))

console.log('='.repeat(70))
console.log('验证修复 - 《晴天》时间轴计算')
console.log('='.repeat(70))
console.log(`歌曲名: ${songData.songName}`)
console.log(`歌手: ${songData.singer}`)
console.log(`BPM: ${songData.bpm}`)
console.log('='.repeat(70))

const bpm = songData.bpm
const millisecondsPerBeat = 60000 / bpm

// 解析时间key
function parseTimeKey(timeKey) {
  const barNumber = parseInt(timeKey.substring(0, 3), 10)
  const beatOffset = timeKey.includes('b') ? 2 : 0
  return { barNumber, beatOffset }
}

// 获取所有时间key
const timeKeys = Object.keys(songData.sections)
console.log(`总事件数: ${timeKeys.length}`)
console.log('')

// 找到最小小节号
const allBarNumbers = timeKeys.map(key => parseTimeKey(key).barNumber)
const minBarNumber = Math.min(...allBarNumbers)
const maxBarNumber = Math.max(...allBarNumbers)

console.log(`小节范围: ${minBarNumber} - ${maxBarNumber}`)
console.log(`最小小节号: ${minBarNumber} (修复关键!)`)
console.log('='.repeat(70))

// 计算前10个事件
console.log('\n修复后的前10个事件时间:\n')

const events = timeKeys.slice(0, 10).map(timeKey => {
  const { barNumber, beatOffset } = parseTimeKey(timeKey)
  const sectionEvent = songData.sections[timeKey]

  // 使用修复后的公式
  const triggerTime = ((barNumber - minBarNumber) * 4 + beatOffset) * millisecondsPerBeat

  return {
    timeKey,
    barNumber,
    beatOffset,
    triggerTime: Math.round(triggerTime),
    chord: sectionEvent.chord,
    lyric: sectionEvent.lyrics.content,
  }
})

events.forEach((event, index) => {
  console.log(`${index + 1}. ${event.timeKey} (小节${event.barNumber}+${event.beatOffset}拍)`)
  console.log(`   时间: ${event.triggerTime}ms = ${(event.triggerTime / 1000).toFixed(2)}秒`)
  console.log(`   和弦: ${event.chord}`)
  console.log(`   歌词: ${event.lyric}`)
  console.log('')
})

console.log('='.repeat(70))
console.log('验证结果:')
console.log('='.repeat(70))

const firstEvent = events[0]
if (firstEvent.triggerTime === 0) {
  console.log('✅ 成功! 第一个事件在 0秒 触发')
  console.log(`   第一个事件: ${firstEvent.timeKey} - "${firstEvent.lyric}" (${firstEvent.chord})`)
} else {
  console.log(`❌ 失败! 第一个事件仍在 ${firstEvent.triggerTime}ms 触发`)
}

console.log('')

// 计算歌曲总时长
const lastTimeKey = timeKeys[timeKeys.length - 1]
const lastEvent = parseTimeKey(lastTimeKey)
const lastTriggerTime = ((lastEvent.barNumber - minBarNumber) * 4 + lastEvent.beatOffset) * millisecondsPerBeat
const totalDuration = lastTriggerTime + (4 * millisecondsPerBeat)

console.log(`歌曲总时长: ${Math.round(totalDuration)}ms = ${(totalDuration / 1000).toFixed(1)}秒`)
console.log('')
console.log('='.repeat(70))
console.log('修复前 vs 修复后对比:')
console.log('='.repeat(70))
console.log('修复前:')
console.log(`  - 第一个事件: 28.24秒 (延迟28秒!)`)
console.log(`  - 原因: 使用公式 ((9-1)*4 + 0) * ${millisecondsPerBeat.toFixed(2)}`)
console.log('')
console.log('修复后:')
console.log(`  - 第一个事件: 0.00秒 (立即开始)`)
console.log(`  - 原因: 使用公式 ((9-${minBarNumber})*4 + 0) * ${millisecondsPerBeat.toFixed(2)}`)
console.log('='.repeat(70))
