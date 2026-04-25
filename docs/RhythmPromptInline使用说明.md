# RhythmPromptInline 组件使用说明

## 概述

`RhythmPromptInline` 是一个内联节奏提示组件，用于在当前歌词行上方显示和弦+节拍点序列，并根据BPM实现顺序闪烁高亮效果。

## 核心特性

### 1. 节拍可视化
- **和弦卡片**：显示和弦名称（如"Em"）+ 动作图标（↖↗⬅➡↙↘）
- **节拍点**：显示空拍的节拍点（·）
- **顺序排列**：按照时间轴顺序显示，如：`Em · C ·`

### 2. 顺序闪烁动画
- **高亮逻辑**：根据当前播放时间和BPM，精确计算哪个元素应该高亮
- **高亮效果**：
  - 和弦卡片：放大1.3倍 + 黄色发光（shadow）
  - 节拍点：放大1.5倍 + 蓝色发光
- **时间窗口**：提前50ms开始高亮，持续到半拍后

### 3. 动态适配
- **最多显示8拍**：避免单行过长
- **自动填充**：有和弦的拍显示和弦卡片，空拍显示节拍点

## 数据结构

### Props接口
```typescript
interface RhythmPromptInlineProps {
  line: LyricLine              // 当前歌词行
  timeline: V2GameTimeline | null
  currentTime: number          // 当前游戏时间（秒）
}
```

### LyricLine接口
```typescript
interface LyricLine {
  sequence: string          // 行号，如 "001", "002"
  content: string          // 完整歌词内容
  before?: string           // 歌词上方文字
  events: V2GameEvent[]    // 该行包含的所有事件
  startTime: number        // 该行开始时间（毫秒）
  endTime: number          // 该行结束时间（毫秒）
}
```

### BeatItem内部类型
```typescript
interface BeatItem {
  type: 'chord' | 'dot'    // 和弦或节拍点
  chord?: string           // 和弦名称（如"Em"）
  actionSignal?: number    // 动作信号1-6
  beatIndex: number        // 拍子序号（0-3表示4拍）
  triggerTime: number      // 该拍的触发时间（毫秒）
}
```

## 使用示例

### 基础用法（已集成在LyricsDisplay中）
```tsx
import { RhythmPromptInline } from "@/components/rhythm-prompt-inline"

// 在LyricsDisplay组件的当前行上方渲染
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

### 独立使用
```tsx
import { RhythmPromptInline } from "@/components/rhythm-prompt-inline"

function MyGameScreen() {
  const [currentTime, setCurrentTime] = useState(0)
  const [timeline, setTimeline] = useState<V2GameTimeline | null>(null)
  const [currentLine, setCurrentLine] = useState<LyricLine | null>(null)

  return (
    <div>
      {currentLine && (
        <RhythmPromptInline
          line={currentLine}
          timeline={timeline}
          currentTime={currentTime}
        />
      )}
    </div>
  )
}
```

## 核心算法

### 1. 节拍数组生成（beatItems）

```typescript
const beatItems = useMemo<BeatItem[]>(() => {
  // 1. 获取该行的时间范围
  const firstEvent = sortedEvents[0]
  const lastEvent = sortedEvents[sortedEvents.length - 1]

  // 2. 计算跨越的拍数（4/4拍）
  const startBar = firstEvent.barNumber
  const endBar = lastEvent.barNumber
  const totalBeats = (endBar - startBar + 1) * 4

  // 3. 遍历每一拍
  for (let i = 0; i < maxBeats; i++) {
    const beatTriggerTime = firstEvent.triggerTime + i * millisecondsPerBeat

    // 4. 查找该拍是否有和弦事件（容差为半拍）
    const matchedEvent = sortedEvents.find(event => {
      return Math.abs(event.triggerTime - beatTriggerTime) < tolerance
    })

    // 5. 添加到数组
    if (matchedEvent) {
      items.push({ type: 'chord', chord: matchedEvent.chord, ... })
    } else {
      items.push({ type: 'dot', ... })
    }
  }

  return items
}, [line, timeline])
```

**关键点**：
- 使用 `millisecondsPerBeat` 精确计算每拍的触发时间
- 容差设为半拍（`millisecondsPerBeat / 2`），避免浮点数误差
- 限制最多8拍，防止UI过长

### 2. 高亮判定（isHighlighted）

```typescript
const isHighlighted = (beatItem: BeatItem): boolean => {
  const currentTimeMs = currentTime * 1000
  const halfBeatDuration = timeline.millisecondsPerBeat / 2

  // 高亮窗口：提前50ms开始，持续到半拍后
  const highlightStart = beatItem.triggerTime - 50
  const highlightEnd = beatItem.triggerTime + halfBeatDuration

  return currentTimeMs >= highlightStart && currentTimeMs < highlightEnd
}
```

**时间轴示意**：
```
[--50ms预热--][--触发点--][--半拍持续--]
               ↑           ↑
          highlightStart  triggerTime
```

**设计原因**：
- **提前50ms**：给玩家视觉预警，提高反应速度
- **持续半拍**：保持高亮足够长时间，避免闪烁过快

## 动作图标映射

```typescript
const actionIconMapping = {
  1: { icon: '↖', color: 'text-red-400' },      // 点左脚
  2: { icon: '↗', color: 'text-blue-400' },     // 点右脚
  3: { icon: '⬅', color: 'text-purple-400' },   // 踏左脚
  4: { icon: '➡', color: 'text-green-400' },    // 踏右脚
  5: { icon: '↙', color: 'text-indigo-400' },   // 跺左脚
  6: { icon: '↘', color: 'text-teal-400' },     // 跺右脚
}
```

## 样式说明

### 和弦卡片样式
```tsx
// 基础样式
px-3 py-1 rounded-md bg-white/10 border border-white/20

// 高亮状态
scale-130 shadow-[0_0_20px_rgba(250,204,21,0.8)]
```

### 节拍点样式
```tsx
// 基础样式
w-2 h-2 bg-blue-400 rounded-full opacity-30

// 高亮状态
scale-150 opacity-100 shadow-[0_0_10px_rgba(96,165,250,0.8)]
```

### Tailwind CSS自定义类
```css
/* 在globals.css中定义 */
.scale-130 {
  transform: scale(1.3);
}
```

## 性能优化

### 1. useMemo缓存
- `beatItems`：只在 `line` 或 `timeline` 变化时重新计算
- 避免每次渲染都重新生成数组

### 2. 轻量级渲染
- 最多显示8拍，避免过长列表
- 使用 CSS transitions 而非 React 状态动画

### 3. 精确判定
- 使用 `Math.abs()` 和容差判断，避免频繁触发

## 调试技巧

### 1. 查看生成的节拍数组
```typescript
useEffect(() => {
  console.log('🎵 BeatItems:', beatItems)
}, [beatItems])
```

### 2. 监控高亮状态
```typescript
const isHighlighted = (beatItem: BeatItem): boolean => {
  const result = /* 判定逻辑 */
  console.log(`拍${beatItem.beatIndex}: ${result ? '高亮' : '普通'}`)
  return result
}
```

### 3. 验证时间同步
```typescript
useEffect(() => {
  console.log('⏱️ CurrentTime:', currentTime, 'Timeline BPM:', timeline?.bpm)
}, [currentTime, timeline])
```

## 常见问题

### Q1: 闪烁效果不明显？
**A**: 检查以下配置：
- `currentTime` 是否正确传入（秒为单位）
- `timeline.millisecondsPerBeat` 是否正确计算
- 高亮窗口是否合理（可调整 `highlightStart` 的偏移量）

### Q2: 节拍点和和弦位置不对？
**A**:
- 检查歌曲数据的 `triggerTime` 是否正确
- 查看 `beatOffset` 是否与实际小节位置匹配
- 使用 `console.log` 打印 `beatItems` 验证生成逻辑

### Q3: 显示太多拍子导致UI过长？
**A**:
- 默认限制为8拍，可调整 `maxBeats = Math.min(totalBeats, 8)` 中的数字
- 考虑分行显示或使用横向滚动

### Q4: 动作图标颜色不协调？
**A**:
- 修改 `actionIconMapping` 中的颜色类
- 确保颜色在暗色背景下有足够对比度

## 扩展建议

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
const playBeatSound = (beatItem: BeatItem) => {
  if (beatItem.type === 'chord') {
    audioManager.playChord(beatItem.chord!)
  } else {
    audioManager.playMetronome()
  }
}
```

### 3. 支持复杂拍号
```typescript
// 当前仅支持4/4拍，可扩展到3/4、6/8等
const getBeatsPerBar = (timeSignature: string) => {
  const [numerator] = timeSignature.split('/')
  return parseInt(numerator)
}
```

## 依赖关系

```
RhythmPromptInline
  ├── lib/songData.ts
  │   ├── V2GameTimeline
  │   └── V2GameEvent
  └── components/lyrics-display.tsx
      └── LyricLine (interface)
```

## 更新日志

### v2.0 (当前版本)
- ✅ 重构为和弦+节拍点混合显示
- ✅ 实现BPM顺序闪烁动画
- ✅ 添加动作图标颜色映射
- ✅ 优化高亮判定算法

### v1.0 (旧版本)
- 仅显示和弦事件
- 简单的三态判定（未来/当前/过去）
- 无节拍点填充

---

**维护者**: Music Hero Development Team
**最后更新**: 2025-01
