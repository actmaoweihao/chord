'use client'

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import styles from './page.module.css';
import drumPresetsData from '@/data/drum/drumPresets.json';
const allDrumPresets = drumPresetsData['鼓组预设'];
// 只加载ID 40-62的鼓组预设
const drumPresets = allDrumPresets.filter(preset => {
  const id = parseInt(preset.id);
  return id >= 40 && id <= 62;
});
import { DrumParser } from '@/lib/drum/DrumParser';
import { DeviceProvider, useDevice } from '@/contexts/DeviceContext';
import { DrumSetupScreen } from '@/components/drum-setup-screen';
import { mapGameActionToDrumKey } from '@/lib/drum/drum-input-mapper';
import type { DrumSettings } from '@/types/drum-settings';

// 移除全局变量，使用状态管理小节计数

/**
 * 架子鼓入门游戏组件（内部，包裹在DeviceProvider内）
 */
const DrumTutorialGame = ({ settings }: { settings: DrumSettings }) => {
  const { gameAction } = useDevice();
  const router = useRouter();
  const [bpm, setBpm] = useState(80);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentPosition, setCurrentPosition] = useState<number | null>(null);
  const [selectedPreset, setSelectedPreset] = useState(drumPresets[0]);
  const [userHits, setUserHits] = useState(Array(16).fill(''));
  const [currentMeasure, setCurrentMeasure] = useState(1);
  const [Tone, setTone] = useState<any>(null);
  const [drumSounds, setDrumSounds] = useState<any>(null);
  const intervalRef = useRef<NodeJS.Timeout | null>(null);
  const lastHitRef = useRef<{ k: number; s: number; lastBeat?: number }>({ k: 0, s: 0 });
  const prevPositionRef = useRef<number | null>(null);
  const drumParser = new DrumParser();
  
  // 歌曲播放相关状态
  const [songAudio, setSongAudio] = useState<HTMLAudioElement | null>(null);
  const [isSongPlaying, setIsSongPlaying] = useState(false);
  const [songVolume, setSongVolume] = useState(0.5); // 默认音量50%
  const songAudioRef = useRef<HTMLAudioElement | null>(null);

  // 🔥 新增：鞋垫动作处理的ref（避免重复处理）
  const lastProcessedActionIdRef = useRef<string | null>(null);

  // 初始化歌曲音频（ID 61 和 ID 62）
  useEffect(() => {
    let audioFile = '';
    if (selectedPreset.id === '61') {
      audioFile = '/晴天简化.MP3';
    } else if (selectedPreset.id === '62') {
      audioFile = '/平凡之路简化.MP3';
    }
    
    if (audioFile) {
      const audio = new Audio(audioFile);
      audio.volume = songVolume; // 设置初始音量
      songAudioRef.current = audio;
      setSongAudio(audio);
      
      // 监听播放结束
      audio.addEventListener('ended', () => {
        setIsSongPlaying(false);
      });
      
      return () => {
        audio.pause();
        audio.src = '';
        songAudioRef.current = null;
      };
    } else {
      // 如果切换到其他预设，停止并清除音频
      if (songAudioRef.current) {
        songAudioRef.current.pause();
        songAudioRef.current.src = '';
        songAudioRef.current = null;
      }
      setSongAudio(null);
      setIsSongPlaying(false);
    }
  }, [selectedPreset.id, songVolume]);

  // 更新歌曲音量
  useEffect(() => {
    if (songAudioRef.current) {
      songAudioRef.current.volume = songVolume;
    }
  }, [songVolume]);

  // 从CDN加载tone.js
  useEffect(() => {
    const loadTone = () => {
      if ((window as any).Tone) {
        setTone((window as any).Tone);
        return;
      }

      const script = document.createElement('script');
      script.src = 'https://unpkg.com/tone@latest/build/Tone.js';
      script.onload = () => {
        setTone((window as any).Tone);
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

        // 创建音频缓冲区加载器
        const kickBuffer = await Tone.Buffer.fromUrl('/audio/KickBass.wav');
        const snareBuffer = await Tone.Buffer.fromUrl('/audio/Snare.wav');
        const hihatBuffer = await Tone.Buffer.fromUrl('/audio/HitHat close.wav');

        // 创建采样器
        sounds.kick = new Tone.Player(kickBuffer).toDestination();
        sounds.snare = new Tone.Player(snareBuffer).toDestination();
        sounds.hihat = new Tone.Player(hihatBuffer).toDestination();

        setDrumSounds(sounds);
      } catch (error) {
        console.error('初始化鼓声音效失败:', error);
        // 降级方案：创建简单的合成器声音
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

    switch (soundType) {
      case 'k':
        if (drumSounds.kick instanceof Tone.Player) {
          // 先停止之前的播放，然后重新开始
          drumSounds.kick.stop();
          // 重新设置音频处理参数，减少过度失真
          // 移除之前可能创建的滤波器和压缩器
          if (drumSounds.kickFilter) {
            drumSounds.kick.disconnect();
            drumSounds.kickFilter.disconnect();
            drumSounds.kickFilter.dispose();
            drumSounds.kickFilter = null;
          }
          if (drumSounds.kickCompressor) {
            drumSounds.kick.disconnect();
            drumSounds.kickCompressor.disconnect();
            drumSounds.kickCompressor.dispose();
            drumSounds.kickCompressor = null;
          }
          // 设置更合理的音量，避免破音
          drumSounds.kick.volume.value = -6; // 减少音量降低量
          // 直接连接到输出，避免过多处理
          drumSounds.kick.connect(Tone.getDestination());
          drumSounds.kick.start();
        } else {
          // 使用合成器声音
          drumSounds.kick.triggerAttackRelease('A1', '4n');
        }
        break;
      case 's':
        if (drumSounds.snare instanceof Tone.Player) {
          // 先停止之前的播放，然后重新开始
          drumSounds.snare.stop();
          drumSounds.snare.start();
        } else {
          // 使用合成器声音
          drumSounds.snare.triggerAttackRelease('4n', 0.1);
        }
        break;
      case 'a':
        if (drumSounds.hihat instanceof Tone.Player) {
          // 先停止之前的播放，然后重新开始
          drumSounds.hihat.stop();
          drumSounds.hihat.start();
        } else {
          // 使用合成器声音
          drumSounds.hihat.triggerAttackRelease('8n', 0.05);
        }
        break;
      case 'u':
        // u符号：同时播放kick和snare（组合音）
        if (drumSounds.kick instanceof Tone.Player) {
          drumSounds.kick.stop();
          drumSounds.kick.volume.value = -8; // 组合时稍微降低音量避免过载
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

  // 存储所有节奏点的时间戳
  const beatTimestampsRef = useRef<number[]>([]);

  // 初始化节奏点时间戳
  useEffect(() => {
    const now = Date.now();
    const intervalTime = (60000 / bpm) / 4;
    beatTimestampsRef.current = [];
    for (let i = 0; i < 16; i++) {
      beatTimestampsRef.current.push(now + i * intervalTime);
    }
  }, [bpm]);

  /**
   * 🔥 核心击鼓逻辑（统一处理键盘和鞋垫输入）
   */
  const handleDrumHit = useCallback((key: 'k' | 's') => {
    const currentTime = Date.now();

    // 播放声音（无论是否在节奏窗口内，确保按键都能映射到声音）
    if (key === 'k') {
        // 检查当前位置是否有u符号，如果有则播放组合音
        let shouldPlayUSound = false;
        if (beatTimestampsRef.current && beatTimestampsRef.current.length > 0) {
          for (let i = 0; i < beatTimestampsRef.current.length; i++) {
            const beatTime = beatTimestampsRef.current[i];
            const timeDiff = Math.abs(currentTime - beatTime);
            if (timeDiff <= 100) {
              const playbackSequence = drumParser.generatePlaybackSequence(
                selectedPreset.hat,
                selectedPreset.drum
              );
              const noteData = playbackSequence[i] || { hatChar: '0', drumChar: '0' };
              if (noteData.drumChar === 'u') {
                shouldPlayUSound = true;
                break;
              }
            }
          }
        }

        if (shouldPlayUSound) {
          playSound('u');
        } else {
          playSound('k');
        }
        lastHitRef.current.k = currentTime;

        // 安全检查：确保beatTimestampsRef不为空
        if (beatTimestampsRef.current && beatTimestampsRef.current.length > 0) {
          let closestMatchIndex = -1;
          let minTimeDiff = Infinity;

          // 先找到最接近的时间点
          for (let i = 0; i < beatTimestampsRef.current.length; i++) {
            const beatTime = beatTimestampsRef.current[i];
            const timeDiff = Math.abs(currentTime - beatTime);

            // 精确时间判定窗口：前100ms到后100ms
            if (timeDiff <= 100) {
              // 检查该位置是否有kick指示或u符号（同时播放k和s）
              const playbackSequence = drumParser.generatePlaybackSequence(
                selectedPreset.hat,
                selectedPreset.drum
              );
              const noteData = playbackSequence[i] || { hatChar: '0', drumChar: '0' };

              if ((noteData.drumChar === 'k' || noteData.drumChar === 'u') && timeDiff < minTimeDiff) {
                minTimeDiff = timeDiff;
                closestMatchIndex = i;
              }
            }
          }

          // 如果在有效时间窗口内且位置有鼓谱显示，则触发高亮效果
          if (closestMatchIndex !== -1) {
            // 更新userHits状态以触发高亮效果
            setUserHits(prev => {
              const newHits = [...prev];
              newHits[closestMatchIndex] = 'k';
              return newHits;
            });

            // 200ms后清除高亮效果
            setTimeout(() => {
              setUserHits(prev => {
                const newHits = [...prev];
                if (newHits[closestMatchIndex] === 'k') {
                  newHits[closestMatchIndex] = '';
                }
                return newHits;
              });
            }, 200);

        console.log('K键命中:', { closestMatchIndex, currentTime, beatTime: beatTimestampsRef.current[closestMatchIndex] });
          }
        }
    } else if (key === 's') {
        // 检查当前位置是否有u符号，如果有则播放组合音
        let shouldPlayUSound = false;
        if (beatTimestampsRef.current && beatTimestampsRef.current.length > 0) {
          for (let i = 0; i < beatTimestampsRef.current.length; i++) {
            const beatTime = beatTimestampsRef.current[i];
            const timeDiff = Math.abs(currentTime - beatTime);
            if (timeDiff <= 100) {
              const playbackSequence = drumParser.generatePlaybackSequence(
                selectedPreset.hat,
                selectedPreset.drum
              );
              const noteData = playbackSequence[i] || { hatChar: '0', drumChar: '0' };
              if (noteData.drumChar === 'u') {
                shouldPlayUSound = true;
                break;
              }
            }
          }
        }

        if (shouldPlayUSound) {
          playSound('u');
        } else {
          playSound('s');
        }
        lastHitRef.current.s = currentTime;

        // 安全检查：确保beatTimestampsRef不为空
        if (beatTimestampsRef.current && beatTimestampsRef.current.length > 0) {
          let closestMatchIndex = -1;
          let minTimeDiff = Infinity;

          // 先找到最接近的时间点
          for (let i = 0; i < beatTimestampsRef.current.length; i++) {
            const beatTime = beatTimestampsRef.current[i];
            const timeDiff = Math.abs(currentTime - beatTime);

            // 精确时间判定窗口：前100ms到后100ms
            if (timeDiff <= 100) {
              // 检查该位置是否有snare指示或u符号（同时播放k和s）
              const playbackSequence = drumParser.generatePlaybackSequence(
                selectedPreset.hat,
                selectedPreset.drum
              );
              const noteData = playbackSequence[i] || { hatChar: '0', drumChar: '0' };

              if ((noteData.drumChar === 's' || noteData.drumChar === 'u') && timeDiff < minTimeDiff) {
                minTimeDiff = timeDiff;
                closestMatchIndex = i;
              }
            }
          }

          // 如果在有效时间窗口内且位置有鼓谱显示，则触发高亮效果
          if (closestMatchIndex !== -1) {
            // 更新userHits状态以触发高亮效果
            setUserHits(prev => {
              const newHits = [...prev];
              newHits[closestMatchIndex] = 's';
              return newHits;
            });

            // 200ms后清除高亮效果
            setTimeout(() => {
              setUserHits(prev => {
                const newHits = [...prev];
                if (newHits[closestMatchIndex] === 's') {
                  newHits[closestMatchIndex] = '';
                }
                return newHits;
              });
            }, 200);

        console.log('S键命中:', { closestMatchIndex, currentTime, beatTime: beatTimestampsRef.current[closestMatchIndex] });
          }
        }
    }
  }, [bpm, drumSounds, userHits, selectedPreset.hat, selectedPreset.drum]);

  // 🔥 处理鞋垫输入（直接调用，无KeyboardEvent中间层）
  useEffect(() => {
    if (typeof window === 'undefined') return; // 服务器端跳过
    if (settings.inputMode !== 'insole' || !gameAction) return;

    // 避免重复处理同一个动作
    if (gameAction.id === lastProcessedActionIdRef.current) return;
    lastProcessedActionIdRef.current = gameAction.id;

    // 🔥 性能监控：记录动作发生时间
    const actionTimestamp = gameAction.timestamp.getTime();
    const processingStartTime = Date.now();

    // 将鞋垫信号映射到K/S键
    const mappedKey = mapGameActionToDrumKey(gameAction, settings.actionMapping);
    if (!mappedKey) return; // 信号未绑定

    // 🔥 直接调用击鼓函数，无KeyboardEvent路径
    handleDrumHit(mappedKey);

    // 🔥 性能监控：计算延迟
    const processingEndTime = Date.now();
    const totalLatency = processingEndTime - actionTimestamp;
    const processingTime = processingEndTime - processingStartTime;

    console.log(`⏱️ 输入延迟分析:`, {
      动作信号: gameAction.data.signal,
      映射按键: mappedKey.toUpperCase(),
      传感器到处理: `${totalLatency}ms`,
      处理耗时: `${processingTime}ms`,
    });
  }, [gameAction, settings, handleDrumHit]);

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

  // 停止/开始控制
  const togglePlay = () => {
    if (isPlaying) {
      // 停止播放，回到未开始状态
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
      }
      setCurrentPosition(null); // 回到未开始状态
      setCurrentMeasure(1); // 重置小节数为1
      beatTimestampsRef.current = []; // 清空时间戳
    } else {
      // 开始播放，从位置0开始
      setCurrentPosition(0); // 从位置0开始

      // 确保BPM在合理范围内
      const clampedBpm = Math.max(40, Math.min(200, bpm));
      const intervalTime = (60000 / clampedBpm) / 4; // 16分音符的时间间隔

      // 确保beatTimestampsRef已经初始化
      if (beatTimestampsRef.current.length === 0) {
        const now = Date.now();
        beatTimestampsRef.current = [];
        for (let i = 0; i < 16; i++) {
          beatTimestampsRef.current.push(now + i * intervalTime);
        }
      }

      intervalRef.current = setInterval(() => {
        setCurrentPosition((prev) => {
          // 如果prev为null，则从0开始
          if (prev === null) return 0;

          const newPos = (prev + 1) % 16;

          // 更新所有节奏点的时间戳（向前滚动一个周期）
          const nextBeatTime = beatTimestampsRef.current[newPos] + intervalTime * 16;
          beatTimestampsRef.current[newPos] = nextBeatTime;

          // 使用DrumParser生成播放序列
          const playbackSequence = drumParser.generatePlaybackSequence(
            selectedPreset.hat,
            selectedPreset.drum
          );

          // 播放当前十六分音符的声音
          if (playbackSequence[newPos]) {
            const { hatChar } = playbackSequence[newPos];

            // 只播放踩镲声音，k和s由用户手动触发
            if (hatChar === 'a') {
              playSound('a');
            }
          }

          lastHitRef.current.lastBeat = Date.now();

          // 确保在每次位置更新时都返回新的位置值
          return newPos;
        });
      }, intervalTime);
    }
    setIsPlaying(!isPlaying);
  };

  // 监听currentPosition变化，在位置从15变为0时递增小节数
  useEffect(() => {
    if (currentPosition === 0 && prevPositionRef.current === 15) {
      setCurrentMeasure(prev => prev + 1);
    }
    prevPositionRef.current = currentPosition;
  }, [currentPosition]);

  // 清理interval
  useEffect(() => {
    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
      }
    };
  }, []);

  // 渲染16列图形
  const renderColumns = () => {
    const columns = [];

    // 使用DrumParser生成播放序列用于渲染
    const playbackSequence = drumParser.generatePlaybackSequence(
      selectedPreset.hat,
      selectedPreset.drum
    );

    for (let i = 0; i < 16; i++) {
      const isActive = currentPosition !== null && i === currentPosition;

      // 从播放序列获取当前十六分音符的数据
      const noteData = playbackSequence[i] || { hatChar: '0', drumChar: '0' };
      const isHatActive = noteData.hatChar === 'a';
      const isDrumKickActive = noteData.drumChar === 'k';
      const isDrumSnareActive = noteData.drumChar === 's';
      const isDrumComboActive = noteData.drumChar === 'u'; // u符号：同时播放底鼓和军鼓

      columns.push(
        <div key={i} className={`${styles.column} ${isActive ? styles.active : ''}`}>
          {/* 第一行：节拍器，直接在方形和圆形中显示X */}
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

          {/* 第二行：Snare军鼓 - 用户操作 */}
          <div className={styles.userSection}>
            {(isDrumSnareActive || isDrumComboActive) ? (
              <div id={`hit-snare-${i}`} className={`${styles.userSnare} ${userHits[i] === 's' || (userHits[i] === 'k' && isDrumComboActive) ? styles.hit : ''}`}>
                S
              </div>
            ) : (
              <div className={styles.emptyIndicator}></div>
            )}
          </div>

          {/* 第三行：Kick底鼓 - 用户操作 */}
          <div className={styles.userSection}>
            {(isDrumKickActive || isDrumComboActive) ? (
              <div id={`hit-${i}`} className={`${styles.userKick} ${userHits[i] === 'k' || (userHits[i] === 's' && isDrumComboActive) ? styles.hit : ''}`}>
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

  // 处理鼓组选择
  const handlePresetChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const selectedId = e.target.value;
    const selected = drumPresets.find(preset => preset.id === selectedId);
    if (selected) {
      setSelectedPreset(selected);
    }
  };

  // 播放歌曲（ID 61 和 ID 62）
  const handlePlaySong = async () => {
    if (!songAudioRef.current) return;
    
    try {
      if (isSongPlaying) {
        // 暂停歌曲和鼓谱
        songAudioRef.current.pause();
        setIsSongPlaying(false);
        
        // 停止鼓谱播放
        if (intervalRef.current) {
          clearInterval(intervalRef.current);
        }
        setCurrentPosition(null);
        setIsPlaying(false);
      } else {
        // 根据不同的ID设置不同的BPM和延迟时间
        // 延时配置同步自演奏模式 game-screen-v2.tsx 的 MUSIC_OFFSET
        const targetBpm = selectedPreset.id === '61' ? 68.4 : selectedPreset.id === '62' ? 84 : 80;
        const drumStartDelay = selectedPreset.id === '61' 
          ? 7350  // 晴天: 7 + 21/60 = 7.35秒
          : selectedPreset.id === '62' 
            ? 5733  // 平凡之路: 5 + 44/60 = 5.733秒
            : 0;
        setBpm(targetBpm);
        
        // 先停止正在播放的鼓谱
        if (intervalRef.current) {
          clearInterval(intervalRef.current);
        }
        setCurrentPosition(null);
        setIsPlaying(false);
        
        // 播放歌曲
        songAudioRef.current.currentTime = 0;
        await songAudioRef.current.play();
        setIsSongPlaying(true);
        
        // 延迟后启动鼓谱播放
        setTimeout(() => {
          // 确保歌曲还在播放中才启动鼓谱
          if (songAudioRef.current && !songAudioRef.current.paused) {
            setCurrentPosition(0);
            setIsPlaying(true);
            
            const intervalTime = (60000 / targetBpm) / 4; // 使用新的BPM
            
            // 初始化时间戳
            const now = Date.now();
            beatTimestampsRef.current = [];
            for (let i = 0; i < 16; i++) {
              beatTimestampsRef.current.push(now + i * intervalTime);
            }
            
            intervalRef.current = setInterval(() => {
              setCurrentPosition((prev) => {
                if (prev === null) return 0;
                const newPos = (prev + 1) % 16;
                
                // 更新时间戳
                const nextBeatTime = beatTimestampsRef.current[newPos] + intervalTime * 16;
                beatTimestampsRef.current[newPos] = nextBeatTime;
                
                // 播放序列
                const playbackSequence = drumParser.generatePlaybackSequence(
                  selectedPreset.hat,
                  selectedPreset.drum
                );
                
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
          }
        }, drumStartDelay);
      }
    } catch (error) {
      console.error('播放歌曲失败:', error);
    }
  };

  return (
    <div className={styles.drumTutorialPage}>
      <div className={styles.drumHeader}>
        <button className={styles.backBtn} onClick={() => router.push('/')}>
          返回首页
        </button>
        <h1>架子鼓入门练习</h1>
        <div className={styles.controlPanel}>
          <div className={styles.bpmControl}>
            <label htmlFor="bpm">BPM: {bpm}</label>
            <input
              id="bpm"
              type="range"
              min="40"
              max="120"
              value={bpm}
              onChange={(e) => setBpm(Number(e.target.value))}
            />
          </div>
          <button className={`${styles.playBtn} ${isPlaying ? styles.playing : ''}`} onClick={togglePlay}>
            {isPlaying ? '停止' : '开始'}
          </button>
        </div>
      </div>

      <div className={styles.presetSelection}>
        <div className={styles.presetGroup}>
          <h3>选择鼓组</h3>
          <div className={styles.presetOptions}>
            <select
              className={styles.presetSelect}
              value={selectedPreset.id}
              onChange={handlePresetChange}
            >
              {drumPresets.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  ID:{preset.id} - {preset.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* 添加当前小节显示 */}
      <div className={styles.measureInfo}>
        <h3>当前小节</h3>
        <div className={`${styles.measureDisplay} ${currentMeasure % 4 === 0 ? styles.specialMeasure : ''}`}>
          第 {currentMeasure} 小节
        </div>
      </div>

      <div className={styles.columnsContainer}>
        <div className={styles.columns}>
          {renderColumns()}
        </div>
      </div>

      {/* 当选中ID 61或62时显示歌曲播放卡片 */}
      {(selectedPreset.id === '61' || selectedPreset.id === '62') && (
        <div className={styles.songPlayerCard}>
          <div className={styles.songInfo}>
            <h3>
              {selectedPreset.id === '61' ? '🎵 晴天 - 周杰伦' : '🎵 平凡之路 - 朴树'}
            </h3>
            <p>跟着伴奏一起练习吧！</p>
          </div>
          
          <div className={styles.songControls}>
            <button 
              className={`${styles.songPlayBtn} ${isSongPlaying ? styles.songPlaying : ''}`}
              onClick={handlePlaySong}
            >
              {isSongPlaying ? '⏸ 暂停' : '▶ 播放伴奏'}
            </button>
            
            <div className={styles.volumeControl}>
              <span className={styles.volumeIcon}>🔊</span>
              <input
                type="range"
                min="0"
                max="100"
                value={songVolume * 100}
                onChange={(e) => setSongVolume(Number(e.target.value) / 100)}
                className={styles.volumeSlider}
              />
              <span className={styles.volumeValue}>{Math.round(songVolume * 100)}%</span>
            </div>
          </div>
          
          <div className={styles.songTip}>
            💡 点击播放后，BPM将自动调整为{selectedPreset.id === '61' ? '68.4' : '84'}
            {selectedPreset.id === '61' && '，鼓谱将在音乐播放 7.35 秒后开始同步'}
            {selectedPreset.id === '62' && '，鼓谱将在音乐播放 5.73 秒后开始同步'}
          </div>
        </div>
      )}

      <div className={styles.instruction}>
        <h3>操作说明</h3>
        <p>当黄色背景条移动到相应位置时，按下 <strong>K</strong> 键播放底鼓，按下 <strong>S</strong> 键播放军鼓。</p>
        <p>在节奏点的 ±100ms 内按下对应的键可触发闪动效果。</p>
        {settings.inputMode === 'insole' && (
          <p className="text-sm text-blue-400 mt-2">
            🦶 当前使用鞋垫模式，您配置的动作将自动触发K和S键
          </p>
        )}
      </div>
    </div>
  );
};

/**
 * 架子鼓入门主页面（包含状态机和DeviceProvider）
 */
const DrumTutorialPage = () => {
  const [gameState, setGameState] = useState<'setup' | 'playing'>('setup');
  const [settings, setSettings] = useState<DrumSettings | null>(null);

  const handleStartGame = (newSettings: DrumSettings) => {
    setSettings(newSettings);
    setGameState('playing');
  };

  const handleBackToSetup = () => {
    setGameState('setup');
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
        <DrumTutorialGame settings={settings} />
      )}
    </DeviceProvider>
  );
};

export default DrumTutorialPage;
