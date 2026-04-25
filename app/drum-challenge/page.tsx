'use client'

import React, { Suspense, useState, useEffect, useRef, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import styles from './page.module.css';
import drumLessonData from '@/data/drum/drumLesson.json';
const allLessons = drumLessonData['鼓组预设'];
import { DrumParser } from '@/lib/drum/DrumParser';
import { DeviceProvider, useDevice } from '@/contexts/DeviceContext';
import { DrumSetupScreen } from '@/components/drum-setup-screen';
import { mapGameActionToDrumKey } from '@/lib/drum/drum-input-mapper';
import type { DrumSettings } from '@/types/drum-settings';
import { DEFAULT_DRUM_SETTINGS } from '@/types/drum-settings';
import { useEscapeShortcut } from '@/hooks/use-escape-shortcut';

const CATS = [
  { key: "drum", label: "敲鼓小猫", src: "/start/cats/drum-cat.mp4", position: "catTopLeft" },
  { key: "guitar", label: "弹吉他小猫", src: "/start/cats/guitar-cat.mp4", position: "catTopRight" },
  { key: "piano", label: "弹钢琴小猫", src: "/start/cats/piano-cat.mp4", position: "catBottomLeft" },
  { key: "sing", label: "唱歌小猫", src: "/start/cats/sing-cat.mp4", position: "catBottomRight" },
];

/**
 * 架子鼓闯关游戏组件（内部，包裹在DeviceProvider内）
 */
const DrumChallengeGame = ({ settings }: { settings: DrumSettings }) => {
  const { gameAction, registerDirectActionCallback } = useDevice();
  const router = useRouter();
  const [currentStageId, setCurrentStageId] = useState(1);
  const [currentStage, setCurrentStage] = useState(allLessons[0] || {});
  const [bpmIndex, setBpmIndex] = useState(0); // 0: 60, 1: 80, 2: 100
  const [currentBpm, setCurrentBpm] = useState(() => {
    const firstLesson = allLessons[0];
    if (firstLesson && firstLesson.bpm) {
      const bpmList = firstLesson.bpm.split(',').map((b: string) => parseInt(b.trim()));
      return bpmList[0];
    }
    return 60;
  });
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentPosition, setCurrentPosition] = useState<number | null>(null);
  const [userHits, setUserHits] = useState(Array(16).fill(''));
  const [perfectCount, setPerfectCount] = useState(0);
  const [comboCount, setComboCount] = useState(0);
  const [requiredPerfects, setRequiredPerfects] = useState(8); // 动态计算的通关perfect数量
  const [showStageList, setShowStageList] = useState(true);
  const [completedStages, setCompletedStages] = useState(new Set<number>());
  const [Tone, setTone] = useState<any>(null);
  const [drumSounds, setDrumSounds] = useState<any>(null);
  const [judgmentText, setJudgmentText] = useState(''); // Perfect/Great/Good
  const intervalRef = useRef<NodeJS.Timeout | null>(null);
  const lastHitRef = useRef<{ k: number; s: number; lastBeat?: number }>({ k: 0, s: 0 });
  const drumParser = new DrumParser();
  const hitStatusByBeatRef = useRef(new Map<number, boolean>()); // 使用Map追踪每个累积节拍的hit状态
  const beatCountRef = useRef(0); // 累积的节拍计数（不循环，一直递增）
  const lastMissCheckBeatRef = useRef(-1); // 记录最后一次检查Miss的累积节拍，避免重复检测

  // 🔥 新增：鞋垫动作处理的ref（避免重复处理）
  const lastProcessedActionIdRef = useRef<string | null>(null);

  // 🔥 性能优化：使用Web Audio时钟（高精度，与音频同步）
  const audioContextRef = useRef<any>(null);

  /**
   * 🔥 性能优化：获取高精度时间（毫秒）
   * 优先使用Web Audio时钟，回退到Date.now()
   */
  const getCurrentTime = useCallback((): number => {
    if (audioContextRef.current) {
      // 使用音频时钟（高精度，与音频完美同步）
      return audioContextRef.current.currentTime * 1000;
    }
    // 回退到系统时钟
    return Date.now();
  }, []);

  // 计算一个循环中需要打击的音符数量
  const calculateRequiredHits = (drumString: string) => {
    if (!drumString) return 4; // 默认值

    const playbackSequence = drumParser.generatePlaybackSequence(
      'a0a0,a0a0,a0a0,a0a0', // hat不影响计算
      drumString
    );

    // 统计需要打击的音符数量（k, s, u）
    let hitCount = 0;
    playbackSequence.forEach(note => {
      if (note.drumChar === 'k' || note.drumChar === 's' || note.drumChar === 'u') {
        hitCount++;
      }
    });

    // 返回hitCount * 2
    return hitCount * 2;
  };

  // 从CDN加载tone.js
  useEffect(() => {
    const loadTone = () => {
      if ((window as any).Tone) {
        setTone((window as any).Tone);
        // 🔥 性能优化：存储AudioContext引用
        audioContextRef.current = (window as any).Tone.context;
        console.log('✅ AudioContext已就绪，使用高精度时钟');
        return;
      }

      const script = document.createElement('script');
      script.src = 'https://unpkg.com/tone@latest/build/Tone.js';
      script.onload = () => {
        setTone((window as any).Tone);
        // 🔥 性能优化：存储AudioContext引用
        audioContextRef.current = (window as any).Tone.context;
        console.log('✅ AudioContext已就绪，使用高精度时钟');
      };
      document.head.appendChild(script);

      return () => {
        document.head.removeChild(script);
      };
    };

    loadTone();
  }, []);

  // 初始化鼓声音效
  useEffect(() => {
    if (!Tone) return;

    const initDrumSounds = async () => {
      try {
        const sounds: any = {};

        const kickBuffer = await Tone.Buffer.fromUrl('/audio/KickBass.wav');
        const snareBuffer = await Tone.Buffer.fromUrl('/audio/Snare.wav');
        const hihatBuffer = await Tone.Buffer.fromUrl('/audio/HitHat close.wav');

        sounds.kick = new Tone.Player(kickBuffer).toDestination();
        sounds.snare = new Tone.Player(snareBuffer).toDestination();
        sounds.hihat = new Tone.Player(hihatBuffer).toDestination();

        setDrumSounds(sounds);
      } catch (error) {
        console.error('初始化鼓声音效失败:', error);
        const fallbackSounds: any = {};
        fallbackSounds.kick = new Tone.MembraneSynth({ pitchDecay: 0.05, octaves: 10 }).toDestination();
        fallbackSounds.snare = new Tone.NoiseSynth({ type: 'white' }).toDestination();
        fallbackSounds.hihat = new Tone.NoiseSynth({ type: 'white' }).toDestination();
        setDrumSounds(fallbackSounds);
      }
    };

    initDrumSounds();
  }, [Tone]);

  // 播放鼓点
  const playSound = (soundType: string) => {
    if (!drumSounds) return;

    // 🔥 音频延迟统计
    const audioStartTime = performance.now();
    const packetReceiveTime = (window as any).__lastPacketReceiveTime;
    const sensorProcessTime = (window as any).__sensorProcessTime || 0;

    // 🔥 获取Tone.js音频系统延迟
    const audioContext = Tone?.context as any;
    const outputLatency = audioContext?.outputLatency || 0;
    const baseLatency = audioContext?.baseLatency || 0;
    const totalAudioLatency = (outputLatency + baseLatency) * 1000;

    if (packetReceiveTime && soundType !== 'a') { // 只统计用户打击的鼓点（排除节拍器）
      const softwareLatency = audioStartTime - packetReceiveTime;
      const totalLatency = softwareLatency + totalAudioLatency;

      console.log(`
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
🥁 架子鼓延迟统计 (鼓点: ${soundType.toUpperCase()})
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📦 数据包接收:         ${packetReceiveTime.toFixed(2)}ms
🔬 传感器处理:         ${sensorProcessTime.toFixed(2)}ms
🎵 音频代码开始:       ${audioStartTime.toFixed(2)}ms
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📊 软件处理延迟:       ${softwareLatency.toFixed(2)}ms
🔊 音频系统延迟:       ${totalAudioLatency.toFixed(2)}ms
   ├─ 基础延迟:        ${(baseLatency * 1000).toFixed(2)}ms
   └─ 输出延迟:        ${(outputLatency * 1000).toFixed(2)}ms
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
⏱️  总延迟 (软件+音频): ${totalLatency.toFixed(2)}ms
💡 实际延迟 = 蓝牙延迟(25-75ms) + ${totalLatency.toFixed(2)}ms
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
      `.trim());
    }

    switch (soundType) {
      case 'k':
        if (drumSounds.kick instanceof Tone.Player) {
          drumSounds.kick.stop();
          drumSounds.kick.volume.value = -6;
          drumSounds.kick.connect(Tone.getDestination());
          drumSounds.kick.start();
        } else {
          drumSounds.kick.triggerAttackRelease('A1', '4n');
        }
        break;
      case 's':
        if (drumSounds.snare instanceof Tone.Player) {
          drumSounds.snare.stop();
          drumSounds.snare.start();
        } else {
          drumSounds.snare.triggerAttackRelease('4n', 0.1);
        }
        break;
      case 'a':
        if (drumSounds.hihat instanceof Tone.Player) {
          drumSounds.hihat.stop();
          drumSounds.hihat.start();
        } else {
          drumSounds.hihat.triggerAttackRelease('8n', 0.05);
        }
        break;
      case 'u':
        if (drumSounds.kick instanceof Tone.Player) {
          drumSounds.kick.stop();
          drumSounds.kick.volume.value = -8;
          drumSounds.kick.connect(Tone.getDestination());
          drumSounds.kick.start();
        } else {
          drumSounds.kick.triggerAttackRelease('A1', '4n');
        }

        if (drumSounds.snare instanceof Tone.Player) {
          drumSounds.snare.stop();
          drumSounds.snare.start();
        } else {
          drumSounds.snare.triggerAttackRelease('4n', 0.1);
        }
        break;
    }
  };

  // 存储播放开始时间
  const playStartTimeRef = useRef(0);

  // 检查判定等级（使用累积节拍作为key）
  const checkJudgment = (timeDiff: number, expectedChar: string, pressedKey: string, beatCount: number) => {
    // 检查该累积节拍是否已经被hit过了
    if (hitStatusByBeatRef.current.get(beatCount)) {
      console.log('累积节拍', beatCount, '位置', beatCount % 16, '已经被hit过，跳过判定');
      return false;
    }

    // 检查按键是否正确
    const isKeyCorrect = (expectedChar === 'k' && pressedKey === 'k') ||
                        (expectedChar === 's' && pressedKey === 's') ||
                        (expectedChar === 'u' && (pressedKey === 'k' || pressedKey === 's'));

    if (!isKeyCorrect) {
      // 按错键
      if (timeDiff <= 120) {
        setComboCount(0);
      }
      return false;
    }

    // 判定准确度等级（主流音游标准）
    let judgment = '';
    if (timeDiff <= 50) {
      judgment = 'PERFECT!';
    } else if (timeDiff <= 80) {
      judgment = 'GREAT!';
    } else if (timeDiff <= 120) {
      judgment = 'GOOD!';
    } else {
      return false; // 超出判定窗口
    }

    console.log('判定:', judgment, '累积节拍:', beatCount, '位置:', beatCount % 16, '时间差:', timeDiff, 'ms');

    hitStatusByBeatRef.current.set(beatCount, true); // 标记为已hit
    setPerfectCount(prev => prev + 1);
    setComboCount(prev => {
      const newCombo = prev + 1;

      // 检查是否达到所需连击数，需要升级BPM
        if (newCombo === requiredPerfects) {
          const bpmList = currentStage.bpm ? currentStage.bpm.split(',').map((b: string) => parseInt(b.trim())) : [60, 80, 100];
          const nextBpmIndex = bpmIndex + 1;

          if (nextBpmIndex < bpmList.length) {
            // 还有下一个BPM等级 - 自动开始下一个BPM
            setTimeout(() => {
              // 先停止当前播放
              if (intervalRef.current) {
                clearInterval(intervalRef.current);
                intervalRef.current = null;
              }
              setCurrentPosition(null);
              hitStatusByBeatRef.current.clear(); // 清空Map
              beatCountRef.current = 0; // 重置累积节拍
              lastMissCheckBeatRef.current = -1; // 重置Miss检查
              playStartTimeRef.current = 0; // 重置播放开始时间

              // 更新BPM
              setBpmIndex(nextBpmIndex);
              const newBpm = bpmList[nextBpmIndex];
              setCurrentBpm(newBpm);
              setPerfectCount(0);
              setComboCount(0);

              console.log('升级BPM到:', newBpm);

              // 立即开始新的BPM
              setTimeout(() => {
                // 先确保完全清理
                if (intervalRef.current) {
                  clearInterval(intervalRef.current);
                  intervalRef.current = null;
                }
                setIsPlaying(false); // 先设为false

                // 延迟弹出提示，让状态先更新
                setTimeout(() => {
                  alert(`太棒了！BPM升级到 ${newBpm}！继续加油！`);
                }, 100);
              }, 200);
            }, 100);
          } else {
            // 完成当前关卡
            setTimeout(() => {
              if (intervalRef.current) {
                clearInterval(intervalRef.current);
                intervalRef.current = null;
              }
              setIsPlaying(false);
              setCurrentPosition(null);
              setCompletedStages(prev => new Set([...prev, currentStageId]));

              if (currentStageId < allLessons.length) {
                alert(`恭喜通关！解锁下一关！`);
                setShowStageList(true);
              } else {
                alert(`恭喜你！完成所有关卡！`);
                setShowStageList(true);
              }
            }, 100);
          }
        }

      return newCombo;
    });

    // 显示判定结果
    setJudgmentText(judgment);
    setTimeout(() => {
      setJudgmentText('');
    }, 500);

    return true;
  };

  /**
   * 🔥 核心击鼓逻辑（统一处理键盘和鞋垫输入）
   */
  const handleDrumHit = useCallback((key: 'k' | 's') => {
    if (!isPlaying || currentPosition === null) return;

    // 🔥 性能优化：使用Web Audio高精度时钟
    const currentTime = getCurrentTime();

      const playbackSequence = drumParser.generatePlaybackSequence(
        currentStage.hat || 'a0a0,a0a0,a0a0,a0a0',
        currentStage.drum || 'k000,s000,k000,s000'
      );

      const intervalTime = (60000 / currentBpm) / 4;

      // 计算当前位置和前后位置的理论时间
      // 优先判定当前位置，然后是下一个位置（提前按键），最后是上一个位置（延迟按键）
      const positionsToCheck = [
        currentPosition,
        (currentPosition + 1) % 16,
        (currentPosition - 1 + 16) % 16
      ];

      let matchedIndex = -1;
      let matchedBeatCount = -1; // 保存匹配位置对应的累积节拍
      let minTimeDiff = Infinity;
      let shouldPlayUSound = false;

      for (const pos of positionsToCheck) {
        // 计算该位置对应的累积节拍数
        // 如果检查的是当前位置，使用当前的beatCount
        // 如果检查的是下一个位置，使用beatCount+1
        // 如果检查的是上一个位置，使用beatCount-1（但不能小于0）
        let beatOffset = 0;
        if (pos === (currentPosition + 1) % 16) {
          beatOffset = 1; // 下一个位置
        } else if (pos === (currentPosition - 1 + 16) % 16) {
          beatOffset = -1; // 上一个位置
        }

        const absoluteBeatCount = Math.max(0, beatCountRef.current + beatOffset);

        const elapsedTime = currentTime - playStartTimeRef.current;
        const expectedTime = absoluteBeatCount * intervalTime;
        const timeDiff = Math.abs(elapsedTime - expectedTime);

        // 判定窗口±120ms
        if (timeDiff <= 120 && timeDiff < minTimeDiff) {
          const noteData = playbackSequence[pos] || { hatChar: '0', drumChar: '0' };

          // 检查该位置是否需要打击
          if (noteData.drumChar === '0') continue;

          // 检查是否匹配
          if (noteData.drumChar === 'u' && (key === 'k' || key === 's')) {
            shouldPlayUSound = true;
            minTimeDiff = timeDiff;
            matchedIndex = pos;
            matchedBeatCount = absoluteBeatCount; // 保存累积节拍
            break;
          } else if (noteData.drumChar === key) {
            minTimeDiff = timeDiff;
            matchedIndex = pos;
            matchedBeatCount = absoluteBeatCount; // 保存累积节拍
            break;
          }
        }
      }

      // 播放声音
      if (shouldPlayUSound) {
        playSound('u');
      } else {
        playSound(key);
      }

      lastHitRef.current[key as 'k' | 's'] = currentTime;

      // 判定
      if (matchedIndex !== -1) {
        const noteData = playbackSequence[matchedIndex];
        const isHit = checkJudgment(minTimeDiff, noteData.drumChar, key, matchedBeatCount);

        if (isHit) {
          setUserHits(prev => {
            const newHits = [...prev];
            newHits[matchedIndex] = key;
            return newHits;
          });

          setTimeout(() => {
            setUserHits(prev => {
              const newHits = [...prev];
              if (newHits[matchedIndex] === key) {
                newHits[matchedIndex] = '';
              }
              return newHits;
            });
          }, 200);
        }
      }
  }, [isPlaying, currentPosition, currentBpm, drumSounds, userHits, currentStage, bpmIndex, perfectCount, comboCount, requiredPerfects, getCurrentTime]);

  // 🔥 性能优化：使用直接回调处理鞋垫输入（绕过React状态更新，零延迟）
  useEffect(() => {
    if (typeof window === 'undefined') return; // 服务器端跳过
    if (settings.inputMode !== 'insole') return;

    console.log('🚀 注册鞋垫直接回调（零延迟模式）');

    // 注册直接回调函数
    registerDirectActionCallback((action) => {
      // 避免重复处理同一个动作
      if (action.id === lastProcessedActionIdRef.current) return;
      lastProcessedActionIdRef.current = action.id;

      // 🔥 性能监控：记录动作发生时间
      const actionTimestamp = action.timestamp.getTime();
      const processingStartTime = Date.now();

      // 将鞋垫信号映射到K/S键
      const mappedKey = mapGameActionToDrumKey(action, settings.actionMapping);
      if (!mappedKey) return; // 信号未绑定

      // 🔥 直接调用击鼓函数（零延迟，不经过React调度）
      handleDrumHit(mappedKey);

      // 🔥 性能监控：计算延迟
      const processingEndTime = Date.now();
      const totalLatency = processingEndTime - actionTimestamp;
      const processingTime = processingEndTime - processingStartTime;

      console.log(`⚡ [零延迟模式] 输入延迟分析:`, {
        动作信号: action.data.signal,
        映射按键: mappedKey.toUpperCase(),
        传感器到处理: `${totalLatency}ms`,
        处理耗时: `${processingTime}ms`,
      });
    });

    // 清理函数：注销回调
    return () => {
      console.log('🔄 注销鞋垫直接回调');
      registerDirectActionCallback(null);
    };
  }, [settings.inputMode, settings.actionMapping, handleDrumHit, registerDirectActionCallback]);

  // 🔥 处理键盘输入
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (key === 'k' || key === 's') {
        handleDrumHit(key as 'k' | 's');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleDrumHit]);

  // 停止播放函数
  const stopPlay = useCallback(() => {
    console.log('停止播放 - 开始清理');

    // 清理interval
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }

    // 停止所有音频
    if (drumSounds) {
      try {
        if (drumSounds.kick && drumSounds.kick.stop) {
          drumSounds.kick.stop();
        }
        if (drumSounds.snare && drumSounds.snare.stop) {
          drumSounds.snare.stop();
        }
        if (drumSounds.hihat && drumSounds.hihat.stop) {
          drumSounds.hihat.stop();
        }
        console.log('所有音频已停止');
      } catch (e) {
        console.log('停止音频时出错:', e);
      }
    }

    setIsPlaying(false);
    setCurrentPosition(null);
    hitStatusByBeatRef.current.clear(); // 清空Map
    playStartTimeRef.current = 0;
    beatCountRef.current = 0; // 重置累积节拍计数
    lastMissCheckBeatRef.current = -1; // 重置Miss检查计数
    console.log('停止播放 - 完成');
  }, [drumSounds]);

  const goToStart = useCallback(() => {
    router.push('/start');
  }, [router]);

  const goToStageList = useCallback(() => {
    stopPlay();
    setPerfectCount(0);
    setComboCount(0);
    setShowStageList(true);
  }, [stopPlay]);

  const handlePreAction = useCallback(() => {
    if (showStageList) {
      goToStart();
      return;
    }

    goToStageList();
  }, [goToStageList, goToStart, showStageList]);

  useEscapeShortcut(handlePreAction);

  // 启动播放函数
  const startPlay = useCallback(() => {
    console.log('=== 开始播放 ===');
    console.log('当前BPM:', currentBpm);

    // 先停止之前的播放
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
      console.log('清理了旧的interval');
    }

    // 🔥 性能优化：使用Web Audio高精度时钟记录开始时间
    playStartTimeRef.current = getCurrentTime();
    beatCountRef.current = 0; // 重置累积节拍计数
    lastMissCheckBeatRef.current = -1; // 重置Miss检查计数
    setCurrentPosition(0);
    hitStatusByBeatRef.current.clear(); // 清空Map
    console.log('使用音频时钟:', audioContextRef.current ? '✅' : '❌ (回退到Date.now())');

    // 计算时间间隔：16个位置代表1小节（4拍）的16个十六分音符
    // BPM是每分钟的四分音符数量
    // 一拍（四分音符）的时间 = 60000 / BPM
    // 一个十六分音符的时间 = (60000 / BPM) / 4
    const beatTime = 60000 / currentBpm; // 一拍的时间
    const intervalTime = beatTime / 4; // 每个十六分音符的时间
    const wholeMeasureTime = beatTime * 4; // 整个小节的时间（4拍）

    console.log('一拍时间:', beatTime, 'ms');
    console.log('每个十六分音符时间:', intervalTime, 'ms');
    console.log('一个小节（16个位置）总时间:', wholeMeasureTime, 'ms');
    console.log('预期一秒内的位置数:', Math.floor(1000 / intervalTime));

    // 立即播放第一个位置的hat
    const playbackSequence = drumParser.generatePlaybackSequence(
      currentStage.hat || 'a0a0,a0a0,a0a0,a0a0',
      currentStage.drum || 'k000,s000,k000,s000'
    );

    if (playbackSequence[0] && playbackSequence[0].hatChar === 'a') {
      playSound('a');
    }

    intervalRef.current = setInterval(() => {
      beatCountRef.current++; // 累积节拍计数递增（在最开始）

      // 🔥 性能优化：使用Web Audio高精度时钟
      const currentTime = getCurrentTime();
      const elapsedTime = currentTime - playStartTimeRef.current;

      setCurrentPosition((prev) => {
        if (prev === null) return 0;

        const newPos = (prev + 1) % 16;

        // Miss判定：基于累积节拍判定，使用独立的追踪避免重复检测
        // 检查上一个累积节拍对应的音符是否已经超过判定窗口
        const prevBeatCount = beatCountRef.current - 1; // 上一个累积节拍

        // 只检查还没检查过的节拍（避免重复检测）
        if (prevBeatCount > lastMissCheckBeatRef.current && prevBeatCount >= 0) {
          const expectedTime = prevBeatCount * intervalTime;
          const timeSinceBeat = elapsedTime - expectedTime;

          // 如果已经超过判定窗口（120ms），检查该位置是否被hit
          if (timeSinceBeat > 120) {
            const checkPosition = prevBeatCount % 16;
            const noteToCheck = playbackSequence[checkPosition];
            const hasDrumNote = noteToCheck && (noteToCheck.drumChar === 'k' || noteToCheck.drumChar === 's' || noteToCheck.drumChar === 'u');

            // 使用Map检查该累积节拍是否被hit
            if (hasDrumNote && !hitStatusByBeatRef.current.get(prevBeatCount)) {
              // Miss：该打击但没打中
              console.log('Miss! 累积节拍', prevBeatCount, '位置', checkPosition, '超时', timeSinceBeat.toFixed(0), 'ms');
              setComboCount(0); // 连击归零
            }

            // 标记这个累积节拍已经检查过（不管是否hit）
            lastMissCheckBeatRef.current = prevBeatCount;
          }
        }

        // 播放当前位置的hat音效
        if (playbackSequence[newPos]) {
          const { hatChar } = playbackSequence[newPos];
          if (hatChar === 'a') {
            playSound('a');
          }
        }

        lastHitRef.current.lastBeat = Date.now();
        return newPos;
      });
    }, intervalTime);

    setIsPlaying(true);
    console.log('开始播放，BPM:', currentBpm);
  }, [currentBpm, currentStage, drumSounds, getCurrentTime]);

  // 进入游戏自动开始播放
  useEffect(() => {
    console.log('useEffect触发 - showStageList:', showStageList, 'drumSounds:', !!drumSounds, 'isPlaying:', isPlaying, 'currentBpm:', currentBpm);

    if (!showStageList && drumSounds && !isPlaying) {
      console.log('准备自动开始播放...');
      // 延迟一点开始，给用户准备时间
      const timer = setTimeout(() => {
        console.log('自动开始播放');
        startPlay();
      }, 500);

      return () => {
        console.log('清理自动开始定时器');
        clearTimeout(timer);
      };
    }

    // 离开游戏界面时停止
    if (showStageList && isPlaying) {
      console.log('离开游戏界面，停止播放');
      stopPlay();
    }

    return () => {
      // 组件卸载或切换时停止
      if (isPlaying) {
        console.log('组件卸载/切换，停止播放');
        stopPlay();
      }
    };
  }, [showStageList, currentBpm, drumSounds, isPlaying, startPlay, stopPlay]);

  // 清理interval和停止声音
  useEffect(() => {
    return () => {
      console.log('组件卸载，清理资源');
      stopPlay();
      // 停止所有音频
      if (drumSounds) {
        try {
          if (drumSounds.kick && drumSounds.kick.stop) drumSounds.kick.stop();
          if (drumSounds.snare && drumSounds.snare.stop) drumSounds.snare.stop();
          if (drumSounds.hihat && drumSounds.hihat.stop) drumSounds.hihat.stop();
        } catch (e) {
          console.log('停止音频失败:', e);
        }
      }
    };
  }, [drumSounds]);

  // 选择关卡
  const selectStage = (stageId: number) => {
    const stage = allLessons.find(lesson => parseInt(lesson.id) === stageId);
    if (stage) {
      stopPlay();
      setCurrentStageId(stageId);
      setCurrentStage(stage);
      const bpmList = stage.bpm ? stage.bpm.split(',').map((b: string) => parseInt(b.trim())) : [60, 80, 100];
      setBpmIndex(0);
      setCurrentBpm(bpmList[0]);
      setPerfectCount(0);
      setComboCount(0);

      // 计算通关所需的perfect数量
      const required = calculateRequiredHits(stage.drum);
      setRequiredPerfects(required);
      console.log('关卡', stageId, '需要', required, '个perfect才能升级BPM');

      setShowStageList(false);
      setUserHits(Array(16).fill(''));
    }
  };

  // 渲染16列图形
  const renderColumns = () => {
    const columns = [];
    const playbackSequence = drumParser.generatePlaybackSequence(
      currentStage.hat || 'a0a0,a0a0,a0a0,a0a0',
      currentStage.drum || 'k000,s000,k000,s000'
    );

    for (let i = 0; i < 16; i++) {
      const isActive = currentPosition !== null && i === currentPosition;
      const noteData = playbackSequence[i] || { hatChar: '0', drumChar: '0' };
      const isHatActive = noteData.hatChar === 'a';
      const isDrumKickActive = noteData.drumChar === 'k';
      const isDrumSnareActive = noteData.drumChar === 's';
      const isDrumComboActive = noteData.drumChar === 'u';

      columns.push(
        <div key={i} className={`${styles.column} ${isActive ? styles.active : ''}`}>
          <div className={styles.metronome}>
            {i % 4 === 0 ? (
              <div className={styles.strongBeat}>
                {isHatActive && 'X'}
              </div>
            ) : (
              <div className={styles.weakBeat}>
                {isHatActive && 'X'}
              </div>
            )}
          </div>

          <div className={styles.userSection}>
            {(isDrumSnareActive || isDrumComboActive) ? (
              <div className={`${styles.userSnare} ${userHits[i] === 's' || (userHits[i] === 'k' && isDrumComboActive) ? styles.hit : ''}`}>
                S
              </div>
            ) : (
              <div className={styles.emptyIndicator}></div>
            )}
          </div>

          <div className={styles.userSection}>
            {(isDrumKickActive || isDrumComboActive) ? (
              <div className={`${styles.userKick} ${userHits[i] === 'k' || (userHits[i] === 's' && isDrumComboActive) ? styles.hit : ''}`}>
                K
              </div>
            ) : (
              <div className={styles.emptyIndicator}></div>
            )}
          </div>
        </div>
      );
    }

    return columns;
  };

  // 渲染关卡列表
  if (showStageList) {
    return (
      <div className={styles.drumChallengePage}>
        <div className={styles.stageListContainer}>
          <button className={styles.preBackBtn} onClick={goToStart}>
            pre
          </button>

          <div className={styles.stageBoard}>
            <div className={styles.stageGrid}>
              {allLessons.map((lesson: any) => {
                const stageId = parseInt(lesson.id);
                const isCompleted = completedStages.has(stageId);
                const isLocked = false; // 测试模式：解锁所有关卡
                const bpmList = lesson.bpm ? lesson.bpm.split(',').map((b: string) => parseInt(b.trim())) : [60, 80, 100];

                return (
                  <div
                    key={lesson.id}
                    className={`${styles.stageCard} ${isCompleted ? styles.completed : ''} ${isLocked ? styles.locked : ''}`}
                    onClick={() => selectStage(stageId)}
                  >
                    <div className={styles.stageNumber}>第{stageId}关</div>
                    <div className={styles.stageName}>{lesson.name}</div>
                    <div className={styles.stageBpm}>BPM: {bpmList.join(' → ')}</div>
                    {isCompleted && <div className={styles.completedBadge}>✓</div>}
                    {isLocked && <div className={styles.lockedBadge}>🔒</div>}
                  </div>
                );
              })}
            </div>

            <div className={styles.stageCatsTop} aria-hidden="true">
              <figure className={styles.topCat}>
                <video
                  className={styles.stageCatVideo}
                  src={CATS[0].src}
                  autoPlay
                  loop
                  muted
                  playsInline
                  preload="auto"
                />
              </figure>
              <figure className={styles.topCatAlt}>
                <video
                  className={styles.stageCatVideo}
                  src={CATS[1].src}
                  autoPlay
                  loop
                  muted
                  playsInline
                  preload="auto"
                />
              </figure>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 游戏界面
  const bpmList = currentStage.bpm ? currentStage.bpm.split(',').map((b: string) => parseInt(b.trim())) : [60, 80, 100];

  return (
    <div className={styles.drumChallengePage}>
      <button className={styles.preBackBtn} onClick={goToStageList}>
        pre
      </button>

      <div className={styles.playingShell}>
        <div className={styles.drumHeader}>
          <h1>第{currentStageId}关：{currentStage.name || '未知关卡'}</h1>
        </div>

        <div className={styles.gameInfo}>
          <div className={styles.infoItem}>
            <span className={styles.infoLabel}>当前BPM:</span>
            <span className={styles.infoValue}>{currentBpm}</span>
            <span className={styles.infoLabel} style={{fontSize: '0.7em', opacity: 0.7}}>({((60000/currentBpm)/4).toFixed(1)}ms/格)</span>
          </div>
          <div className={styles.infoItem}>
            <span className={styles.infoLabel}>目标:</span>
            <span className={styles.infoValue}>{bpmList[bpmIndex]} → {bpmIndex < bpmList.length - 1 ? bpmList[bpmIndex + 1] : '通关'}</span>
          </div>
          <div className={`${styles.infoItem} ${styles.combo}`}>
            <span className={styles.infoLabel}>连击:</span>
            <span className={styles.infoValue}>{comboCount}/{requiredPerfects}</span>
          </div>
          <div className={styles.infoItem}>
            <span className={styles.infoLabel}>命中:</span>
            <span className={styles.infoValue}>{perfectCount}</span>
          </div>
        </div>

        {judgmentText && <div className={`${styles.judgmentFlash} ${judgmentText.includes('PERFECT') ? styles.perfect : judgmentText.includes('GREAT') ? styles.great : styles.good}`}>{judgmentText}</div>}

        <div className={styles.progressBarContainer}>
          <div className={styles.progressBar}>
            <div className={styles.progressFill} style={{ width: `${(comboCount / requiredPerfects) * 100}%` }}></div>
          </div>
        </div>

        <div className={styles.columnsContainer}>
          <div className={styles.columns}>
            {renderColumns()}
          </div>
        </div>

        <div className={styles.instruction}>
          <h3>操作说明</h3>
          <p>在黄色背景条到达时按下 <strong>K</strong> 键（底鼓）或 <strong>S</strong> 键（军鼓）。</p>
          <p>连续打出{requiredPerfects}次判定成功后，BPM会自动提升。完成所有BPM等级即可通关！</p>
          {settings.inputMode === 'insole' && (
            <p className="text-sm text-blue-400 mt-2">
              🦶 当前使用鞋垫模式，您配置的动作将自动触发K和S键
            </p>
          )}
        </div>
      </div>

      <div className={styles.playingCatsTop} aria-hidden="true">
        <figure className={styles.topCat}>
          <video
            className={styles.stageCatVideo}
            src={CATS[0].src}
            autoPlay
            loop
            muted
            playsInline
            preload="auto"
          />
        </figure>
        <figure className={styles.topCatAlt}>
          <video
            className={styles.stageCatVideo}
            src={CATS[3].src}
            autoPlay
            loop
            muted
            playsInline
            preload="auto"
          />
        </figure>
      </div>
    </div>
  );
};

/**
 * 架子鼓闯关主页面（包含状态机和DeviceProvider）
 */
const DrumChallengePageContent = () => {
  const searchParams = useSearchParams();
  const quickMode = searchParams.get('quick');
  const shouldQuickStartKeyboard = quickMode === 'keyboard';

  const [gameState, setGameState] = useState<'setup' | 'playing'>('setup');
  const [settings, setSettings] = useState<DrumSettings | null>(null);

  // 从 /start 进入时，默认直接进入“键盘闯关”
  useEffect(() => {
    if (!shouldQuickStartKeyboard) return;

    setSettings({
      ...DEFAULT_DRUM_SETTINGS,
      inputMode: 'keyboard',
    });
    setGameState('playing');
  }, [shouldQuickStartKeyboard]);

  const handleStartGame = (newSettings: DrumSettings) => {
    setSettings(newSettings);
    setGameState('playing');
  };

  return (
    <DeviceProvider>
      {gameState === 'setup' && (
        <DrumSetupScreen
          onStartGame={handleStartGame}
          onBack={() => window.location.href = '/'}
        />
      )}

      {gameState === 'playing' && settings && (
        <DrumChallengeGame settings={settings} />
      )}
    </DeviceProvider>
  );
};

export default function DrumChallengePage() {
  return (
    <Suspense fallback={null}>
      <DrumChallengePageContent />
    </Suspense>
  );
}
