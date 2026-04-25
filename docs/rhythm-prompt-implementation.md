# 节奏提示系统实现文档

## 概述
创建了`RhythmPrompt`组件，在当前歌词行上方显示节拍提示，包括和弦信息、动作图标和根据BPM同步闪烁的节拍点。

## 实现日期
2025-01-13

## 1. 新增文件

### `components/rhythm-prompt.tsx`
**功能**：节奏提示系统核心组件

**主要特性**：
- 自动计算当前歌词行索引（复用`LyricsDisplay`的逻辑）
- 将timeline事件按sequence分组为歌词行
- 生成4/4拍的节拍提示数组
- 根据BPM动态计算节拍闪烁动画时长
- 显示和弦+动作图标组合

**Props接口**：
```typescript
interface RhythmPromptProps {
  timeline: V2GameTimeline | null
  currentTime: number  // 当前游戏时间（秒）
}
```

**核心数据结构**：
```typescript
interface BeatPrompt {
  beatIndex: number      // 拍子序号（0-3，表示4/4拍中的第几拍）
  hasEvent: boolean      // 是否有事件（和弦）
  chord?: string        // 和弦名称
  actionSignal?: number // 动作信号（1-6）
}
```

**渲染规则**：
- **有和弦事件**：显示`[和弦 + 图标]`，如`Em ↗`
- **空拍**：显示闪烁的节拍点`·`

## 2. 修改文件

### `app/globals.css`
**位置**：第136-150行

**新增CSS动画**：
```css
@keyframes pulse-beat {
  0%, 100% {
    opacity: 0.3;
    transform: scale(1);
  }
  50% {
    opacity: 1;
    transform: scale(1.5);
  }
}

.animate-pulse-beat {
  animation: pulse-beat ease-in-out infinite;
}
```

**效果**：节拍点根据BPM进行同步的脉冲闪烁

### `components/game-screen-v2.tsx`
**修改内容**：

1. **导入RhythmPrompt组件**（第21行）：
```typescript
import { RhythmPrompt } from "@/components/rhythm-prompt"
```

2. **集成到界面**（第463-467行）：
```typescript
{/* Rhythm Prompt - 节奏提示系统 */}
<RhythmPrompt
  timeline={timeline}
  currentTime={currentTime}
/>
```

**位置**：在`Action Hints`和`Lyrics Display`之间

## 3. 技术实现细节

### 3.1 歌词行定位算法
```typescript
// 查找当前应该高亮的行
const currentLineIndex = useMemo(() => {
  const currentTimeMs = currentTime * 1000
  const advanceTime = 500  // 提前500ms高亮
  const targetTime = currentTimeMs + advanceTime

  for (let i = 0; i < lyricLines.length; i++) {
    const line = lyricLines[i]
    if (targetTime >= line.startTime && currentTimeMs <= line.endTime + 1000) {
      return i
    }
  }

  // 如果没有精确匹配，找最近的未来行
  for (let i = 0; i < lyricLines.length; i++) {
    if (lyricLines[i].startTime > currentTimeMs) {
      return Math.max(0, i - 1)
    }
  }

  return lyricLines.length - 1
}, [lyricLines, currentTime])
```

**特点**：
- 提前500ms开始高亮，给用户预判时间
- 容错机制：超出时间窗口时返回相邻行
- 性能优化：使用`useMemo`缓存计算结果

### 3.2 节拍数组生成算法
```typescript
const beatPrompts = useMemo<BeatPrompt[]>(() => {
  if (currentLineEvents.length === 0) {
    // 默认返回4个空拍
    return Array.from({ length: 4 }, (_, i) => ({
      beatIndex: i,
      hasEvent: false,
    }))
  }

  // 获取该行的起始小节和结束小节
  const firstEvent = currentLineEvents[0]
  const lastEvent = currentLineEvents[currentLineEvents.length - 1]
  const startBar = firstEvent.barNumber
  const endBar = lastEvent.barNumber

  // 计算总拍数（跨小节）
  const totalBeats = (endBar - startBar + 1) * 4

  // 初始化节拍数组
  const prompts: BeatPrompt[] = Array.from({ length: totalBeats }, (_, i) => ({
    beatIndex: i,
    hasEvent: false,
  }))

  // 填充事件到对应的拍子位置
  currentLineEvents.forEach(event => {
    const beatPosition = (event.barNumber - startBar) * 4 + event.beatOffset
    if (beatPosition >= 0 && beatPosition < totalBeats) {
      prompts[beatPosition] = {
        beatIndex: beatPosition,
        hasEvent: true,
        chord: event.chord,
        actionSignal: event.actionSignal,
      }
    }
  })

  return prompts
}, [currentLineEvents])
```

**特点**：
- 支持跨小节的歌词行（自动计算总拍数）
- 精确映射每个事件到对应拍子位置
- 空拍自动填充为占位符

### 3.3 BPM同步动画
```typescript
const beatDuration = useMemo(() => {
  if (!timeline) return 500
  return (60 / timeline.bpm) * 1000  // 毫秒
}, [timeline])

// 应用到节拍点
<span
  className="inline-block w-2 h-2 bg-blue-400 rounded-full animate-pulse-beat"
  style={{
    animationDuration: `${beatDuration}ms`,
    animationDelay: `${(index % 4) * (beatDuration / 4)}ms`,
  }}
>
  ·
</span>
```

**特点**：
- 动画周期 = 60000ms / BPM
- 每4拍错开1/4周期，形成波浪效果
- 自动适配不同BPM的歌曲

## 4. 视觉设计

### 4.1 和弦事件显示
```tsx
<div className="flex items-center gap-1 px-2 py-1 rounded-md bg-white/10 border border-white/20">
  <span className="text-sm font-bold text-yellow-300">{beat.chord}</span>
  <span className={`text-lg font-black ${actionInfo.color}`}>
    {actionInfo.icon}
  </span>
</div>
```

**样式特点**：
- 半透明背景 (`bg-white/10`)
- 微妙边框 (`border-white/20`)
- 和弦名黄色高亮 (`text-yellow-300`)
- 动作图标按信号类型着色

### 4.2 节拍点显示
```tsx
<span className="inline-flex items-center justify-center w-6 h-6">
  <span className="inline-block w-2 h-2 bg-blue-400 rounded-full animate-pulse-beat">
    ·
  </span>
</span>
```

**样式特点**：
- 蓝色圆点 (`bg-blue-400`)
- 脉冲放大动画 (`scale(1) → scale(1.5)`)
- 透明度变化 (`opacity: 0.3 → 1.0`)

## 5. 集成效果

### 界面布局（从上到下）
```
┌─────────────────────────────────────┐
│ Header (歌曲名称、BPM、设置)         │
├─────────────────────────────────────┤
│ Status Bar (分数、连击、进度条)      │
├─────────────────────────────────────┤
│ Action Hints (6个动作图标)          │
├─────────────────────────────────────┤
│ 🎵 Rhythm Prompt (节拍提示)         │ ← **新增**
│   [Em ↗] · · · [C ↖] · · ·         │
├─────────────────────────────────────┤
│ Lyrics Display (歌词滚动)           │
│   为你 翘课的 那一天 花落的 那一天   │
├─────────────────────────────────────┤
│ Control Center (播放/暂停)          │
└─────────────────────────────────────┘
```

### 实时同步机制
1. `currentTime`驱动时间轴前进
2. `RhythmPrompt`自动计算当前行索引
3. 根据当前行的事件生成节拍提示
4. 节拍点按BPM同步闪烁
5. 切换到下一行时平滑过渡

## 6. 测试Checklist

### 6.1 基础功能测试
- [ ] 组件正确渲染在歌词显示上方
- [ ] 和弦名称显示正确（如`Em`、`C`、`G`）
- [ ] 动作图标正确映射（↖↗⬅➡↙↘）
- [ ] 节拍点在空拍位置显示
- [ ] 不同行的节拍数量正确（可能是4拍、8拍或更多）

### 6.2 动画效果测试
- [ ] 节拍点按BPM节奏闪烁
- [ ] BPM=120时，每拍闪烁时长≈500ms
- [ ] BPM=68时（晴天），每拍闪烁时长≈882ms
- [ ] 4个节拍点错开闪烁（波浪效果）
- [ ] 动画循环播放，无卡顿

### 6.3 同步测试
- [ ] 节拍提示与歌词行同步切换
- [ ] 提前500ms显示即将到来的行
- [ ] 跨小节的歌词行正确显示所有节拍
- [ ] 切换行时节拍提示平滑更新
- [ ] 暂停游戏时，节拍提示保持在当前状态

### 6.4 边界情况测试
- [ ] timeline为null时，组件不渲染
- [ ] 歌曲开始前（currentTime=0），显示第一行
- [ ] 歌曲结束后，显示最后一行
- [ ] 只有1拍的行正确显示
- [ ] 跨多个小节的行（如16拍）正确显示
- [ ] 没有和弦的歌词行显示4个空拍

### 6.5 视觉测试
- [ ] 和弦框背景半透明可见
- [ ] 动作图标颜色与Action Hints一致
- [ ] 节拍点大小适中（不遮挡其他元素）
- [ ] 响应式设计：移动端正确显示
- [ ] 长和弦名（如`Cmaj7`）不溢出

### 6.6 性能测试
- [ ] useMemo正确缓存计算结果
- [ ] 快速切换行时无性能问题
- [ ] 长歌曲（100+事件）渲染流畅
- [ ] 动画不影响游戏判定精度
- [ ] 内存占用稳定（无泄漏）

### 6.7 集成测试
- [ ] 键盘模式：节奏提示正确显示
- [ ] 智能鞋垫模式：节奏提示正确显示
- [ ] 节奏提示与Action Hints高亮同步
- [ ] 节奏提示与游戏判定窗口一致
- [ ] 多首歌曲切换时，节奏提示正确更新

## 7. 已知限制

1. **固定4/4拍**：当前实现假设所有歌曲都是4/4拍
   - 未来改进：支持其他拍号（3/4、6/8等）

2. **静态节拍显示**：节拍提示不会根据演奏进度高亮
   - 未来改进：添加"已演奏"状态标记

3. **无滚动效果**：当前行节拍过多时可能超出屏幕
   - 未来改进：添加水平滚动或自动换行

## 8. 调试建议

### 查看当前行索引
在`rhythm-prompt.tsx`中添加调试日志：
```typescript
console.log(`🎵 当前行索引: ${currentLineIndex}/${lyricLines.length}`)
```

### 查看节拍数组
```typescript
console.log(`🎵 节拍提示:`, beatPrompts.map(b =>
  b.hasEvent ? `[${b.chord}]` : '·'
).join(' '))
```

### 查看BPM计算
```typescript
console.log(`🎵 BPM=${timeline?.bpm}, 每拍=${beatDuration}ms`)
```

## 9. 未来优化方向

1. **节拍进度指示器**：
   - 在节拍点下方添加进度条
   - 当前拍高亮显示

2. **高级动画效果**：
   - 和弦出现时弹出动画
   - 节拍点按压感（用户命中时）

3. **自定义配置**：
   - 允许用户调整提前高亮时间
   - 允许用户隐藏节奏提示

4. **辅助功能**：
   - 添加颜色盲模式
   - 添加高对比度主题

## 10. 参考资料

- 产品需求文档：`docs/产品需求v2.md` 第107-126行
- 数据格式文档：`lib/songData.ts`
- 游戏主界面：`components/game-screen-v2.tsx`
- 歌词显示组件：`components/lyrics-display.tsx`

---

**实现者**：Claude Code
**版本**：v1.0
**最后更新**：2025-01-13
