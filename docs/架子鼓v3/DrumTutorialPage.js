import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import './DrumTutorialPage.css';
import drumPresetsData from '../data/drum/drumPresets.json';
const allDrumPresets = drumPresetsData['鼓组预设'];
// 只加载ID 40-60的鼓组预设
const drumPresets = allDrumPresets.filter(preset => {
  const id = parseInt(preset.id);
  return id >= 40 && id <= 60;
});
import { DrumParser } from '../utils/DrumParser.js';

// 移除全局变量，使用状态管理小节计数

const DrumTutorialPage = () => {
  const navigate = useNavigate();
  const [bpm, setBpm] = useState(80);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentPosition, setCurrentPosition] = useState(null);
  const [selectedPreset, setSelectedPreset] = useState(drumPresets[0]);
  const [userHits, setUserHits] = useState(Array(16).fill(''));
  const [currentMeasure, setCurrentMeasure] = useState(1);
  const [Tone, setTone] = useState(null);
  const [drumSounds, setDrumSounds] = useState(null);
  const intervalRef = useRef(null);
  const lastHitRef = useRef({ k: 0, s: 0 });
  const prevPositionRef = useRef(null);
  const drumParser = new DrumParser();

  // 从CDN加载tone.js
  useEffect(() => {
    const loadTone = () => {
      if (window.Tone) {
        setTone(window.Tone);
        return;
      }

      const script = document.createElement('script');
      script.src = 'https://unpkg.com/tone@latest/build/Tone.js';
      script.onload = () => {
        setTone(window.Tone);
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
        const sounds = {};
        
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
        const fallbackSounds = {};
        fallbackSounds.kick = new Tone.MembraneSynth({ pitchDecay: 0.05, octaves: 10 }).toDestination();
        fallbackSounds.snare = new Tone.NoiseSynth({ type: 'white' }).toDestination();
        fallbackSounds.hihat = new Tone.NoiseSynth({ type: 'white' }).toDestination();
        setDrumSounds(fallbackSounds);
      }
    };

    initDrumSounds();
  }, [Tone]);

  // 播放鼓点
  const playSound = (soundType) => {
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
  const beatTimestampsRef = useRef([]);

  // 初始化节奏点时间戳
  useEffect(() => {
    const now = Date.now();
    const intervalTime = (60000 / bpm) / 4;
    beatTimestampsRef.current = [];
    for (let i = 0; i < 16; i++) {
      beatTimestampsRef.current.push(now + i * intervalTime);
    }
  }, [bpm]);

  // 处理用户按键
  useEffect(() => {
    const handleKeyDown = (e) => {
      const currentTime = Date.now();
      
      // 播放声音（无论是否在节奏窗口内，确保按键都能映射到声音）
      if (e.key.toLowerCase() === 'k') {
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
      } else if (e.key.toLowerCase() === 's') {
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
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentPosition, bpm, drumSounds, userHits, selectedPreset.hat, selectedPreset.drum]);

  // 停止/开始控制
  const togglePlay = () => {
    if (isPlaying) {
      // 停止播放，回到未开始状态
      clearInterval(intervalRef.current);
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
        <div key={i} className={`column ${isActive ? 'active' : ''}`}>
          {/* 第一行：节拍器，直接在方形和圆形中显示X */}
          <div className="metronome">
            {i % 4 === 0 ? (
              <div className="strong-beat">
                {isHatActive && 'X'}
              </div>
            ) : (
              <div className="weak-beat">
                {isHatActive && 'X'}
              </div>
            )}
          </div>
          
          {/* 第二行：Snare军鼓 - 用户操作 */}
          <div className="user-section">
            {(isDrumSnareActive || isDrumComboActive) ? (
              <div id={`hit-snare-${i}`} className={`user-snare ${userHits[i] === 's' || (userHits[i] === 'k' && isDrumComboActive) ? 'hit' : ''}`}>
                S
              </div>
            ) : (
              <div className="empty-indicator"></div>
            )}
          </div>
          
          {/* 第三行：Kick底鼓 - 用户操作 */}
          <div className="user-section">
            {(isDrumKickActive || isDrumComboActive) ? (
              <div id={`hit-${i}`} className={`user-kick ${userHits[i] === 'k' || (userHits[i] === 's' && isDrumComboActive) ? 'hit' : ''}`}>
                K
              </div>
            ) : (
              <div className="empty-indicator"></div>
            )}
          </div>
        </div>
      );
    }
    
    return columns;
  };

  // 处理鼓组选择
  const handlePresetChange = (e) => {
    const selectedId = e.target.value;
    const selected = drumPresets.find(preset => preset.id === selectedId);
    if (selected) {
      setSelectedPreset(selected);
    }
  };

  return (
    <div className="drum-tutorial-page">
      <div className="drum-header">
        <button className="back-btn" onClick={() => navigate('/')}>
          返回首页
        </button>
        <h1>架子鼓入门练习</h1>
        <div className="control-panel">
          <div className="bpm-control">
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
          <button className={`play-btn ${isPlaying ? 'playing' : ''}`} onClick={togglePlay}>
            {isPlaying ? '停止' : '开始'}
          </button>
        </div>
      </div>
      
      <div className="preset-selection">
        <div className="preset-group">
          <h3>选择鼓组</h3>
          <div className="preset-options">
            <select 
              className="preset-select" 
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
      <div className="measure-info">
        <h3>当前小节</h3>
        <div className={`measure-display ${currentMeasure % 4 === 0 ? 'special-measure' : ''}`}>
          第 {currentMeasure} 小节
        </div>
      </div>
      
      <div className="columns-container">
        <div className="columns">
          {renderColumns()}
        </div>
      </div>
      
      <div className="instruction">
          <h3>操作说明</h3>
          <p>当黄色背景条移动到相应位置时，按下 <strong>K</strong> 键播放底鼓，按下 <strong>S</strong> 键播放军鼓。</p>
          <p>在节奏点的 ±100ms 内按下对应的键可触发闪动效果。</p>
        </div>
    </div>
  );
};

export default DrumTutorialPage;