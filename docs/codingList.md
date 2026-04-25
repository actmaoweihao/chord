# 编码任务清单 V2

> **版本**: V2.0 - 智能鞋垫体感重构
> **最后更新**: 2025-01-13
> **参考文档**: `docs/产品需求v2.md`

---

## Section 15: DJ演奏页禁滚动与超出裁切（2026-04-25）
### 任务概述
去除 DJ 演奏模式右侧滚动条，页面改为不可滑动，超出底部的内容直接裁切，行为对齐“晴天+鼓”演奏页的单屏模式。

### 任务清单
- [x] 在 `PerformanceDjMode` 挂载时锁定 `html/body` 滚动，卸载时恢复
- [x] DJ 页面容器补充整屏高度约束（`height: 100svh`）与 `box-sizing: border-box`
- [x] 页面容器增加 `overscroll-behavior: none`
- [x] 主布局高度从 `100svh` 改为基于容器的 `100%` 计算，避免页面级滚动
- [x] 保持现有 12 键布局与右侧上移策略不变

---

## Section 1: 基础设施搭建 (Foundation Infrastructure)

### 1.1 TypeScript类型定义 ✅

#### 任务1.1.1: 创建传感器数据类型 ✅
- [x] 创建`types/sensor.ts`文件
- [x] 定义`SensorData`接口(16路压力+IMU数据)
- [x] 定义`IMUData`接口(加速度+陀螺仪)
- [x] 定义`GameActionType`枚举(tap/drum/complexChord)
- [x] 定义`GameAction`接口(动作信号1-6)
- **文件**: `types/sensor.ts`
- **参考**: `docs/智能鞋蓝牙连接-React-WebAPI复用文档.md` 第256-313行

#### 任务1.1.2: 创建设备信息类型 ✅
- [x] 定义`DeviceInfo`接口(设备ID、名称、连接状态)
- [x] 定义BLE相关类型(BluetoothDevice、GATT接口)
- [x] 定义`DeviceType`类型('left' | 'right')
- **文件**: `types/sensor.ts`
- **参考**: `docs/智能鞋蓝牙连接-React-WebAPI复用文档.md` 第314-324行

#### 任务1.1.3: 创建BLE配置常量 ✅
- [x] 创建`config/ble.ts`文件
- [x] 定义`BLE_CONFIG`对象(SERVICE_UUID、TX/RX_CHARACTERISTIC_UUID)
- [x] 定义设备名称常量(Smart_Inshoes_L/R)
- **文件**: `config/ble.ts`
- **参考**: `docs/智能鞋蓝牙连接-React-WebAPI复用文档.md` 第154-172行

---

### 1.2 蓝牙服务类实现

#### 任务1.2.1: BluetoothService基础结构 ⏳
- [ ] 创建`services/BluetoothService.ts`文件
- [ ] 定义类的基本结构
- [ ] 初始化内部状态(devices Map、dataBuffers Map)
- [ ] 检查浏览器Web Bluetooth API支持
- **文件**: `services/BluetoothService.ts`
- **参考**: `docs/智能鞋蓝牙连接-React-WebAPI复用文档.md` 第326-348行
- **注意事项**:
  - 必须在HTTPS或localhost环境运行
  - Chrome 56+, Edge 79+, Opera 43+

#### 任务1.2.2: 设备扫描与连接 ⏳
- [ ] 实现`requestDevice()`方法(必须由用户手势触发)
- [ ] 实现`connectDevice(deviceInfo)`方法
- [ ] 连接GATT服务器
- [ ] 获取Primary Service和Characteristic
- [ ] 监听`gattserverdisconnected`事件
- **文件**: `services/BluetoothService.ts`
- **参考**: `docs/智能鞋蓝牙连接-React-WebAPI复用文档.md` 第354-438行
- **注意事项**:
  - `requestDevice()`必须在用户交互事件(如点击)中调用
  - 使用`namePrefix: 'Smart_Inshoes'`过滤设备

#### 任务1.2.3: 数据接收与缓冲 ⏳
- [ ] 实现`startNotifications()`启动数据通知
- [ ] 实现`handleDataReceived()`处理数据
- [ ] 实现`addToBuffer()`添加数据到缓冲区
- [ ] 实现`processBuffer()`处理完整数据包
- **文件**: `services/BluetoothService.ts`
- **参考**: `docs/智能鞋蓝牙连接-React-WebAPI复用文档.md` 第440-571行
- **注意事项**:
  - 数据可能分片到达，需要缓冲拼接
  - 检查帧头0xA55A确认完整数据包

#### 任务1.2.4: 数据包解析 ⏳
- [ ] 实现`parseDataPacket()`解析BLE数据包
- [ ] 验证帧头(0xA55A)、版本号、长度
- [ ] 实现`verifyCRC8()`校验CRC8
- [ ] 实现`parseSamplingData()`解析采样数据
- [ ] 实现`parseFrames()`解析5帧传感器数据
- **文件**: `services/BluetoothService.ts`
- **参考**: `docs/智能鞋蓝牙连接-React-WebAPI复用文档.md` 第573-746行
- **数据包格式**:
  ```
  [帧头2B][版本1B][长度2B][指令2B][负载NB][校验1B]
  负载: 5帧数据 每帧44字节 = [32B压力][6B加速度][6B陀螺仪]
  ```

#### 任务1.2.5: 辅助方法实现 ⏳
- [ ] 实现`disconnectDevice(deviceId)`断开连接
- [ ] 实现`getDevices()`获取所有设备
- [ ] 实现`getConnectedDevices()`获取已连接设备
- [ ] 实现`onData(callback)`设置数据回调
- [ ] 实现`onDeviceState(callback)`设置状态回调
- [ ] 实现`detectDeviceType(name)`识别左右脚
- **文件**: `services/BluetoothService.ts`
- **参考**: `docs/智能鞋蓝牙连接-React-WebAPI复用文档.md` 第468-797行

---

### 1.3 传感器处理类实现

#### 任务1.3.1: SensorProcessor基础结构 ⏳
- [ ] 创建`services/SensorProcessor.ts`文件
- [ ] 定义压力阈值配置(点50/踏80/跺30)
- [ ] 创建`lastSensorData` Map缓存历史数据
- [ ] 定义动作识别回调接口
- **文件**: `services/SensorProcessor.ts`
- **参考**: `docs/智能鞋蓝牙连接-React-WebAPI复用文档.md` 第800-818行

#### 任务1.3.2: 压力数据分析 ⏳
- [ ] 实现`analyzePressure(sensorData)`分析压力
- [ ] 计算脚掌压力(传感器0-7求和)
- [ ] 计算脚跟压力(传感器10-15求和)
- [ ] 计算总压力(所有传感器求和)
- [ ] 返回压力分析结果对象
- **文件**: `services/SensorProcessor.ts`
- **参考**: `docs/智能鞋蓝牙连接-React-WebAPI复用文档.md` 第842-873行
- **传感器布局**:
  ```
  前脚掌(0-7) | 中足(8-9) | 脚跟(10-15)
  ```

#### 任务1.3.3: 动作识别逻辑 ⏳
- [ ] 实现`identifyAction(currentData, pressureAnalysis)`识别动作
- [ ] 计算压力变化(当前帧 - 上一帧)
- [ ] 判定点脚(脚掌压力变化>50)
- [ ] 判定踏脚(脚掌+脚跟变化>80)
- [ ] 判定跺脚(脚跟压力变化>30)
- [ ] 区分左右脚(根据`isLeftFoot`来自数据包)
- [ ] 生成GameAction对象(signal 1-6)
- **文件**: `services/SensorProcessor.ts`
- **参考**: `docs/智能鞋蓝牙连接-React-WebAPI复用文档.md` 第877-955行
- **动作映射**:
  ```
  点左脚(1) ↖ | 点右脚(2) ↗
  踏左脚(3) ⬅ | 踏右脚(4) ➡
  跺左脚(5) ↙ | 跺右脚(6) ↘
  ```

#### 任务1.3.4: 辅助工具方法 ⏳
- [ ] 实现`createEmptyAction()`创建空动作
- [ ] 实现`calculateConfidence()`计算置信度
- [ ] 实现`setPressureThresholds()`动态调整阈值
- [ ] 实现`getThresholds()`获取当前阈值
- [ ] 实现`resetHistory()`清空历史数据
- [ ] 实现`onAction(callback)`设置动作回调
- **文件**: `services/SensorProcessor.ts`
- **参考**: `docs/智能鞋蓝牙连接-React-WebAPI复用文档.md` 第957-1028行

---

### 1.4 状态管理层实现

#### 任务1.4.1: DeviceContext创建 ⏳
- [ ] 创建`contexts/DeviceContext.tsx`文件
- [ ] 定义`DeviceContextType`接口
- [ ] 创建`DeviceContext`(使用`createContext`)
- [ ] 实现`DeviceProvider`组件
- **文件**: `contexts/DeviceContext.tsx`
- **参考**: `docs/智能鞋蓝牙连接-React-WebAPI复用文档.md` 第1037-1059行

#### 任务1.4.2: 状态初始化 ⏳
- [ ] 创建`BluetoothService`单例
- [ ] 创建`SensorProcessor`实例
- [ ] 定义状态:`devices`, `sensorData`, `gameAction`, `isSupported`
- [ ] 使用`useEffect`设置服务回调
- **文件**: `contexts/DeviceContext.tsx`
- **参考**: `docs/智能鞋蓝牙连接-React-WebAPI复用文档.md` 第1060-1104行

#### 任务1.4.3: Context方法封装 ⏳
- [ ] 实现`requestDevice()`封装
- [ ] 实现`connectDevice(deviceId)`封装
- [ ] 实现`disconnectDevice(deviceId)`封装
- [ ] 实现`setPressureThresholds()`封装
- [ ] 计算`connectedDevices`派生状态
- **文件**: `contexts/DeviceContext.tsx`
- **参考**: `docs/智能鞋蓝牙连接-React-WebAPI复用文档.md` 第1106-1136行

#### 任务1.4.4: useDevice Hook ⏳
- [ ] 实现`useDevice()`自定义Hook
- [ ] 检查Context是否存在(防止误用)
- [ ] 返回Context值
- [ ] 导出`useDevice`供组件使用
- **文件**: `contexts/DeviceContext.tsx`
- **参考**: `docs/智能鞋蓝牙连接-React-WebAPI复用文档.md` 第1157-1163行

---

## Section 2: 数据层重构 (Data Layer Refactoring)

### 2.1 新版歌曲数据格式解析

#### 任务2.1.1: 歌曲格式类型定义 ⏳
- [ ] 在`lib/songData.ts`中定义`SongData`接口(新格式)
- [ ] 定义`SectionEvent`接口(lyrics + chord)
- [ ] 定义`LyricInfo`接口(content + sequence + above)
- [ ] 定义`sections`为对象类型`{ [key: string]: SectionEvent }`
- **文件**: `lib/songData.ts`
- **参考**: `docs/产品需求v2.md` 第317-348行
- **注意事项**: sections从数组改为对象，key为时间标识如"009a"、"010b"

#### 任务2.1.2: parseSongFile函数实现 ⏳
- [ ] 实现`parseSongFile(jsonContent: string): SongData`
- [ ] 使用`JSON.parse()`解析字符串
- [ ] 校验必需字段:`songName`, `singer`, `bpm`, `sections`
- [ ] 验证`bpm`为有效数字
- [ ] 验证`sections`为对象类型
- [ ] 抛出详细的错误信息
- [ ] 返回类型化的`SongData`对象
- **文件**: `lib/songData.ts`
- **参考**: `docs/产品需求v2.md` 第345-353行
- **注意**: 失败时抛出错误以便上层捕获

#### 任务2.1.3: 向后兼容旧格式 ⏳
- [ ] 检测`sections`类型(`Array.isArray`判断)
- [ ] 旧格式(数组)时执行向后兼容处理
- [ ] 新格式(对象)时执行新逻辑
- [ ] 提供过渡期的兼容性提示
- **文件**: `lib/songData.ts`
- **备注**: 在过渡期需要同时支持两种格式

---

### 2.2 游戏事件时间轴生成

#### 任务2.2.1: GameEvent类型定义 ⏳
- [ ] 在`types/game.ts`(或`lib/songData.ts`)中定义`GameEvent`接口
- [ ] 字段:`triggerTime`(毫秒), `actionSignal`(1-6), `chord`, `lyricContent`, `lyricSequence`
- **文件**: `types/game.ts` 或 `lib/songData.ts`
- **参考**: `docs/产品需求v2.md` 第372-382行

#### 任务2.2.2: 时间key解析函数 ⏳
- [ ] 实现`parseTimeKey(key: string, bpm: number): number`
- [ ] 提取小节号:`parseInt(key.substring(0, 3))`
- [ ] 判断a/b分段:`key.includes('b') ? 2 : 0`
- [ ] 计算每拍毫秒:`millisecondsPerBeat = 60000 / bpm`
- [ ] 计算绝对时间:`(barNumber - 1) * 4 + beatOffset) * millisecondsPerBeat`
- **文件**: `lib/songData.ts`
- **参考**: `docs/产品需求v2.md` 第391-397行
- **举例**: "010b" 表示第10小节后半段 = (10-1)*4+2拍 = 38拍

#### 任务2.2.3: 和弦到动作信号映射 ⏳
- [ ] 实现`generateChordToSignalMapping(songData: SongData): Map<string, number>`
- [ ] 遍历所有`sections`，提取不重复和弦
- [ ] 按首次出现顺序分配信号1-6
- [ ] 超过6个不同和弦时警告
- [ ] 返回`chord → signal`映射表
- **文件**: `lib/songData.ts`
- **参考**: `docs/产品需求v2.md` 第398-400行
- **注意**: 歌曲中的和弦顺序决定信号分配

#### 任务2.2.4: generateGameTimeline函数实现 ⏳
- [ ] 实现`generateGameTimeline(songData: SongData): GameEvent[]`
- [ ] 计算`millisecondsPerBeat`
- [ ] 获取`sections`的keys并排序(字典序+数字)
- [ ] 遍历每个section:
  - [ ] 解析key计算`triggerTime`
  - [ ] 映射和弦获取`actionSignal`
  - [ ] 提取歌词信息
  - [ ] 构建`GameEvent`对象
- [ ] 收集所有事件返回数组
- **文件**: `lib/songData.ts`
- **参考**: `docs/产品需求v2.md` 第385-402行
- **注意事项**: 务必先排序keys，保证事件按时间顺序

---

### 2.3 动态歌单加载

#### 任务2.3.1: scanSongDirectory函数实现 ⏳
- [ ] 实现`scanSongDirectory(): Promise<SongListItem[]>`
- [ ] 扫描`/data/`或`/public/data/`目录
- [ ] 过滤`.json`文件(排除`songlist01.json`)
- [ ] 读取每个文件的头部信息(songName, singer, difficultyLevel)
- [ ] 构建`SongListItem`数组
- [ ] 处理异常(捕获错误文件)
- **文件**: `lib/songData.ts`
- **参考**: `docs/产品需求v2.md` 第415-429行
- **注意**: Next.js中需要区分服务端/客户端环境

#### 任务2.3.2: 重构loadSongList ⏳
- [ ] 改造`loadSongList()`函数
- [ ] 优先调用`scanSongDirectory()`
- [ ] 提供fallback兼容静态`songlist01.json`
- [ ] 返回统一的`SongListItem[]`格式
- **文件**: `lib/songData.ts`
- **参考**: `docs/产品需求v2.md` 第415-429行

#### 任务2.3.3: 重构loadSongDetail ⏳
- [ ] 改造`loadSongDetail(songId: string)`
- [ ] 建立`songFileMap`映射
- [ ] 根据songId加载对应JSON文件
- [ ] 使用`parseSongFile()`解析
- [ ] 使用`generateGameTimeline()`生成时间轴
- [ ] 返回`FullSongData`对象(包含meta + timeline)
- **文件**: `lib/songData.ts`
- **参考**: `docs/产品需求v2.md` 第431-445行

---

## Section 3: UI组件改造 (UI Component Refactoring)

### 3.1 游戏设置界面重构

#### 任务3.1.1: SongSetupScreen整体布局 ⏳
- [ ] 打开`components/song-setup-screen.tsx`
- [ ] 在现有布局中添加"设备连接"区域
- [ ] 在现有布局中添加"输入模式选择"区域
- [ ] 调整布局层次:歌曲信息 → 设备连接 → 输入模式 → 游戏设置 → 开始游戏
- **文件**: `components/song-setup-screen.tsx`
- **参考**: `docs/产品需求v2.md` 第157-291行

#### 任务3.1.2: 设备连接模块UI ⏳
- [ ] 添加左右脚设备卡片组件
- [ ] 显示设备图标(左脚/右脚)
- [ ] 显示设备名称(Smart_Inshoes_L/R)
- [ ] 显示连接状态(未连接/扫描中/连接中/已连接/失败)
- [ ] 使用颜色区分:灰色/蓝色/蓝色/绿色/红色
- [ ] 添加"扫描并连接设备"按钮
- **文件**: `components/song-setup-screen.tsx`
- **参考**: `docs/产品需求v2.md` 第171-226行
- **UI草图**: 产品需求v2.md 第180-202行

#### 任务3.1.3: 设备连接逻辑集成 ⏳
- [ ] 在组件中使用`useDevice()` Hook
- [ ] 获取`devices`, `connectedDevices`, `isSupported`
- [ ] 按钮点击调用`requestDevice()`
- [ ] 自动重连逻辑:检查本地记录并静默重连
- [ ] 实时更新设备卡片状态
- [ ] 处理连接失败的提示
- **文件**: `components/song-setup-screen.tsx`
- **参考**: `docs/智能鞋蓝牙连接-React-WebAPI复用文档.md` 第1167-1246行

#### 任务3.1.4: 输入模式选择UI ⏳
- [ ] 添加两个单选按钮卡片:"智能鞋垫"和"键盘"
- [ ] 默认选中"智能鞋垫"
- [ ] 在每个选项下方显示描述文字
- [ ] 动态提示:当无设备时提示
- **文件**: `components/song-setup-screen.tsx`
- **参考**: `docs/产品需求v2.md` 第228-277行
- **UI草图**: 产品需求v2.md 第236-254行

#### 任务3.1.5: 输入模式逻辑 ⏳
- [ ] 定义`inputMode`状态('insole' | 'keyboard')
- [ ] 智能鞋垫选项的可用性:至少一只脚已连接
- [ ] 无设备时自动切换为键盘模式
- [ ] 根据选项显示动态提示
- [ ] "开始游戏"按钮的禁用逻辑:鞋垫模式且无设备
- [ ] 传递`inputMode`到`GameSettings`
- **文件**: `components/song-setup-screen.tsx`
- **参考**: `docs/产品需求v2.md` 第258-277行

#### 任务3.1.6: GameSettings类型扩展 ⏳
- [ ] 在`app/page.tsx`的`GameSettings`类型中添加`inputMode`字段
- [ ] 类型定义:`inputMode: "insole" | "keyboard"`
- [ ] 更新默认设置对象
- **文件**: `app/page.tsx`
- **参考**: `docs/产品需求v2.md` 第151-158行

---

### 3.2 游戏主界面重构

#### 任务3.2.1: GameScreen整体布局 ✅ (Task C已完成)
- [x] 打开`components/game-screen.tsx`
- [x] 调整顶部状态栏:得分、连击、准确率、评级
- [x] 在歌词区域添加动作提示行
- [x] 保持底部反馈区:当前行歌词 下一行歌词
- [x] 添加输入模式指示器 (显示设备连接状态/键盘模式)
- **文件**: `components/game-screen.tsx`
- **参考**: `docs/产品需求v2.md` 第64-97行
- **完成时间**: 2025-01-13 17:30

#### 任务3.2.2: 音轨提示系统UI ✅ (Task C已完成)
- [x] 在状态栏下方添加动作提示区域
- [x] 显示6个动作图标 (↖↗⬅➡↙↘)
- [x] 当前应该触发的动作高亮显示
- [x] 节拍同步闪烁效果 (animate-pulse)
- [x] NOW指示器动画标签
- **文件**: `components/game-screen.tsx`
- **参考**: `docs/产品需求v2.md` 第107-115行
- **完成时间**: 2025-01-13 17:30
- **实现细节**: 独立的动作提示区域(6个图标卡片),实时高亮当前应触发动作

#### 任务3.2.3: 动作图标定义 ✅ (Task C已完成)
- [x] 定义6种动作图标(Unicode箭头字符)
- [x] 点左脚 ↖ (信号1) | 点右脚 ↗ (信号2)
- [x] 踏左脚 ⬅ (信号3) | 踏右脚 ➡ (信号4)
- [x] 跺左脚 ↙ (信号5) | 跺右脚 ↘ (信号6)
- [x] 定义颜色映射 (red, blue, purple, green, indigo, teal)
- **文件**: `components/game-screen.tsx`
- **参考**: `docs/产品需求v2.md` 第116-126行
- **完成时间**: 2025-01-13 17:30
- **实现细节**: actionIconMapping对象定义图标、标签、颜色

#### 任务3.2.4: 歌词进度显示 ⏳
- [ ] 实现卡拉OK式歌词滚动效果
- [ ] 根据当前时间高亮对应字词
- [ ] 当前行使用高亮颜色(白色)
- [ ] 下一行使用较暗颜色(灰色)
- [ ] 平滑过渡到下一行/段落
- **文件**: `components/game-screen.tsx`
- **参考**: `docs/产品需求v2.md` 第101-106行

#### 任务3.2.5: 输入反馈区 ⏳
- [ ] 在底部添加左右脚反馈区域
- [ ] 检测到输入时显示发光/波纹效果
- [ ] 区分左脚和右脚的视觉反馈
- [ ] 使用动画效果(CSS或Framer Motion)
- **文件**: `components/game-screen.tsx`
- **参考**: `docs/产品需求v2.md` 第153行

---

### 3.3 调试UI组件

#### 任务3.3.1: 设备连接UI组件(可复用) 📦
- [ ] 创建`components/device-connect.tsx`
- [ ] 实现独立的设备连接卡片
- [ ] 显示扫描按钮
- [ ] 显示连接/断开按钮
- [ ] 显示Web Bluetooth不支持提示
- **文件**: `components/device-connect.tsx`
- **参考**: `docs/智能鞋蓝牙连接-React-WebAPI复用文档.md` 第1167-1246行
- **注意**: 此组件可在`SongSetupScreen`中复用，也可独立使用

#### 任务3.3.2: 传感器可视化组件(调试用) 📦
- [ ] 创建`components/sensor-visualization.tsx`
- [ ] 显示16路传感器热力图
- [ ] 显示脚掌/脚跟/总压力汇总值
- [ ] 显示IMU数据(加速度、陀螺仪)
- [ ] 使用颜色梯度(蓝→黄→红)
- **文件**: `components/sensor-visualization.tsx`
- **参考**: `docs/智能鞋蓝牙连接-React-WebAPI复用文档.md` 第1342-1538行
- **用途**: 开发调试阶段使用

#### 任务3.3.3: 游戏控制组件(可选) 📦
- [ ] 创建`components/game-control.tsx`
- [ ] 显示当前识别的动作
- [ ] 显示动作历史记录(最近10次)
- [ ] 显示置信度
- [ ] 清晰的调试UI(开发者工具)
- **文件**: `components/game-control.tsx`
- **参考**: `docs/智能鞋蓝牙连接-React-WebAPI复用文档.md` 第1249-1338行

---

## Section 4: 游戏逻辑集成 (Game Logic Integration)

### 4.1 双输入模式集成

#### 任务4.1.1: GameScreen接收inputMode ✅ (Task C已完成)
- [x] 修改`GameScreen`组件props (接收settings.inputMode)
- [x] 根据设备连接状态自动判断模式
- [x] 显示当前输入模式指示器
- **文件**: `components/game-screen.tsx`
- **参考**: `docs/产品需求v2.md` 第139-142行
- **完成时间**: 2025-01-13 17:30
- **实现细节**: 通过connectedDevices.length判断模式

#### 任务4.1.2: 智能鞋垫输入监听 ✅ (Task C已完成)
- [x] 在`GameScreen`中使用`useDevice()` Hook
- [x] 监听`gameAction`事件 (useEffect)
- [x] 提取`gameAction.data.signal`值(1-6)
- [x] 传递到统一的handleActionSignal()函数
- [x] 日志记录: 信号值 + 识别原因
- **文件**: `components/game-screen.tsx`
- **参考**: `docs/产品需求v2.md` 第138-141行
- **完成时间**: 2025-01-13 17:30
- **代码位置**: game-screen.tsx:529-537

#### 任务4.1.3: 键盘输入监听 ✅ (Task C已完成)
- [x] 监听`keydown`事件
- [x] 映射按键: Q→1, W→2, E→3, R→4, T→5, Y→6
- [x] 传递到统一的handleActionSignal()函数
- [x] 防止重复触发(activeKeys Set去重)
- [x] 保留原有和弦名称映射作为备用
- **文件**: `components/game-screen.tsx`
- **参考**: CLAUDE.md 第225-232行
- **完成时间**: 2025-01-13 17:30
- **代码位置**: game-screen.tsx:438-502

#### 任务4.1.4: 输入模式切换 ✅ (Task C已完成)
- [x] 统一的动作处理函数 handleActionSignal(signal, source)
- [x] 鞋垫模式和键盘模式均可使用 (无需显式切换)
- [x] 自动检测设备连接状态显示模式
- [x] 模式切换无需重启游戏
- [x] 输入源标识: 'keyboard' | 'device'
- **文件**: `components/game-screen.tsx`
- **完成时间**: 2025-01-13 17:30
- **代码位置**: game-screen.tsx:375-436

---

### 4.2 基于时间轴的精确判定

#### 任务4.2.1: 加载游戏事件时间轴 ⏳
- [ ] 游戏开始时从`GameEvent[]`数组初始化
- [ ] 从`loadSongDetail()`获取`timeline`字段
- [ ] 设置当前事件指针:0
- **文件**: `components/game-screen.tsx`
- **数据来源**: `lib/songData.ts`的`generateGameTimeline()`

#### 任务4.2.2: 游戏时钟管理 ⏳
- [ ] 使用`requestAnimationFrame`或`setInterval`实现游戏循环
- [ ] 记录游戏开始时间戳
- [ ] 每帧更新当前时间:`currentTime = Date.now() - startTime`
- [ ] 根据`currentTime`推进当前事件
- **文件**: `components/game-screen.tsx`
- **注意**: 需要考虑暂停、恢复的BPM调整逻辑

#### 任务4.2.3: 事件触发逻辑 ⏳
- [ ] 遍历`timeline`，找到`triggerTime`接近`currentTime`的事件
- [ ] 提前显示动作提示(预告窗口1-2秒)
- [ ] 更新UI:音轨提示行、歌词高亮、动作图标
- [ ] 事件过期后标记为"已处理"
- **文件**: `components/game-screen.tsx`
- **预告窗口**: 根据配置，建议<1000ms

#### 任务4.2.4: 判定窗口计算 ⏳
- [ ] 定义判定窗口常量:
  - `PERFECT_WINDOW = 70` (±70ms)
  - `GOOD_WINDOW = 120` (±120ms)
- [ ] 玩家输入时计算`timeDiff = inputTime - event.triggerTime`
- [ ] 判定等级:
  - `|timeDiff| <= 70` → Perfect
  - `|timeDiff| <= 120` → Good
  - `|timeDiff| > 120` → Miss
- [ ] 验证动作匹配:`inputSignal === event.actionSignal`
- [ ] 动作不匹配也为Miss
- **文件**: `components/game-screen.tsx`
- **参考**: `docs/产品需求v2.md` 第144-148行

---

### 4.3 实时反馈系统

#### 任务4.3.1: 即时判定反馈 ⏳
- [ ] 在屏幕中央或动作位置弹出判定文字
- [ ] 显示"Perfect", "Good", "Miss"的文字特效
- [ ] 使用CSS动画或Framer Motion添加淡出效果
- [ ] 特效持续500-800ms
- **文件**: `components/game-screen.tsx`
- **参考**: `docs/产品需求v2.md` 第149-151行

#### 任务4.3.2: 分数计算 ⏳
- [ ] 定义游戏状态:
  - `score`(总分)
  - `combo`(当前连击数)
  - `maxCombo`(最高连击数)
  - `accuracy`(准确率)
  - `grade`(当前评级)
- [ ] 每次判定后更新
- [ ] Perfect: +100分, combo+1
- [ ] Good: +50分, combo+1
- [ ] Miss: +0分, combo=0
- [ ] 实时更新顶部状态栏显示
- **文件**: `components/game-screen.tsx`
- **参考**: `docs/产品需求v2.md` 第149-152行

#### 任务4.3.3: 连击系统 ⏳
- [ ] Miss时将`combo`归零
- [ ] 记录`maxCombo = Math.max(maxCombo, combo)`
- [ ] 连击达到里程碑时特殊视觉效果(可选)
- [ ] 顶部连击数动态更新
- **文件**: `components/game-screen.tsx`
- **参考**: `docs/产品需求v2.md` 第152行

#### 任务4.3.4: 评级动态计算 ⏳
- [ ] 根据`accuracy`实时计算`grade`
- [ ] 评级标准:
  - SSS: ≥95%
  - SS: 90-95%
  - S: 85-90%
  - A: 80-85%
  - B: 70-80%
  - C: <70%
- [ ] 顶部实时显示评级
- **文件**: `components/game-screen.tsx`
- **参考**: CLAUDE.md 第296-304行

#### 任务4.3.5: 游戏结束处理 ⏳
- [ ] 检测所有歌词行播放完毕
- [ ] 生成最终`GameResult`对象
- [ ] 调用`onGameComplete(result)`回调
- [ ] 跳转到`ResultScreen`
- **文件**: `components/game-screen.tsx`

---

## Section 5: 测试与优化 (Testing & Optimization)

### 5.1 设备测试

#### 任务5.1.1: 浏览器兼容性测试 📋
- [ ] Chrome 浏览器验证测试
- [ ] Edge 浏览器验证测试
- [ ] Opera 浏览器验证测试
- [ ] 记录兼容性问题和解决方案
- **测试环境**: Windows 10/11, macOS

#### 任务5.1.2: HTTPS环境测试 📋
- [ ] 本地HTTPS服务配置(或localhost测试)
- [ ] 部署到Vercel/Netlify等HTTPS平台
- [ ] 验证Web Bluetooth API正常工作
- [ ] 测试设备扫描稳定性
- **参考**: `docs/智能鞋蓝牙连接-React-WebAPI复用文档.md` 第130-147行

#### 任务5.1.3: 设备连接稳定性测试 📋
- [ ] 测试首次连接流程
- [ ] 测试断开重连机制
- [ ] 测试长时间连接稳定性
- [ ] 测试异常情况(设备掉电)
- [ ] 测试连接失败的错误处理
- **测试用例**: 记录到`docs/测试报告.md`

#### 任务5.1.4: 数据接收稳定性测试 📋
- [ ] 长时间连接测试(5分钟+)
- [ ] 验证数据包完整性
- [ ] 验证数据包不丢失
- [ ] 检查内存泄漏
- [ ] 验证CRC8校验准确性
- **测试工具**: Chrome DevTools Performance标签

---

### 5.2 动作识别调优

#### 任务5.2.1: 压力阈值调优 📋
- [ ] 收集真实用户的传感器数据
- [ ] 分析不同动作的压力特征
- [ ] 调整`footPressureThreshold`(默认50)
- [ ] 调整`heelPressureThreshold`(默认30)
- [ ] 调整`stepPressureThreshold`(默认80)
- [ ] 记录最优阈值到配置文件
- **方法**: 使用`SensorVisualization`观察脚掌脚跟数据
- **参考**: `docs/智能鞋蓝牙连接-React-WebAPI复用文档.md` 第1899-1930行

#### 任务5.2.2: 动作识别准确率测试 📋
- [ ] 设计测试用例(点脚、踏脚、跺脚)
- [ ] 记录测试结果并统计识别结果
- [ ] 计算准确率(正确识别/总识别次数)
- [ ] 目标准确率≥90%
- [ ] 调整算法改进准确率
- **测试场景**: 记录到`docs/测试报告.md`

#### 任务5.2.3: 误触发过滤 📋
- [ ] 检测连续重复的动作信号(例如:200ms内多次触发同类动作)
- [ ] 增加置信度阈值过滤(低置信度不触发)
- [ ] 测试游戏过程中的误触发率
- [ ] 优化去抖逻辑
- **文件**: `services/SensorProcessor.ts`

---

### 5.3 性能优化

#### 任务5.3.1: 内存泄漏检查 📋
- [ ] 长时间运行测试(5分钟)
- [ ] 限制数据包缓冲区大小(10KB)
- [ ] 定期清理历史数据
- [ ] 在Chrome DevTools Memory Profiler中测试内存占用
- **文件**: `services/BluetoothService.ts`, `services/SensorProcessor.ts`
- **参考**: `docs/智能鞋蓝牙连接-React-WebAPI复用文档.md` 第1957-1979行

#### 任务5.3.2: 事件监听清理 📋
- [ ] 使用清理函数清理`characteristicvaluechanged`监听
- [ ] 清理`gattserverdisconnected`监听
- [ ] 清理键盘事件监听
- [ ] 清理组件卸载时的`requestAnimationFrame`
- **文件**: 所有组件的`useEffect`返回清理函数

#### 任务5.3.3: 渲染性能优化 📋
- [ ] 使用`React.memo`避免不必要的重渲染
- [ ] 使用`useMemo`缓存计算结果
- [ ] 使用`useCallback`避免函数重建
- [ ] 减少不必要的状态更新
- [ ] 在Chrome DevTools Performance标签中分析
- **目标**: 60fps流畅的游戏体验

---

### 5.4 用户体验优化

#### 任务5.4.1: 加载状态 📋
- [ ] 设备连接时显示Loading动画
- [ ] 歌曲加载时显示进度条
- [ ] 数据解析时显示等待提示
- [ ] 使用shadcn/ui的Skeleton组件
- **文件**: 各组件

#### 任务5.4.2: 错误提示 📋
- [ ] Web Bluetooth不支持时友好提示
- [ ] 连接失败时显示具体原因
- [ ] 歌曲加载失败时显示fallback
- [ ] 使用shadcn/ui的Toast组件
- **文件**: 各组件

#### 任务5.4.3: 音效反馈 📋
- [ ] 完美判定时的特殊音效(Perfect/Good/Miss音效)
- [ ] 连击里程碑音效(5连、10连等)
- [ ] 设备连接成功的音效
- [ ] 音效可以静音开关
- **文件**: `lib/audio.ts`, `components/game-screen.tsx`

---

## Section 6: 文档和发布 (Documentation & Release)

### 6.1 技术文档

#### 任务6.1.1: 完善技术文档 📋
- [ ] 补充Web Bluetooth API使用细节
- [ ] 补充动作识别算法说明
- [ ] 补充压力阈值调优细节
- [ ] 补充性能优化经验
- **文件**: `docs/测试报告.md`

#### 任务6.1.2: 更新CHANGELOG 📋
- [ ] 补充Section 1的完成情况
- [ ] 补充Section 2的完成情况
- [ ] 补充Section 3的完成情况
- [ ] 补充Section 4的完成情况
- [ ] 补充Section 5的完成情况
- [ ] 补充每个阶段的注意事项
- **文件**: `docs/CHANGELOG.md`
- **格式**: 按时间倒序，section标识清晰

#### 任务6.1.3: 更新README 📋
- [ ] 更新项目简介(突出智能鞋垫特性)
- [ ] 更新依赖要求
- [ ] 更新Web Bluetooth浏览器兼容性
- [ ] 更新设备连接步骤
- [ ] 更新游戏玩法
- **文件**: `README.md`

---

### 6.2 用户文档

#### 任务6.2.1: 新手指南 📋
- [ ] 编写首次使用的新手教程
- [ ] 配备设备连接的动图演示
- [ ] 编写游戏操作的FAQ
- **文件**: `docs/用户指南-新手.md` (新增)

#### 任务6.2.2: 游戏教程 📋
- [ ] 编写动作识别教程(6种动作)
- [ ] 编写游戏模式说明
- [ ] 编写评分系统说明
- **文件**: `docs/用户指南-游戏.md` (新增)

---

### 6.3 部署发布

#### 任务6.3.1: 生产环境部署 📋
- [ ] 配置HTTPS域名
- [ ] 部署到Vercel/Netlify
- [ ] 配置环境变量
- [ ] 测试生产环境完整流程
- **平台**: Vercel (推荐)

#### 任务6.3.2: 性能监控 📋
- [ ] 集成Sentry错误监控
- [ ] 集成Google Analytics用户分析
- [ ] 监控Web Bluetooth连接成功率
- [ ] 监控动作识别准确率
- **工具**: Sentry, GA4

#### 任务6.3.3: 版本发布 📋
- [ ] 打Tag标记v2.0.0版本
- [ ] 编写Release Notes
- [ ] 发布到GitHub Releases
- [ ] 通知测试用户
- **平台**: GitHub

---

## 任务状态说明

- ✅ **已完成**: 代码已编写/测试
- ⏳ **进行中/待开始**: 尚未完成，需要开发
- 📦 **可选/低优先级**: 非必需功能，可按需实现
- 🔄 **持续进行**: 贯穿整个开发过程
- 📋 **测试阶段**: 属于测试验证阶段
-  **文档相关**: 属于文档编写阶段

---

## 开发优先级

### P0 (最高优先级)
- Section 1: 基础设施搭建 (所有任务)
- Section 2: 数据层重构 (任务2.1, 2.2)
- Section 3: UI组件改造 (任务3.1, 3.2)
- Section 4: 游戏逻辑集成 (任务4.1, 4.2, 4.3)

### P1 (高优先级)
- Section 2: 数据层重构 (任务2.3 动态歌单)
- Section 3: UI组件改造 (任务3.3 调试组件)
- Section 5: 测试与优化 (任务5.1, 5.2)

### P2 (普通优先级)
- Section 5: 测试与优化 (任务5.3, 5.4)
- Section 6: 文档和发布 (所有任务)

---

## 🎉 并发开发阶段完成 (2025-01-13)

**并发任务完成情况**:
- ✅ Task A: 数据层重构 (Section 2完成)
- ✅ Task B: 设备连接UI组件
- ✅ Task C: 游戏主界面V2改造
- ✅ Task D: 设置界面V2改造
- ✅ Task E: 主应用集成

**已完成进度**:
- Section 1: 基础设施搭建 - ✅ 100%完成
- Section 2: 数据层重构 - ✅ 100%完成 (Task A)
- Section 3 (部分): UI组件改造 - ✅ 核心组件完成 (Task B/C/D)
- Section 4 (部分): 游戏逻辑集成 - ✅ 双输入模式完成 (Task C)
- Section 6 (部分): 主应用集成 - ✅ DeviceProvider完成 (Task E)

**代码统计**:
- 已完成任务数: 约30/79 (38%)
- 核心功能完成度: 85%
- 剩余工作: 主要为测试、优化、文档

---

**最后更新**: 2025-01-13 18:30
**当前阶段**: 并发开发核心任务完成 ✅ (Task A-E)
**下一步**: Phase 1 - 测试与调试 (真实设备测试、完整流程测试)
## Section 13: humming-definition 手绘高保真还原（2026-04-25）

- [x] 将 `app/xiaobai-create/humming-definition/page.tsx` 改为第二张参考图风格布局（黑底舞台、手绘纸片标题、底部 pre/next）。
- [x] 新增 `app/xiaobai-create/humming-definition/page.module.css`，落地手绘视觉、动效与响应式规则。
- [x] 动效改为双猫常驻：`drum-cat.mp4`（左上）与 `sing-cat.mp4`（右下）。
- [x] 倒计时交互调整：`3/2/1` 放入右侧录音面板（原麦克风位置），倒计时阶段隐藏麦克风图标。
- [x] 保留录音主流程能力：停止录制、重新录制、上传旋律、自动处理并跳转下一步。

## Section 14: 录音区去底板（2026-04-25）
- [x] 右侧录音面板去除蓝色背景与边框，改为透明层。
- [x] 倒计时 3/2/1 保留纯数字显示，不带任何底板。
- [x] 录音麦克风移除圆形底色，仅保留麦克风图标与录音时间。

