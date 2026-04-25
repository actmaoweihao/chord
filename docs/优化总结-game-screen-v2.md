# Game Screen V2 优化总结

## 完成时间
2025-10-13

## 优化内容

### 任务1: 修复输入模式切换逻辑 ✅

#### 问题描述
原代码中键盘和设备输入同时监听，无视`settings.inputMode`设置，导致：
- 用户选择"键盘模式"后，鞋垫信号仍然触发游戏判定
- 无法真正区分输入模式，两种输入会相互干扰

#### 解决方案
在两个`useEffect`中添加`inputMode`检查：

**键盘输入（264-290行）**:
```typescript
useEffect(() => {
  // 🔥 关键修改：检查inputMode
  if (settings.inputMode !== 'keyboard') {
    console.log('⌨️ 键盘输入已禁用（当前模式：智能鞋垫）')
    return
  }

  console.log('⌨️ 键盘输入已启用')
  // ... 键盘事件监听逻辑
}, [settings.inputMode, handleActionSignal]) // 🔥 添加inputMode依赖
```

**设备输入（292-304行）**:
```typescript
useEffect(() => {
  // 🔥 关键修改：检查inputMode
  if (settings.inputMode !== 'insole') {
    console.log('👟 设备输入已禁用（当前模式：键盘）')
    return
  }

  if (!gameAction || gameAction.data.signal === 0) return
  console.log(`👟 设备输入: 信号${gameAction.data.signal}`)
  handleActionSignal(gameAction.data.signal, 'device')
}, [settings.inputMode, gameAction, handleActionSignal]) // 🔥 添加inputMode依赖
```

#### 技术原理
1. **Early Return模式**：通过在`useEffect`开头检查`inputMode`，不符合条件时直接`return`，阻止后续监听器注册
2. **依赖数组更新**：添加`settings.inputMode`到依赖数组，确保模式切换时重新执行`useEffect`
3. **清理机制**：每次模式切换时，旧的监听器会被清理，新的监听器会根据当前模式重新注册

---

### 任务2: 优化和弦音频播放策略 ✅

#### 原实现
```typescript
// 固定音量0.3，固定持续时间1.5秒
if (audioInitialized && currentEvent.chord) {
  playChord(currentEvent.chord, 0.3, 1.5)
}
```

#### 优化方案（方案B：动态音量 + BPM适配）

**修改位置：249-261行**
```typescript
if (audioInitialized && currentEvent.chord) {
  // 🎵 根据连击数调整音量（连击越高，音量越大，最大0.6）
  const volume = Math.min(0.6, 0.3 + combo * 0.01)

  // 🎵 根据BPM计算和弦持续时间（每拍的长度）
  const bpm = timeline?.bpm || 120
  const beatDuration = 60 / bpm // 秒
  const chordDuration = beatDuration * 1.5 // 1.5拍的长度

  console.log(`🎵 播放和弦: ${currentEvent.chord}, 音量: ${volume.toFixed(2)}, 时长: ${chordDuration.toFixed(2)}s, BPM: ${bpm}`)
  playChord(currentEvent.chord, volume, chordDuration)
}
```

#### 优化亮点
1. **连击奖励**：
   - 基础音量：0.3
   - 每连击+1，音量增加0.01
   - 最大音量：0.6（连击30次时达到）
   - 效果：给予玩家正反馈，增强沉浸感

2. **BPM自适应**：
   - 公式：`chordDuration = (60 / BPM) * 1.5`
   - 示例：
     - BPM=120 → chordDuration=0.75秒
     - BPM=80 → chordDuration=1.125秒
     - BPM=160 → chordDuration=0.5625秒
   - 效果：和弦持续时间与歌曲节奏完美匹配，避免音符堆叠或间隔过大

3. **详细日志**：
   - 每次播放都记录和弦、音量、时长、BPM
   - 便于调试和性能优化

---

### 任务3: 增强输入模式指示器 ✅

#### 优化前（405-415行）
```typescript
<div className="flex items-center gap-2 text-xs px-3 py-1 rounded-full bg-black/30 border border-white/10">
  <div className={`w-2 h-2 rounded-full ${connectedDevices.length > 0 ? 'bg-green-400 animate-pulse' : 'bg-gray-400'}`} />
  <span className="text-gray-300">
    {connectedDevices.length > 0
      ? `智能鞋垫模式 (${connectedDevices.length} 设备)`
      : '键盘模式 (Q/W/E/R/T/Y)'}
  </span>
</div>
```

**问题**：逻辑不清晰，仅根据设备连接状态显示，忽略了`settings.inputMode`

#### 优化后（434-453行）
```typescript
<div className="flex items-center gap-2 text-xs px-3 py-1 rounded-full bg-black/30 border border-white/10">
  {settings.inputMode === 'insole' ? (
    <>
      {/* 🔥 智能鞋垫模式：区分连接/未连接状态 */}
      <div className={`w-2 h-2 rounded-full ${connectedDevices.length > 0 ? 'bg-green-400 animate-pulse' : 'bg-red-400 animate-pulse'}`} />
      <span className={connectedDevices.length > 0 ? 'text-green-300' : 'text-red-300'}>
        智能鞋垫模式 {connectedDevices.length > 0 ? `(${connectedDevices.length} 设备)` : '(未连接)'}
      </span>
    </>
  ) : (
    <>
      {/* 🔥 键盘模式：蓝色指示器 */}
      <div className="w-2 h-2 rounded-full bg-blue-400 animate-pulse" />
      <span className="text-blue-300">
        键盘模式 (Q/W/E/R/T/Y)
      </span>
    </>
  )}
</div>
```

#### 视觉改进
| 模式 | 状态 | 指示灯颜色 | 文字颜色 | 显示内容 |
|-----|------|-----------|---------|---------|
| 智能鞋垫 | 已连接 | 绿色闪烁 | 绿色 | `智能鞋垫模式 (2 设备)` |
| 智能鞋垫 | 未连接 | 红色闪烁 | 红色 | `智能鞋垫模式 (未连接)` |
| 键盘 | - | 蓝色闪烁 | 蓝色 | `键盘模式 (Q/W/E/R/T/Y)` |

---

## 测试Checklist

### 功能测试
- [ ] **键盘模式测试**
  - [ ] 在设置界面选择"键盘模式"
  - [ ] 启动游戏，按Q/W/E/R/T/Y键，应该正常触发判定
  - [ ] 查看浏览器控制台，应显示`⌨️ 键盘输入已启用`
  - [ ] 如果有鞋垫连接，踩踏应无反应（控制台显示`👟 设备输入已禁用（当前模式：键盘）`）
  - [ ] 指示器显示蓝色"键盘模式 (Q/W/E/R/T/Y)"

- [ ] **智能鞋垫模式测试**
  - [ ] 在设置界面连接鞋垫并选择"智能鞋垫模式"
  - [ ] 启动游戏，踩踏鞋垫应正常触发判定
  - [ ] 查看浏览器控制台，应显示`👟 设备输入: 信号X`
  - [ ] 按键盘按键应无反应（控制台显示`⌨️ 键盘输入已禁用（当前模式：智能鞋垫）`）
  - [ ] 指示器显示绿色"智能鞋垫模式 (2 设备)"或红色"智能鞋垫模式 (未连接)"

- [ ] **和弦音频测试**
  - [ ] 在Perfect/Good时应正确播放和弦
  - [ ] 观察控制台日志，确认音量和时长正确计算：
    ```
    🎵 播放和弦: Em, 音量: 0.30, 时长: 0.75s, BPM: 120
    🎵 播放和弦: C, 音量: 0.35, 时长: 0.75s, BPM: 120  // 连击5次后
    ```

- [ ] **连击增强测试**
  - [ ] 连续命中和弦，观察音量是否逐渐增大
  - [ ] 在连击30次时，音量应达到最大值0.6

- [ ] **BPM适配测试**
  - [ ] 测试不同BPM的歌曲（如80, 120, 160），确认和弦持续时间自动调整
  - [ ] 快歌（BPM>140）：和弦音短促
  - [ ] 慢歌（BPM<90）：和弦音悠长

### 边界测试
- [ ] 在游戏进行中切换浏览器标签页，返回后输入模式仍正常
- [ ] 设备断开后，控制台应显示警告，输入模式指示器变红
- [ ] 在键盘模式下按非Q/W/E/R/T/Y键，应无反应
- [ ] Miss时不播放和弦音频

### 性能测试
- [ ] 使用Chrome DevTools的Performance面板，确认无明显性能瓶颈
- [ ] 长时间游戏（5分钟+），确认无内存泄漏
- [ ] 快速切换输入模式，确认事件监听器正确清理

---

## 关键代码位置

| 功能 | 行号 | 说明 |
|-----|------|------|
| 键盘输入逻辑 | 264-290 | 添加`inputMode`检查 |
| 设备输入逻辑 | 292-304 | 添加`inputMode`检查 |
| 和弦音频播放 | 249-261 | 动态音量 + BPM适配 |
| 输入模式指示器 | 434-453 | 区分模式并显示状态 |

---

## 调试技巧

### 查看控制台日志
启动游戏后，打开浏览器控制台（F12），应看到：

**键盘模式**：
```
⌨️ 键盘输入已启用
👟 设备输入已禁用（当前模式：键盘）
⌨️ 键盘输入: Q → 信号1
✅ PERFECT! 信号:1, 和弦:Em, 时间差:50ms
🎵 播放和弦: Em, 音量: 0.30, 时长: 0.75s, BPM: 120
```

**智能鞋垫模式**：
```
⌨️ 键盘输入已禁用（当前模式：智能鞋垫）
👟 设备输入: 信号2
✅ GOOD! 信号:2, 和弦:C, 时间差:100ms
🎵 播放和弦: C, 音量: 0.32, 时长: 0.75s, BPM: 120
```

### 模拟设备输入（调试用）
在浏览器控制台执行以下代码，手动触发设备输入：
```javascript
// 模拟设备发送信号3（踏左脚）
window.dispatchEvent(new CustomEvent('deviceaction', {
  detail: { signal: 3 }
}))
```

---

## 后续优化建议

### 1. 添加错误音效（可选）
在Miss时播放不和谐音效，增强反馈：
```typescript
if (accuracy === 'miss') {
  // TODO: 实现错误音效
  // playErrorSound()
}
```

### 2. 音量曲线优化
当前线性增长可能不够"爽快"，可以改为对数曲线：
```typescript
const volume = Math.min(0.6, 0.3 + Math.log10(combo + 1) * 0.15)
```

### 3. 添加设备延迟补偿
蓝牙设备可能有延迟，可添加可调节的延迟补偿：
```typescript
const deviceLatency = settings.deviceLatency || 0 // 毫秒
const adjustedTime = currentTimeMs + deviceLatency
```

### 4. 可视化设备信号强度
在调试模式显示实时压力值：
```typescript
{process.env.NODE_ENV === 'development' && (
  <div className="fixed bottom-4 right-4 bg-black/80 p-2 text-xs">
    <div>设备: {connectedDevices[0]?.id}</div>
    <div>压力: {gameAction?.data.footPressure}</div>
    <div>延迟: {gameAction?.data.latency}ms</div>
  </div>
)}
```

---

## 相关文档
- 产品需求：`/docs/产品需求v2.md`
- 设备连接技术：`/docs/智能鞋蓝牙连接-React-WebAPI复用文档.md`
- 类型定义：`/types/sensor.ts`
- 设备上下文：`/contexts/DeviceContext.tsx`

---

## 修改记录
| 日期 | 修改内容 | 修改人 |
|-----|---------|-------|
| 2025-10-13 | 初始版本：完成输入模式切换、音频优化、UI增强 | Claude Code |
