'use client'

/**
 * API 调试页面
 * 保留哼唱生成调试与前端音频 BPM 粗测能力
 */

import React from 'react'
import { useState } from 'react'
import { AudioBpmDebugPanel } from '@/components/audio-bpm-debug-panel'
import { HummingComposeDebugPanel } from '@/components/humming-compose-debug-panel'

/**
 * Debug 页面主内容
 */
const DebugPageContent: React.FC = () => {
  const [selectedPresetBeat, setSelectedPresetBeat] = useState<{
    file: File
    label: string
  } | null>(null)

  return (
    <div className="min-h-screen bg-gray-100">
      {/* 页头 */}
      <div className="bg-gradient-to-r from-blue-600 to-purple-600 text-white shadow-lg">
        <div className="max-w-7xl mx-auto px-6 py-6">
          <h1 className="text-3xl font-bold mb-2">🔬 API 调试控制台</h1>
          <p className="text-blue-100">哼唱模板编曲调试 / 音频 BPM 粗测</p>
        </div>
      </div>

      {/* 主内容 */}
      <div className="max-w-7xl mx-auto px-6 py-6">
        {/* API 调试面板：哼唱模板编曲（旋律+和弦+beat） */}
        <HummingComposeDebugPanel
          presetBeatFile={selectedPresetBeat?.file ?? null}
          presetBeatLabel={selectedPresetBeat?.label ?? ''}
        />

        {/* 前端 Web Audio API：音频 BPM 粗测 + 内置 Beat 库 */}
        <AudioBpmDebugPanel
          onBeatFileSelected={(file, label) => setSelectedPresetBeat({ file, label })}
        />
      </div>
    </div>
  )
}

/**
 * 调试页面入口
 */
export default function DebugPage() {
  return <DebugPageContent />
}
