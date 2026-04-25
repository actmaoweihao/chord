# RhythmPromptInline 快速参考

## 一分钟上手

### 组件位置
```
C:\Users\it\Desktop\fullstack\chord\components\rhythm-prompt-inline.tsx
```

### 基本用法
```tsx
import { RhythmPromptInline } from "@/components/rhythm-prompt-inline"

<RhythmPromptInline
  line={currentLine}        // 当前歌词行
  timeline={gameTimeline}   // 游戏时间轴
  currentTime={audioTime}   // 当前播放时间（秒）
/>
```

### Props类型
```typescript
interface RhythmPromptInlineProps {
  line: LyricLine              // 歌词行数据
  timeline: V2GameTimeline     // 游戏时间轴
  currentTime: number          // 当前时间（秒）
}
```

## 显示效果

### 视觉布局
```
┌─────────┐  ┌───┐  ┌─────────┐  ┌───┐
│  Em  ↖ │  │ · │  │  C   ↗ │  │ · │
└─────────┘  └───┘  └─────────┘  └───┘
```

### 闪烁效果
- **和弦高亮**：放大1.3倍 + 黄色发光
- **节拍点高亮**：放大1.5倍 + 蓝色发光
- **时间窗口**：提前50ms，持续半拍

## 核心逻辑

### 高亮判定
```typescript
const isHighlighted = (beatItem: BeatItem): boolean => {
  const currentTimeMs = currentTime * 1000
  const halfBeat = timeline.millisecondsPerBeat / 2

  return currentTimeMs >= (beatItem.triggerTime - 50) &&
         currentTimeMs < (beatItem.triggerTime + halfBeat)
}
```

### 节拍填充
```typescript
// 有和弦 → 显示和弦卡片
{ type: 'chord', chord: 'Em', actionSignal: 1 }

// 空拍 → 显示节拍点
{ type: 'dot', triggerTime: 882 }
```

## 样式依赖

### globals.css（已添加）
```css
.scale-130 {
  transform: scale(1.3);
}
```

### Tailwind类
- `shadow-[0_0_20px_rgba(250,204,21,0.8)]` - 黄色发光
- `shadow-[0_0_10px_rgba(96,165,250,0.8)]` - 蓝色发光

## 动作图标

| 信号 | 图标 | 动作 | 颜色 |
|------|------|------|------|
| 1 | ↖ | 点左脚 | 红色 `text-red-400` |
| 2 | ↗ | 点右脚 | 蓝色 `text-blue-400` |
| 3 | ⬅ | 踏左脚 | 紫色 `text-purple-400` |
| 4 | ➡ | 踏右脚 | 绿色 `text-green-400` |
| 5 | ↙ | 跺左脚 | 靛蓝 `text-indigo-400` |
| 6 | ↘ | 跺右脚 | 青色 `text-teal-400` |

## 性能特性

- ✅ `useMemo` 缓存节拍数组
- ✅ 最多显示8拍
- ✅ CSS transitions动画
- ✅ 零外部资源依赖

## 调试命令

### 查看生成的节拍
```typescript
console.log('🎵 BeatItems:', beatItems)
```

### 监控高亮状态
```typescript
const highlightedItems = beatItems.filter(isHighlighted)
console.log('💡 高亮项:', highlightedItems)
```

### 验证时间同步
```typescript
console.log('⏱️ Time:', currentTime, 'BPM:', timeline?.bpm)
```

## 常见问题

### Q: 为什么不显示？
A: 检查 `line.events` 是否有数据，`timeline` 是否为null

### Q: 闪烁太快或太慢？
A: 调整高亮窗口参数（默认-50ms到+半拍）

### Q: 节拍点和和弦位置不对？
A: 检查 `triggerTime` 和 `millisecondsPerBeat` 是否正确

### Q: 动作图标颜色不对？
A: 修改 `actionIconMapping` 中的颜色类

## 相关文档

- 📖 详细文档：`docs/RhythmPromptInline使用说明.md`
- 🎨 可视化示例：`docs/RhythmPromptInline可视化示例.md`
- 📝 实现总结：`docs/RhythmPromptInline实现总结.md`

## 技术栈

- React 18 (useMemo)
- TypeScript 5
- Tailwind CSS 4
- Next.js 14

---

**维护者**: Music Hero Team | **最后更新**: 2025-01
