# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

**重要:中文回答所有问题。**

## 项目概述

这是一个名为"音乐英雄"的音乐节奏游戏应用,允许用户通过**智能鞋垫**或**键盘**演奏和弦来跟随音乐。项目正在从v1版本(键盘单一输入)重构为**v2版本**(智能鞋垫体感交互+新数据格式),使用Next.js + React + Web Bluetooth API技术栈。

### 重构关键变更 (v1 → v2)

根据`docs/产品需求v2.md`的规划:

1. **输入方式扩展**
   - v1: 键盘单一输入(Q/W/E/R/T/Y)
   - v2: **智能鞋垫(默认) + 键盘(备用)** 双模式

2. **数据格式迁移**
   - v1: `sections`为数组,每个section包含`lineNumber`和`chords`数组
   - v2: `sections`为**对象**,键为时间轴标识(如`"009a"`, `"010b"`),支持精确的毫秒级时间计算

3. **动作映射系统**
   - 定义6种脚部动作对应6个游戏信号:
     - 点左脚(1) → ↖  | 点右脚(2) → ↗
     - 踏左脚(3) → ⬅ | 踏右脚(4) → ➡
     - 跺左脚(5) → ↙ | 跺右脚(6) → ↘

4. **新增核心模块**
   - 蓝牙服务层(`BluetoothService`): Web Bluetooth API封装
   - 传感器处理层(`SensorProcessor`): 16路压力+IMU数据分析
   - 设备上下文(`DeviceContext`): React Context管理设备状态
   - 游戏事件时间轴: 基于BPM和时间key生成精确触发时间

5. **歌曲管理革新**
   - 取消静态`songlist01.json`,改为动态扫描`/data/`目录
   - 支持歌曲"热插拔",无需修改代码即可添加新歌

## 技术栈

- **前端框架**: Next.js 14.2.16 (App Router)
- **UI框架**: React 18 with TypeScript
- **样式系统**: Tailwind CSS 4.1.9 + shadcn/ui组件库
- **状态管理**: React useState + Context (设备状态管理)
- **音频处理**: Web Audio API
- **设备通信**: **Web Bluetooth API** (智能鞋垫连接)
- **构建工具**: Next.js内置构建系统
- **包管理**: pnpm

## 开发命令

```bash
# 开发模式
pnpm dev

# 构建应用
pnpm build

# 代码检查
pnpm lint

# 启动生产版本
pnpm start
```

## 应用架构

### 目录结构
```
chord/
├── app/                        # Next.js App Router
│   └── page.tsx               # 主应用状态机 (library → setup → playing → results)
├── components/                # React组件
│   ├── ui/                    # shadcn/ui基础组件库
│   ├── song-library.tsx       # 歌曲库
│   ├── song-setup-screen.tsx  # [V2重构] 设置界面(新增设备连接模块)
│   ├── game-screen.tsx        # [V2重构] 游戏主界面(新增动作提示视觉)
│   └── result-screen.tsx      # 结果界面
├── lib/                       # 核心逻辑
│   ├── audio.ts               # 音频合成器和管理器
│   └── songData.ts            # [V2重构] 歌曲数据处理(新格式解析+时间轴转换)
├── services/                  # [V2新增] 设备服务层
│   ├── BluetoothService.ts    # Web Bluetooth API封装
│   └── SensorProcessor.ts     # 传感器数据分析+动作识别
├── contexts/                  # [V2新增] 状态管理
│   └── DeviceContext.tsx      # 设备连接状态、传感器数据、游戏动作
├── types/                     # [V2新增] TypeScript类型定义
│   └── sensor.ts              # 传感器、设备、游戏动作类型
├── hooks/                     # 自定义React Hooks
├── data/                      # 歌曲数据
│   ├── songlist01.json        # [V2可选] 歌单列表(可改为动态扫描)
│   └── *.json                # 歌曲详细数据(新格式)
├── docs/                      # [V2新增] 项目文档
│   ├── 产品需求v2.md          # **核心需求文档**
│   └── 智能鞋蓝牙连接-React-WebAPI复用文档.md  # **技术实现指南**
├── public/                    # 静态资源
└── reference/                 # 原版实现参考
```

### 核心组件架构

**主应用流程** (app/page.tsx):
```
GameState状态机: library → setup → playing → results
                    ↑                         ↓
                    └─────────────────────────┘
```

**V2新增数据流**:
```
智能鞋设备
  ↓ (Web Bluetooth API)
BluetoothService (数据包解析)
  ↓
SensorProcessor (动作识别)
  ↓
DeviceContext (React State)
  ↓
GameScreen (游戏逻辑判定)
```

### UI组件系统

基于shadcn/ui构建,使用:
- **Radix UI** 作为无头组件基础
- **class-variance-authority (cva)** 管理组件变体
- **clsx + tailwind-merge** 处理类名合并
- **Lucide React** 图标库

所有UI组件都预配置了统一的设计系统(New York风格)

## 重要文件说明

### 核心业务文件
- **app/page.tsx**: 主应用入口,游戏状态机管理(library → setup → playing → results)
- **lib/audio.ts**: 音频系统核心,包含和弦合成器和音频管理器
- **lib/songData.ts**: [V2重构] 歌曲数据加载、新格式解析、时间轴转换、调式转换
- **data/songlist01.json**: 歌单列表数据
- **data/*.json**: 各歌曲的详细数据(和弦、歌词、时间轴等)

### V2新增核心文件
- **services/BluetoothService.ts**: 蓝牙设备连接、数据接收、数据包解析
- **services/SensorProcessor.ts**: 压力数据分析、动作识别(点/踏/跺)
- **contexts/DeviceContext.tsx**: 设备状态、传感器数据、游戏动作的React Context
- **types/sensor.ts**: 传感器数据、设备信息、游戏动作的TypeScript类型定义

### 配置和参考文件
- **docs/产品需求v2.md**: **最重要** - 详细的产品设计文档,定义了所有新功能
- **docs/智能鞋蓝牙连接-React-WebAPI复用文档.md**: **技术参考** - 完整的蓝牙连接实现指南
- **reference/music-hero-app (1).html**: 原版HTML实现作为参考
- **components.json**: shadcn/ui配置文件
- **lib/utils.ts**: 通用工具函数(主要是cn函数用于类名合并)

### 关键工具函数 (lib/songData.ts)

**V1遗留函数** (需要兼容):
- `loadSongList()`: 加载歌单列表
- `loadSongDetail(songId)`: 加载特定歌曲的详细数据
- `convertSongDetailToGameFormat()`: 将歌曲数据转换为游戏格式
- `transposeSongToKey(song, targetKey)`: 转换歌曲调式
- `generateChordKeyMapping(chords)`: 生成和弦到键盘键的映射

**V2新增函数** (根据产品需求v2.md):
- `parseSongFile(jsonContent)`: 解析新版JSON格式,验证必需字段
- `generateGameTimeline(songData)`: 根据BPM和时间key生成游戏事件队列(毫秒级精度)
- `scanSongDirectory()`: 动态扫描`/data/`目录,生成歌曲列表

## 开发注意事项

### 通用规范
1. **客户端组件**: 主应用使用`"use client"`指令,因为需要浏览器API和状态管理
2. **音频处理**: 使用Web Audio API,必须在用户交互后初始化音频上下文
3. **类型安全**: 使用TypeScript,确保类型定义准确
4. **组件模式**: 遵循shadcn/ui的组件模式和变体系统
5. **响应式设计**: 使用Tailwind CSS响应式类,考虑移动端体验
6. **路径别名**: 使用`@/`别名引用项目根目录下的文件
7. **包管理器**: 项目使用pnpm (v9.3.0),不要使用npm或yarn安装依赖

### V2特定注意事项

#### 1. Web Bluetooth API限制
- **HTTPS要求**: 只能在HTTPS或localhost环境使用
- **用户手势触发**: `requestDevice()`必须在用户点击等交互事件中调用,不能自动扫描
- **浏览器兼容性**: Chrome 56+, Edge 79+, Opera 43+ (不支持Firefox/Safari)
- 参考文档: `docs/智能鞋蓝牙连接-React-WebAPI复用文档.md`

#### 2. 数据格式双轨支持
在过渡期,代码需要同时支持旧格式(数组)和新格式(对象):
```typescript
// 旧格式检测
if (Array.isArray(songDetail.sections)) {
  // 兼容处理
}
// 新格式检测
else if (typeof songDetail.sections === 'object') {
  // 新逻辑
}
```

#### 3. 设备状态管理
使用`DeviceContext`统一管理:
- 设备列表(`devices`)
- 连接状态(`connectedDevices`)
- 实时传感器数据(`sensorData`)
- 识别的游戏动作(`gameAction`)

#### 4. 时间轴计算精度
新格式的时间key解析:
```typescript
// 示例: "010b" 表示第10小节的后半段
const barNumber = parseInt(key.substring(0, 3)); // 10
const beatOffset = key.includes('b') ? 2 : 0;    // b表示从第2拍开始
const eventTime = (barNumber - 1) * 4 + beatOffset) * (60000 / bpm);
```

#### 5. 动作映射规则
根据`产品需求v2.md`的定义:
- 脚掌压力增大 → 点脚(1或2)
- 脚掌+脚跟同时增大 → 踏脚(3或4)
- 脚跟压力增大 → 跺脚(5或6)
- 左右脚通过设备ID或元数据中的`isLeftFoot`区分

## 输入模式系统

### 键盘模式 (备用/调试)
继承V1设计:
- Q → 信号1 (第一个和弦 / 点左脚)
- W → 信号2 (第二个和弦 / 点右脚)
- E → 信号3 (第三个和弦 / 踏左脚)
- R → 信号4 (第四个和弦 / 踏右脚)
- T → 信号5 (第五个和弦 / 跺左脚)
- Y → 信号6 (第六个和弦 / 跺右脚)

### 智能鞋垫模式 (主要)
6种动作对应6个信号:

| 动作 | 信号 | 图标 | 检测条件 |
|-----|------|------|---------|
| 点左脚 | 1 | ↖ | 左脚脚掌压力增大(>50) |
| 点右脚 | 2 | ↗ | 右脚脚掌压力增大(>50) |
| 踏左脚 | 3 | ⬅ | 左脚脚掌+脚跟同时增大(>80) |
| 踏右脚 | 4 | ➡ | 右脚脚掌+脚跟同时增大(>80) |
| 跺左脚 | 5 | ↙ | 左脚脚跟压力增大(>30) |
| 跺右脚 | 6 | ↘ | 右脚脚跟压力增大(>30) |

**压力传感器布局** (16路):
```
前脚掌 (0-7):
┌─────────────┐
│  0  1  2  3 │
│  4  5  6  7 │
└─────────────┘
中足 (8-9):
┌─────────────┐
│     8    9  │
└─────────────┘
脚跟 (10-15):
┌─────────────┐
│ 10 11 12    │
│ 13 14 15    │
└─────────────┘
```

## 数据结构

### 核心游戏类型 (app/page.tsx)

**歌曲类型**:
```typescript
type Song = {
  id: string              // 唯一标识符
  title: string           // 歌曲名
  artist: string          // 艺术家
  bpm: number            // 节拍每分钟
  key: string            // 调式
  chords: string[]       // 和弦数组
  duration: number       // 持续时间(秒)
  difficulty: "easy" | "medium" | "hard"  // 难度等级
  coverImage: string     // 封面图片URL
}
```

**游戏设置类型**:
```typescript
type GameSettings = {
  key: string                    // 调式
  bpm: number                    // 速度
  includeDrums: boolean          // 是否包含鼓点
  includeBass: boolean           // 是否包含低音
  lyricsScrollSpeed: number      // 歌词滚动速度 (0.5-3.0)
  chordMode: "auto" | "manual"   // 和弦模式
  inputMode: "insole" | "keyboard"  // [V2新增] 输入模式
}
```

**游戏结果类型**:
```typescript
type GameResult = {
  score: number          // 总分
  accuracy: number       // 准确率
  combo: number         // 最大连击数
  grade: "SSS" | "SS" | "S" | "A" | "B" | "C"  // 评级
}
```

### V2歌曲数据格式 (新格式)

**歌单列表格式** (`/data/songlist01.json`):
```typescript
interface SongListItem {
  id: string          // 歌曲ID,用于加载详细数据
  title: string       // 歌曲名称
  artist: string      // 艺术家
  bpm: number         // 节拍速度
  genre: string       // 音乐风格
  instruments: string // 推荐演奏乐器
  difficulty: string  // 难度等级 (如 "Lv.3")
  order: number       // 显示顺序
}
```

**歌曲详细数据格式** (`/data/{songId}.json` - 新格式):
```typescript
interface SongData {
  songName: string
  singer: string
  bpm: number
  difficultyLevel: string
  hasChordScore: boolean
  hasDrumScore: boolean
  sections: {
    [key: string]: SectionEvent  // 键为时间标识,如 "009a", "010b"
  }
}

interface SectionEvent {
  lyrics: LyricInfo
  chord: string          // 和弦名称,如 "Em", "C"
  hat?: string          // [暂不使用] 保留字段
  drum?: string         // [暂不使用] 保留字段
}

interface LyricInfo {
  content: string       // 歌词内容
  sequence: string      // 序列号 "001", "002", etc.
  before?: string        // 歌词上方的补充文字
}
```

**时间key命名规则**:
- `"009"` 或 `"009a"`: 完整小节或小节前半段(第0-1拍)
- `"009b"`: 小节后半段(第2-3拍)
- 计算公式: `triggerTime = (barNumber - 1) * 4 + beatOffset) * millisecondsPerBeat`

### V2游戏事件时间轴 (新增)

```typescript
interface GameEvent {
  triggerTime: number     // 事件触发的绝对时间戳(毫秒)
  actionSignal: number    // 动作信号(1-6),由和弦映射而来
  chord: string          // 原始和弦名称,如 "Em"
  lyricContent: string   // 当前事件对应的歌词片段
  lyricSequence: string  // 歌词行号
}
```

### V2设备相关类型 (types/sensor.ts)

```typescript
/** 设备信息 */
interface DeviceInfo {
  id: string
  name: string
  type: 'left' | 'right'
  connected: boolean
  device?: BluetoothDevice
  server?: BluetoothRemoteGATTServer
  characteristic?: BluetoothRemoteGATTCharacteristic
}

/** 传感器数据 */
interface SensorData {
  timestamp: Date
  deviceId: string
  pressureSensors: number[]      // 16个压力值
  imuData: IMUData              // 加速度+陀螺仪
  processed: boolean
  signalType: string
  qualityScore: number
  rawData?: Uint8Array
  tags: string[]
  metadata: Record<string, any>
}

/** 游戏动作 */
interface GameAction {
  id: string
  actionType: GameActionType     // 'tap' | 'drum' | 'complexChord'
  timestamp: Date
  data: {
    signal: number               // 1-6的信号值
    reason: string
    isLeftFoot?: boolean
    footPressure?: number
    heelPressure?: number
  }
  deviceId: string
  confidence: number
}
```

## 组件开发规范

### shadcn/ui组件使用
- 使用`@/components/ui`中的基础组件作为构建块
- 通过`cva`定义组件变体,保持设计系统一致性
- 使用`cn()`函数合并类名

### 新组件创建
```bash
# 添加新的shadcn/ui组件
npx shadcn-ui@latest add [component-name]

# 组件模式示例
import { cn } from "@/lib/utils"
import { cva, type VariantProps } from "class-variance-authority"

const myComponentVariants = cva("base-classes", {
  variants: { /* 变体定义 */ }
})
```

### 音频功能开发

**音频系统架构** (lib/audio.ts):

核心类:
- `ChordSynth`: 和弦合成器,使用Web Audio API合成吉他音色
  - 支持10种基本和弦: C, G, Am, F, Em, D, Dm, Bm, E, A
  - 使用多振荡器 + ADSR包络 + 打击感模拟真实吉他音色
  - `playChord(chordName, volume, duration)`: 播放指定和弦
  - `playMetronome(tempo)`: 播放节拍器节拍

- `AudioManager`: 单例模式音频上下文管理器
  - `initialize()`: 初始化音频上下文(需要用户交互触发)
  - `getChordSynth()`: 获取和弦合成器实例
  - `isReady()`: 检查音频系统是否就绪

- `useAudio()`: React Hook,提供音频功能的便捷接口
  ```typescript
  const { initializeAudio, playChord, isAudioReady } = useAudio()
  ```

**重要注意事项**:
- 音频上下文必须在用户交互(如点击按钮)后才能初始化
- 使用`AudioManager.getInstance()`获取全局单例
- 参考`reference/music-hero-app (1).html`了解原始音频合成逻辑

### V2蓝牙功能开发

**蓝牙服务架构** (services/BluetoothService.ts):

核心方法:
- `requestDevice()`: 请求设备连接(必须由用户手势触发)
- `connectDevice(deviceInfo)`: 连接GATT服务器并启动数据监听
- `disconnectDevice(deviceId)`: 断开设备连接
- `onData(callback)`: 设置传感器数据回调
- `onDeviceState(callback)`: 设置设备状态变化回调

**传感器处理架构** (services/SensorProcessor.ts):

核心方法:
- `processSensorData(sensorData)`: 分析传感器数据并识别动作
- `setPressureThresholds(thresholds)`: 动态调整压力阈值
- `onAction(callback)`: 设置动作识别回调

**设备上下文使用** (contexts/DeviceContext.tsx):
```typescript
const {
  devices,              // 所有设备列表
  connectedDevices,     // 已连接设备列表
  sensorData,           // 最新传感器数据
  gameAction,           // 最新游戏动作
  isSupported,          // 是否支持Web Bluetooth
  requestDevice,        // 请求设备连接
  connectDevice,        // 连接设备
  disconnectDevice,     // 断开设备
  setPressureThresholds // 设置压力阈值
} = useDevice();
```

**BLE配置常量**:
```typescript
const BLE_CONFIG = {
  SERVICE_UUID: '6e400001-b5a3-f393-e0a9-e50e24dcca9e',      // Nordic UART Service
  TX_CHARACTERISTIC_UUID: '6e400003-b5a3-f393-e0a9-e50e24dcca9e',  // 设备→浏览器
  RX_CHARACTERISTIC_UUID: '6e400002-b5a3-f393-e0a9-e50e24dcca9e',  // 浏览器→设备
  DEVICE_NAMES: {
    LEFT: 'Smart_Inshoes_L',
    RIGHT: 'Smart_Inshoes_R',
  },
};
```

**数据包格式**:
```
┌─────────┬────────┬────────────────────────────┐
│ 帧头    │ 2字节  │ 0xA55A (大端)               │
│ 版本号  │ 1字节  │ 协议版本                    │
│ 长度    │ 2字节  │ 负载长度(大端)               │
│ 指令码  │ 2字节  │ 0x0001 (大端)               │
│ 数据负载│ N字节  │ 5帧数据(每帧44字节)          │
│ 校验码  │ 1字节  │ CRC8                        │
└─────────┴────────┴────────────────────────────┘
```

**完整技术细节**: 参考`docs/智能鞋蓝牙连接-React-WebAPI复用文档.md`

## V2实现路线图

根据`docs/产品需求v2.md`,按以下顺序实现:

### 阶段1: 基础设施搭建
- [ ] 创建TypeScript类型定义(`types/sensor.ts`)
- [ ] 实现BluetoothService核心类
- [ ] 实现SensorProcessor核心类
- [ ] 创建DeviceContext状态管理

### 阶段2: 数据层重构
- [ ] 在`lib/songData.ts`中新增`parseSongFile()`解析新格式
- [ ] 实现`generateGameTimeline()`生成事件时间轴
- [ ] 实现动态歌单加载(`scanSongDirectory()`)
- [ ] 确保向后兼容旧格式

### 阶段3: UI组件改造
- [ ] 重构`SongSetupScreen`:新增设备连接模块和输入模式选择
- [ ] 重构`GameScreen`:新增动作图标提示和节拍闪烁效果
- [ ] 创建设备连接UI组件
- [ ] 创建传感器可视化组件(用于调试)

### 阶段4: 游戏逻辑集成
- [ ] 在`GameScreen`中集成双输入模式(鞋垫+键盘)
- [ ] 实现基于时间轴的精确判定逻辑
- [ ] 实现Perfect/Good/Miss判定窗口
- [ ] 集成实时反馈(连击、评级等)

### 阶段5: 测试与优化
- [ ] 使用真实设备测试连接稳定性
- [ ] 调整压力阈值以优化动作识别准确率
- [ ] 性能优化(内存管理、事件监听清理)
- [ ] 兼容性测试(Chrome/Edge/Opera)

## Development Guidelines
## Important Reminders

**NEVER**:
- Use `--no-verify` to bypass commit hooks
- Disable tests instead of fixing them
- Commit code that doesn't compile
- Make assumptions - verify with existing code
- Call `requestDevice()` automatically without user gesture (Web Bluetooth API restriction)

**ALWAYS**:
- Commit working code incrementally
- Update plan documentation as you go
- Learn from existing implementations
- Stop after 3 failed attempts and reassess
- Test on HTTPS or localhost when using Web Bluetooth API
- Refer to `docs/产品需求v2.md` for product requirements
- Refer to `docs/智能鞋蓝牙连接-React-WebAPI复用文档.md` for technical implementation details
- 要擅长于做技术调研（对于太复杂的问题），总结分阶段写在技术调研.md
- 好好生成修改的todolist到 codingList.md中，section 1 ，2，3，4....
- 记录每次修改的总结 到 CHANGELOG.md 从上往下写，一般也只读前几条或者检索标题，section 1 ，2，3，4....


## 快速参考

### 关键文档路径
- 产品需求: `docs/产品需求v2.md`
- 技术实现: `docs/智能鞋蓝牙连接-React-WebAPI复用文档.md`
- 原版参考: `reference/music-hero-app (1).html`

### 核心概念速查
- **判定窗口**: Perfect(±70ms), Good(±120ms), Miss(超出窗口或动作不匹配)
- **压力阈值**: 点脚(50), 踏脚(80), 跺脚(30) - 可在`SensorProcessor`中调整
- **BPM转毫秒**: `millisecondsPerBeat = 60000 / bpm`
- **时间key解析**: `"010b"` = 第10小节后半段 = `(10-1)*4 + 2`拍
- **设备命名**: `Smart_Inshoes_L` (左脚), `Smart_Inshoes_R` (右脚)

### 常见任务
- 添加新歌曲: 将JSON放入`data/`,使用新格式(sections为对象)
- 调整动作灵敏度: 修改`SensorProcessor.setPressureThresholds()`
- 调试蓝牙连接: 查看浏览器控制台的数据包日志
- 切换输入模式: 在`SongSetupScreen`的"输入模式"单选框中切换

### 浏览器要求
- 开发环境: Chrome DevTools → `chrome://inspect`
- 生产环境: 必须部署到HTTPS域名
- 不支持: Firefox (需手动启用实验性功能), Safari (完全不支持)

---

**文档版本**: v2.0
**最后更新**: 2025-01
**维护者**: Music Hero Development Team
