import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import './DrumChallengePage.css';
import drumLessonData from '../data/drum/drumLesson.json';
const allLessons = drumLessonData['鼓组预设'];
import { DrumParser } from '../utils/DrumParser.js';

const DrumChallengePage = () => {
  const navigate = useNavigate();
  const [currentStageId, setCurrentStageId] = useState(1);
  const [currentStage, setCurrentStage] = useState(allLessons[0] || {});
  const [bpmIndex, setBpmIndex] = useState(0); // 0: 60, 1: 80, 2: 100
  const [currentBpm, setCurrentBpm] = useState(() => {
    const firstLesson = allLessons[0];
    if (firstLesson && firstLesson.bpm) {
      const bpmList = firstLesson.bpm.split(',').map(b => parseInt(b.trim()));
      return bpmList[0];
    }
    return 60;
  });
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentPosition, setCurrentPosition] = useState(null);
  const [userHits, setUserHits] = useState(Array(16).fill(''));
  const [perfectCount, setPerfectCount] = useState(0);
  const [comboCount, setComboCount] = useState(0);
  const [requiredPerfects, setRequiredPerfects] = useState(8); // 动态计算的通关perfect数量
  const [showStageList, setShowStageList] = useState(true);
  const [completedStages, setCompletedStages] = useState(new Set());
  const [Tone, setTone] = useState(null);
  const [drumSounds, setDrumSounds] = useState(null);
  const [judgmentText, setJudgmentText] = useState(''); // Perfect/Great/Good
  // const [showMiss, setShowMiss] = useState(false); // 已移除Miss显示
  const intervalRef = useRef(null);
  const lastHitRef = useRef({ k: 0, s: 0 });
  const drumParser = new DrumParser();
  const hitStatusByBeatRef = useRef(new Map()); // 使用Map追踪每个累积节拍的hit状态
  const beatCountRef = useRef(0); // 累积的节拍计数（不循环，一直递增）
  const lastMissCheckBeatRef = useRef(-1); // 记录最后一次检查Miss的累积节拍，避免重复检测

  // 计算一个循环中需要打击的音符数量
  const calculateRequiredHits = (drumString) => {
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
        
        const kickBuffer = await Tone.Buffer.fromUrl('/audio/KickBass.wav');
        const snareBuffer = await Tone.Buffer.fromUrl('/audio/Snare.wav');
        const hihatBuffer = await Tone.Buffer.fromUrl('/audio/HitHat close.wav');
        
        sounds.kick = new Tone.Player(kickBuffer).toDestination();
        sounds.snare = new Tone.Player(snareBuffer).toDestination();
        sounds.hihat = new Tone.Player(hihatBuffer).toDestination();
        
        setDrumSounds(sounds);
      } catch (error) {
        console.error('初始化鼓声音效失败:', error);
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
  const checkJudgment = (timeDiff, expectedChar, pressedKey, beatCount) => {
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
          const bpmList = currentStage.bpm ? currentStage.bpm.split(',').map(b => parseInt(b.trim())) : [60, 80, 100];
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

  // 处理用户按键 - 优化为基于当前位置的判定
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (!isPlaying || currentPosition === null) return;
      
      const currentTime = Date.now();
      const key = e.key.toLowerCase();
      
      if (key !== 'k' && key !== 's') return;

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
      
      lastHitRef.current[key] = currentTime;
      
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
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isPlaying, currentPosition, currentBpm, drumSounds, userHits, currentStage, bpmIndex, perfectCount, comboCount, requiredPerfects]);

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
    
    // 记录播放开始时间（只在开始时设置一次，之后不再重置）
    playStartTimeRef.current = Date.now();
    beatCountRef.current = 0; // 重置累积节拍计数
    lastMissCheckBeatRef.current = -1; // 重置Miss检查计数
    setCurrentPosition(0);
    hitStatusByBeatRef.current.clear(); // 清空Map
    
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
      
      const currentTime = Date.now();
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
  }, [currentBpm, currentStage, drumSounds]);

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
  const selectStage = (stageId) => {
    // 检查是否可以选择该关卡（已禁用，测试模式）
    // if (stageId > 1 && !completedStages.has(stageId - 1)) {
    //   alert('请先完成上一关！');
    //   return;
    // }
    
    const stage = allLessons.find(lesson => parseInt(lesson.id) === stageId);
    if (stage) {
      stopPlay();
      setCurrentStageId(stageId);
      setCurrentStage(stage);
      const bpmList = stage.bpm ? stage.bpm.split(',').map(b => parseInt(b.trim())) : [60, 80, 100];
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
        <div key={i} className={`column ${isActive ? 'active' : ''}`}>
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
          
          <div className="user-section">
            {(isDrumSnareActive || isDrumComboActive) ? (
              <div className={`user-snare ${userHits[i] === 's' || (userHits[i] === 'k' && isDrumComboActive) ? 'hit' : ''}`}>
                S
              </div>
            ) : (
              <div className="empty-indicator"></div>
            )}
          </div>
          
          <div className="user-section">
            {(isDrumKickActive || isDrumComboActive) ? (
              <div className={`user-kick ${userHits[i] === 'k' || (userHits[i] === 's' && isDrumComboActive) ? 'hit' : ''}`}>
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

  // 渲染关卡列表
  if (showStageList) {
    return (
      <div className="drum-challenge-page">
        <div className="stage-list-container">
          <button className="back-btn" onClick={() => navigate('/')}>
            返回首页
          </button>
          <h1>架子鼓闯关</h1>
          <div className="stage-grid">
            {allLessons.map((lesson) => {
              const stageId = parseInt(lesson.id);
              const isCompleted = completedStages.has(stageId);
              const isLocked = false; // 测试模式：解锁所有关卡
              const bpmList = lesson.bpm ? lesson.bpm.split(',').map(b => parseInt(b.trim())) : [60, 80, 100];
              
              return (
                <div 
                  key={lesson.id} 
                  className={`stage-card ${isCompleted ? 'completed' : ''} ${isLocked ? 'locked' : ''}`}
                  onClick={() => selectStage(stageId)}
                >
                  <div className="stage-number">第{stageId}关</div>
                  <div className="stage-name">{lesson.name}</div>
                  <div className="stage-bpm">BPM: {bpmList.join(' → ')}</div>
                  {isCompleted && <div className="completed-badge">✓</div>}
                  {isLocked && <div className="locked-badge">🔒</div>}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // 游戏界面
  const bpmList = currentStage.bpm ? currentStage.bpm.split(',').map(b => parseInt(b.trim())) : [60, 80, 100];
  
  return (
    <div className="drum-challenge-page">
      <div className="drum-header">
        <button className="back-btn" onClick={() => {
          stopPlay();
          setPerfectCount(0);
          setComboCount(0);
          setShowStageList(true);
        }}>
          返回关卡列表
        </button>
        <h1>第{currentStageId}关：{currentStage.name || '未知关卡'}</h1>
      </div>
      
      <div className="game-info">
        <div className="info-item">
          <span className="info-label">当前BPM:</span>
          <span className="info-value">{currentBpm}</span>
          <span className="info-label" style={{fontSize: '0.7em', opacity: 0.7}}>({((60000/currentBpm)/4).toFixed(1)}ms/格)</span>
        </div>
        <div className="info-item">
          <span className="info-label">目标:</span>
          <span className="info-value">{bpmList[bpmIndex]} → {bpmIndex < bpmList.length - 1 ? bpmList[bpmIndex + 1] : '通关'}</span>
        </div>
        <div className="info-item combo">
          <span className="info-label">连击:</span>
          <span className="info-value">{comboCount}/{requiredPerfects}</span>
        </div>
        <div className="info-item">
          <span className="info-label">命中:</span>
          <span className="info-value">{perfectCount}</span>
        </div>
      </div>
      
      {judgmentText && <div className={`judgment-flash ${judgmentText.includes('PERFECT') ? 'perfect' : judgmentText.includes('GREAT') ? 'great' : 'good'}`}>{judgmentText}</div>}
      
      <div className="progress-bar-container">
        <div className="progress-bar">
          <div className="progress-fill" style={{ width: `${(comboCount / requiredPerfects) * 100}%` }}></div>
        </div>
      </div>
      
      <div className="columns-container">
        <div className="columns">
          {renderColumns()}
        </div>
      </div>
      
      <div className="instruction">
        <h3>操作说明</h3>
        <p>在黄色背景条到达时按下 <strong>K</strong> 键（底鼓）或 <strong>S</strong> 键（军鼓）。</p>
        <p>连续打出{requiredPerfects}次判定成功后，BPM会自动提升。完成所有BPM等级即可通关！</p>
      </div>
    </div>
  );
};

export default DrumChallengePage;

