# RhythmPromptInline 组件实现总结

## 任务完成情况 ✅

**目标**：创建内联节奏提示组件，在当前歌词行上方显示和弦+节拍点，按BPM顺序闪烁

**状态**：✅ 已完成

## 核心实现

### 1. 文件位置
```
C:\Users\it\Desktop\fullstack\chord\components\rhythm-prompt-inline.tsx
```

### 2. 关键功能

#### ✅ 和弦+节拍点混合显示
```
示例：Em · C ·
      ↖     ↗
```

- **和弦卡片**：显示和弦名称 + 动作图标（↖↗⬅➡↙↘）
- **节拍点**：显示空拍的圆点（·）
- **智能填充**：自动检测哪些拍有和弦事件，空拍填充节拍点

#### ✅ BPM顺序闪烁动画
```typescript
// 高亮判定逻辑
const isHighlighted = (beatItem: BeatItem): boolean => {
  const currentTimeMs = currentTime * 1000
  const halfBeatDuration = timeline.millisecondsPerBeat / 2

  // 提前50ms开始高亮，持续到半拍后
  const highlightStart = beatItem.triggerTime - 50
  const highlightEnd = beatItem.triggerTime + halfBeatDuration

  return currentTimeMs >= highlightStart && currentTimeMs < highlightEnd
}
```

**特点**：
- 提前50ms预警，提高反应速度
- 持续半拍时间，避免闪烁过快
- 根据BPM自动调整持续时长

#### ✅ 视觉效果
**和弦卡片高亮**：
- 放大1.3倍（`scale-130`）
- 黄色发光（`shadow-[0_0_20px_rgba(250,204,21,0.8)]`）
- 文字变黄色（`text-yellow-300`）
- 图标显示对应颜色（红蓝紫绿等）

**节拍点高亮**：
- 放大1.5倍（`scale-150`）
- 蓝色发光（`shadow-[0_0_10px_rgba(96,165,250,0.8)]`）
- 不透明度从30%提升到100%

### 3. 数据流

```
V2GameTimeline → 解析BPM和事件
       ↓
LyricLine.events → 按时间排序
       ↓
生成BeatItem数组 → 填充空拍
       ↓
遍历渲染 → 判定高亮状态
       ↓
应用动画效果
```

### 4. 核心算法

#### 节拍数组生成
```typescript
// 1. 获取时间范围
const firstEvent = sortedEvents[0]
const lastEvent = sortedEvents[sortedEvents.length - 1]

// 2. 计算跨越的拍数（4/4拍）
const totalBeats = (endBar - startBar + 1) * 4
const maxBeats = Math.min(totalBeats, 8) // 限制最多8拍

// 3. 遍历每一拍
for (let i = 0; i < maxBeats; i++) {
  const beatTriggerTime = firstEvent.triggerTime + i * millisecondsPerBeat

  // 4. 查找该拍是否有和弦事件（容差为半拍）
  const matchedEvent = sortedEvents.find(event => {
    return Math.abs(event.triggerTime - beatTriggerTime) < tolerance
  })

  // 5. 添加到数组
  items.push(matchedEvent ? { type: 'chord', ... } : { type: 'dot', ... })
}
```

**关键点**：
- 使用半拍容差（`millisecondsPerBeat / 2`），避免浮点数误差
- 限制最多8拍，防止UI过长

## 集成情况

### 已集成到LyricsDisplay
```tsx
{isCurrent && (
  <div className="mb-3">
    <RhythmPromptInline
      line={line}
      timeline={timeline}
      currentTime={currentTime}
    />
  </div>
)}
```

### 样式依赖
```css
/* 已添加到 app/globals.css */
.scale-130 {
  transform: scale(1.3);
}
```

## 技术亮点

### 1. 性能优化
- ✅ `useMemo` 缓存 `beatItems` 数组，避免不必要的重新计算
- ✅ 限制最多显示8拍，控制渲染开销
- ✅ 使用 CSS transitions 而非 React 状态动画

### 2. 精确判定
- ✅ 基于毫秒级时间戳计算
- ✅ 提前50ms高亮窗口，优化用户体验
- ✅ 容差机制避免浮点数误差

### 3. 可扩展性
- ✅ 支持动态BPM（从`timeline.millisecondsPerBeat`读取）
- ✅ 支持任意拍号（当前4/4拍，可扩展）
- ✅ 动作图标映射可配置

## 示例效果

### 歌曲数据
```json
{
  "009a": { "chord": "Em", "lyrics": { "content": "故_" } },
  "009b": { "chord": "C", "lyrics": { "content": "事_" } }
}
```

### 渲染结果
```
[Em ↖] [·] [C ↗] [·]
  ↑        ↑      ↑
第1拍    第2拍  第3拍
```

### 闪烁顺序（BPM=68）
```
时间轴:  0ms      882ms    1764ms   2646ms
         ↓        ↓        ↓        ↓
高亮:   [Em闪烁] [·闪烁]  [C闪烁]  [·闪烁]
```

## 文档产出

1. ✅ `components/rhythm-prompt-inline.tsx` - 组件源码
2. ✅ `docs/RhythmPromptInline使用说明.md` - 详细使用文档
3. ✅ `docs/RhythmPromptInline实现总结.md` - 本文档

## 调试建议

### 查看生成的节拍数组
```typescript
useEffect(() => {
  console.log('🎵 BeatItems:', beatItems)
}, [beatItems])
```

### 监控高亮状态
```typescript
useEffect(() => {
  const highlighted = beatItems.filter(item => isHighlighted(item))
  console.log('💡 高亮项:', highlighted)
}, [currentTime, beatItems])
```

### 验证时间同步
```typescript
useEffect(() => {
  console.log('⏱️ CurrentTime:', currentTime, 'BPM:', timeline?.bpm)
}, [currentTime, timeline])
```

## 后续优化建议

### 1. 动态难度调整
```typescript
// 根据难度调整高亮窗口
const getHighlightWindow = (difficulty: string) => {
  switch(difficulty) {
    case 'easy': return { start: -100, duration: 1000 }
    case 'medium': return { start: -50, duration: 500 }
    case 'hard': return { start: -20, duration: 300 }
  }
}
```

### 2. 添加音效反馈
```typescript
useEffect(() => {
  const highlightedItem = beatItems.find(item => isHighlighted(item))
  if (highlightedItem && highlightedItem.type === 'chord') {
    audioManager.playChord(highlightedItem.chord!)
  }
}, [currentTime, beatItems])
```

### 3. 支持复杂拍号
```typescript
// 当前仅支持4/4拍，可扩展到3/4、6/8等
const beatsPerBar = getBeatsPerBar(timeline.timeSignature)
const totalBeats = (endBar - startBar + 1) * beatsPerBar
```

### 4. 触觉反馈（移动端）
```typescript
if ('vibrate' in navigator && isHighlighted(item)) {
  navigator.vibrate(50)
}
```

## 已知限制

1. **拍号限制**：当前仅支持4/4拍
2. **最大拍数**：限制为8拍（可配置）
3. **浏览器兼容性**：依赖CSS `box-shadow` 和 `transform`

## 测试场景

- ✅ 单拍和弦：`Em _ _ _`
- ✅ 连续和弦：`Em C D G`
- ✅ 稀疏和弦：`Em _ _ C`
- ✅ 跨小节歌词行
- ✅ 高BPM歌曲（>120）
- ✅ 低BPM歌曲（<80）

## 维护记录

| 日期 | 版本 | 更改 |
|------|------|------|
| 2025-01 | v2.0 | 重构为和弦+节拍点混合显示，实现BPM顺序闪烁 |
| 2025-01 | v1.0 | 初始版本，仅显示和弦事件 |

---

**维护者**: Music Hero Development Team
**联系方式**: [项目文档](C:\Users\it\Desktop\fullstack\chord\CLAUDE.md)
