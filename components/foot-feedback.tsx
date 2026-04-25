/**
 * FootFeedback - 脚部输入反馈组件
 *
 * 功能:
 * - 实时反馈来自智能鞋垫或键盘的输入
 * - 左右脚分别显示发光和波纹效果
 * - 自动识别输入来源(鞋垫/键盘)并映射到左右脚
 * - 波纹动画持续800ms后自动消失
 */

'use client'

import { useState, useEffect, useMemo } from 'react'
import { Footprints } from 'lucide-react'
import type { GameAction } from '@/types/sensor'

interface FootFeedbackProps {
  gameAction: GameAction | null     // 来自DeviceContext的最新动作
  inputMode: 'insole' | 'keyboard'  // 输入模式
  keyboardSignal?: number           // 键盘触发的信号(1-6)
}

interface RippleEffect {
  id: string
  side: 'left' | 'right'
  timestamp: number
}

/**
 * 根据信号值判断左右脚
 * @param signal 1-6的动作信号
 * @returns 'left' | 'right' | null
 */
const getFootSide = (signal: number): 'left' | 'right' | null => {
  if (signal === 0 || !signal) return null
  // 奇数信号=左脚(1,3,5), 偶数信号=右脚(2,4,6)
  return signal % 2 === 1 ? 'left' : 'right'
}

export function FootFeedback({ gameAction, inputMode, keyboardSignal }: FootFeedbackProps) {
  const [ripples, setRipples] = useState<RippleEffect[]>([])

  // 从不同输入源提取脚部信息
  const footSide = useMemo(() => {
    // 键盘模式：通过信号值判断
    if (inputMode === 'keyboard' && keyboardSignal) {
      return getFootSide(keyboardSignal)
    }

    // 鞋垫模式：从gameAction中获取
    if (inputMode === 'insole' && gameAction) {
      // 优先使用isLeftFoot字段
      if (typeof gameAction.data.isLeftFoot === 'boolean') {
        return gameAction.data.isLeftFoot ? 'left' : 'right'
      }
      // 降级方案：通过signal值判断
      return getFootSide(gameAction.data.signal)
    }

    return null
  }, [inputMode, keyboardSignal, gameAction])

  // 监听脚部触发，生成波纹动画
  useEffect(() => {
    if (!footSide) return

    const newRipple: RippleEffect = {
      id: `ripple-${Date.now()}-${Math.random()}`,
      side: footSide,
      timestamp: Date.now(),
    }

    setRipples((prev) => [...prev, newRipple])
  }, [footSide])

  // 清理过期的波纹动画
  useEffect(() => {
    const interval = setInterval(() => {
      const now = Date.now()
      setRipples((prev) => prev.filter((r) => now - r.timestamp < 800))
    }, 100)

    return () => clearInterval(interval)
  }, [])

  return (
    <div className="fixed bottom-0 left-0 right-0 h-20 bg-black/30 backdrop-blur-sm border-t border-white/10 z-20">
      <div className="container mx-auto h-full flex items-center justify-around px-8">
        {/* 左脚反馈区 */}
        <FootSide
          side="left"
          ripples={ripples.filter((r) => r.side === 'left')}
          color="blue"
        />

        {/* 右脚反馈区 */}
        <FootSide
          side="right"
          ripples={ripples.filter((r) => r.side === 'right')}
          color="purple"
        />
      </div>
    </div>
  )
}

/**
 * 单个脚部反馈区组件
 */
interface FootSideProps {
  side: 'left' | 'right'
  ripples: RippleEffect[]
  color: 'blue' | 'purple'
}

function FootSide({ side, ripples, color }: FootSideProps) {
  const hasRecentRipple = ripples.length > 0
  const latestRipple = ripples[ripples.length - 1]
  const timeSinceLatest = latestRipple ? Date.now() - latestRipple.timestamp : 999

  // 根据颜色选择样式
  const colorClasses = {
    blue: {
      icon: 'text-blue-400',
      glow: 'drop-shadow-[0_0_20px_rgba(59,130,246,0.8)]',
      ripple: 'border-blue-400',
    },
    purple: {
      icon: 'text-purple-400',
      glow: 'drop-shadow-[0_0_20px_rgba(168,85,247,0.8)]',
      ripple: 'border-purple-400',
    },
  }[color]

  return (
    <div className="relative w-20 h-20 flex items-center justify-center">
      {/* 背景圆 */}
      <div className="absolute inset-0 bg-gradient-to-br from-white/5 to-white/0 rounded-full border border-white/10" />

      {/* 脚印图标 */}
      <div
        className={`
          relative z-10 transition-all duration-200
          ${colorClasses.icon}
          ${hasRecentRipple && timeSinceLatest < 400 ? 'scale-125 ' + colorClasses.glow : 'scale-100'}
        `}
      >
        <Footprints className="h-10 w-10" />
      </div>

      {/* 标签 */}
      <div className="absolute -bottom-5 left-1/2 -translate-x-1/2">
        <div className="text-xs text-gray-400 font-medium whitespace-nowrap">
          {side === 'left' ? '左脚' : '右脚'}
        </div>
      </div>

      {/* 波纹动画 */}
      {ripples.map((ripple) => (
        <RippleAnimation
          key={ripple.id}
          timestamp={ripple.timestamp}
          color={colorClasses.ripple}
        />
      ))}
    </div>
  )
}

/**
 * 波纹动画组件
 */
interface RippleAnimationProps {
  timestamp: number
  color: string
}

function RippleAnimation({ timestamp, color }: RippleAnimationProps) {
  const [age, setAge] = useState(0)

  useEffect(() => {
    const interval = setInterval(() => {
      setAge(Date.now() - timestamp)
    }, 16) // 60fps

    return () => clearInterval(interval)
  }, [timestamp])

  // 动画参数
  const progress = Math.min(age / 800, 1) // 0-1
  const scale = 1 + progress * 2 // 从1倍放大到3倍
  const opacity = Math.max(0, 1 - progress) // 从1淡出到0

  return (
    <div
      className={`absolute inset-0 rounded-full border-4 ${color} pointer-events-none`}
      style={{
        transform: `scale(${scale})`,
        opacity,
        transition: 'all 16ms linear',
      }}
    />
  )
}
