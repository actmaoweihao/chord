'use client'

/**
 * DataDebugPanel - 数据帧调试面板
 * 用于实时查看和导出智能鞋垫发送的原始数据帧
 */

import React, { useState } from 'react'
import { useDataCollector } from '@/contexts/DataCollectorContext'
import type { RawDataFrameRecord } from '@/types/sensor'

export const DataDebugPanel: React.FC = () => {
  const {
    frames,
    latestFrame,
    stats,
    isCollecting,
    startCollecting,
    stopCollecting,
    clearData,
    downloadJSON,
    downloadCSV,
  } = useDataCollector()

  // UI状态
  const [selectedFrame, setSelectedFrame] = useState<RawDataFrameRecord | null>(null)
  const [showRawData, setShowRawData] = useState<boolean>(false)

  // 格式化时间
  const formatTime = (time: number) => {
    return (time / 1000).toFixed(3) + 's'
  }

  // 格式化字节数
  const formatBytes = (bytes: number) => {
    if (bytes < 1024) return bytes + ' B'
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(2) + ' KB'
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB'
  }

  // 转换为十六进制字符串（分组显示）
  const toHexString = (data: Uint8Array, groupSize: number = 16): string => {
    const lines: string[] = []
    for (let i = 0; i < data.length; i += groupSize) {
      const chunk = data.slice(i, i + groupSize)
      const hex = Array.from(chunk)
        .map(b => b.toString(16).padStart(2, '0').toUpperCase())
        .join(' ')
      const offset = i.toString(16).padStart(4, '0').toUpperCase()
      lines.push(`${offset}: ${hex}`)
    }
    return lines.join('\n')
  }

  // 渲染数据帧详情
  const renderFrameDetails = (frame: RawDataFrameRecord) => (
    <div className="border border-gray-300 rounded-lg p-4 bg-gray-50">
      <h3 className="text-lg font-semibold mb-3">数据帧详情</h3>

      {/* 基本信息 */}
      <div className="grid grid-cols-2 gap-2 mb-3 text-sm">
        <div>
          <span className="font-medium">ID:</span>{' '}
          <span className="text-gray-600 font-mono text-xs">{frame.id}</span>
        </div>
        <div>
          <span className="font-medium">设备:</span>{' '}
          <span className="text-gray-700">{frame.deviceName}</span>
        </div>
        <div>
          <span className="font-medium">数据长度:</span>{' '}
          <span className="text-gray-700">{frame.dataLength} 字节</span>
        </div>
      </div>

      {/* 时间信息（独立区域） */}
      <div className="mb-3 p-3 bg-gradient-to-r from-blue-50 to-purple-50 rounded border border-blue-200">
        <h4 className="text-sm font-semibold mb-2 text-blue-700">⏱️ 时间信息</h4>
        <div className="grid grid-cols-1 gap-2 text-sm">
          {/* 计算机接收时间 */}
          <div className="bg-white p-2 rounded">
            <div className="text-xs text-gray-500 mb-1">🖥️ 计算机接收时间</div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className="font-medium text-xs">相对:</span>{' '}
                <span className="text-gray-700 font-mono">{formatTime(frame.receiveTime)}</span>
              </div>
              <div>
                <span className="font-medium text-xs">绝对:</span>{' '}
                <span className="text-gray-700 font-mono text-xs">
                  {frame.receiveTimeAbsolute.toLocaleTimeString()}.
                  {frame.receiveTimeAbsolute.getMilliseconds().toString().padStart(3, '0')}
                </span>
              </div>
            </div>
          </div>

          {/* 硬件时间戳 */}
          {(frame.hardwareStartTime !== undefined || frame.hardwareEndTime !== undefined) && (
            <div className="bg-white p-2 rounded">
              <div className="text-xs text-gray-500 mb-1">🦿 硬件设备时间戳</div>
              <div className="grid grid-cols-3 gap-2">
                {frame.hardwareStartTime !== undefined && (
                  <div>
                    <span className="font-medium text-xs">开始:</span>{' '}
                    <span className="text-green-600 font-mono text-xs">{frame.hardwareStartTime} ms</span>
                  </div>
                )}
                {frame.hardwareEndTime !== undefined && (
                  <div>
                    <span className="font-medium text-xs">结束:</span>{' '}
                    <span className="text-blue-600 font-mono text-xs">{frame.hardwareEndTime} ms</span>
                  </div>
                )}
                {frame.hardwareStartTime !== undefined && frame.hardwareEndTime !== undefined && (
                  <div>
                    <span className="font-medium text-xs">持续:</span>{' '}
                    <span className="text-purple-600 font-mono text-xs">
                      {frame.hardwareEndTime - frame.hardwareStartTime} ms
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 解析信息 */}
      {frame.parsed && (
        <div className="mb-3 p-2 bg-white rounded border border-gray-200">
          <h4 className="text-sm font-semibold mb-2">解析信息</h4>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div>
              <span className="font-medium">帧头:</span>{' '}
              <span className="font-mono">0x{frame.parsed.frameHeader.toString(16).toUpperCase()}</span>
            </div>
            <div>
              <span className="font-medium">版本:</span> {frame.parsed.version}
            </div>
            <div>
              <span className="font-medium">指令码:</span>{' '}
              <span className="font-mono">0x{frame.parsed.opcode.toString(16).toUpperCase()}</span>
            </div>
            <div>
              <span className="font-medium">负载长度:</span> {frame.parsed.payloadLength} 字节
            </div>
            {frame.parsed.isLeftFoot !== undefined && (
              <div>
                <span className="font-medium">左/右脚:</span>{' '}
                <span className={frame.parsed.isLeftFoot ? 'text-blue-600' : 'text-green-600'}>
                  {frame.parsed.isLeftFoot ? '左脚 🦶' : '右脚 🦶'}
                </span>
              </div>
            )}
            {frame.parsed.sampleCount !== undefined && (
              <div>
                <span className="font-medium">采样数:</span> {frame.parsed.sampleCount}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 原始数据 */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <h4 className="text-sm font-semibold">原始数据 (十六进制)</h4>
          <button
            onClick={() => setShowRawData(!showRawData)}
            className="text-xs text-blue-600 hover:text-blue-800"
          >
            {showRawData ? '隐藏' : '显示'}
          </button>
        </div>
        {showRawData && (
          <pre className="bg-gray-900 text-green-400 p-3 rounded text-xs font-mono overflow-x-auto max-h-64 overflow-y-auto">
            {toHexString(frame.rawData)}
          </pre>
        )}
      </div>
    </div>
  )

  return (
    <div className="p-6 max-w-7xl mx-auto">
      <h1 className="text-3xl font-bold mb-6">🔍 数据帧调试面板</h1>

      {/* 控制区域 */}
      <div className="bg-white rounded-lg shadow-md p-6 mb-6">
        <h2 className="text-xl font-semibold mb-4">控制</h2>
        <div className="flex flex-wrap gap-3">
          <button
            onClick={isCollecting ? stopCollecting : startCollecting}
            className={`px-6 py-2 rounded font-medium transition-colors ${
              isCollecting
                ? 'bg-red-500 hover:bg-red-600 text-white'
                : 'bg-green-500 hover:bg-green-600 text-white'
            }`}
          >
            {isCollecting ? '⏹️ 停止收集' : '▶️ 开始收集'}
          </button>

          <button
            onClick={clearData}
            disabled={frames.length === 0}
            className="px-6 py-2 bg-gray-500 hover:bg-gray-600 disabled:bg-gray-300 disabled:cursor-not-allowed text-white rounded font-medium transition-colors"
          >
            🗑️ 清空数据
          </button>

          <button
            onClick={() => downloadJSON()}
            disabled={frames.length === 0}
            className="px-6 py-2 bg-blue-500 hover:bg-blue-600 disabled:bg-blue-300 disabled:cursor-not-allowed text-white rounded font-medium transition-colors"
          >
            📥 导出 JSON
          </button>

          <button
            onClick={() => downloadCSV()}
            disabled={frames.length === 0}
            className="px-6 py-2 bg-purple-500 hover:bg-purple-600 disabled:bg-purple-300 disabled:cursor-not-allowed text-white rounded font-medium transition-colors"
          >
            📊 导出 CSV
          </button>
        </div>

        {isCollecting && (
          <div className="mt-3 text-sm text-gray-600 flex items-center">
            <span className="inline-block w-3 h-3 bg-red-500 rounded-full mr-2 animate-pulse"></span>
            正在收集数据...
          </div>
        )}
      </div>

      {/* 统计信息 */}
      <div className="bg-white rounded-lg shadow-md p-6 mb-6">
        <h2 className="text-xl font-semibold mb-4">📊 统计信息</h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-blue-50 p-4 rounded-lg">
            <div className="text-sm text-gray-600 mb-1">总帧数</div>
            <div className="text-2xl font-bold text-blue-600">{stats.totalFrames}</div>
          </div>
          <div className="bg-green-50 p-4 rounded-lg">
            <div className="text-sm text-gray-600 mb-1">总数据量</div>
            <div className="text-2xl font-bold text-green-600">{formatBytes(stats.totalBytes)}</div>
          </div>
          <div className="bg-purple-50 p-4 rounded-lg">
            <div className="text-sm text-gray-600 mb-1">帧速率</div>
            <div className="text-2xl font-bold text-purple-600">{stats.frameRate.toFixed(1)} fps</div>
          </div>
          <div className="bg-orange-50 p-4 rounded-lg">
            <div className="text-sm text-gray-600 mb-1">数据速率</div>
            <div className="text-2xl font-bold text-orange-600">
              {formatBytes(stats.dataRate)}/s
            </div>
          </div>
        </div>

        {/* 设备统计 */}
        {Object.keys(stats.deviceCounts).length > 0 && (
          <div className="mt-4">
            <h3 className="text-sm font-semibold mb-2">各设备帧数</h3>
            <div className="flex flex-wrap gap-2">
              {Object.entries(stats.deviceCounts).map(([deviceName, count]) => (
                <div key={deviceName} className="bg-gray-100 px-3 py-1 rounded text-sm">
                  <span className="font-medium">{deviceName}:</span>{' '}
                  <span className="text-gray-600">{count} 帧</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 最新数据帧 */}
      {latestFrame && (
        <div className="bg-white rounded-lg shadow-md p-6 mb-6">
          <h2 className="text-xl font-semibold mb-4">📦 最新数据帧</h2>
          {renderFrameDetails(latestFrame)}
        </div>
      )}

      {/* 历史数据帧列表 */}
      <div className="bg-white rounded-lg shadow-md p-6">
        <h2 className="text-xl font-semibold mb-4">📜 历史数据帧（最近100帧）</h2>

        {frames.length === 0 ? (
          <div className="text-center py-8 text-gray-500">暂无数据帧记录</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-100 border-b">
                <tr>
                  <th className="px-4 py-2 text-left">序号</th>
                  <th className="px-4 py-2 text-left">设备</th>
                  <th className="px-4 py-2 text-left">计算机接收时间</th>
                  <th className="px-4 py-2 text-left">硬件时间(开始)</th>
                  <th className="px-4 py-2 text-left">硬件时间(结束)</th>
                  <th className="px-4 py-2 text-left">数据长度</th>
                  <th className="px-4 py-2 text-left">帧头</th>
                  <th className="px-4 py-2 text-left">左/右</th>
                  <th className="px-4 py-2 text-left">操作</th>
                </tr>
              </thead>
              <tbody>
                {frames.slice(-100).reverse().map((frame, index) => (
                  <tr
                    key={frame.id}
                    className="border-b hover:bg-gray-50 cursor-pointer"
                    onClick={() => setSelectedFrame(frame)}
                  >
                    <td className="px-4 py-2">{frames.length - index}</td>
                    <td className="px-4 py-2 font-medium">{frame.deviceName}</td>
                    <td className="px-4 py-2 font-mono text-xs">
                      {frame.receiveTimeAbsolute.toLocaleTimeString()}.
                      {frame.receiveTimeAbsolute.getMilliseconds().toString().padStart(3, '0')}
                    </td>
                    <td className="px-4 py-2 font-mono text-xs text-green-600">
                      {frame.hardwareStartTime !== undefined ? `${frame.hardwareStartTime} ms` : '-'}
                    </td>
                    <td className="px-4 py-2 font-mono text-xs text-blue-600">
                      {frame.hardwareEndTime !== undefined ? `${frame.hardwareEndTime} ms` : '-'}
                    </td>
                    <td className="px-4 py-2">{frame.dataLength} B</td>
                    <td className="px-4 py-2 font-mono text-xs">
                      {frame.parsed?.frameHeader
                        ? `0x${frame.parsed.frameHeader.toString(16).toUpperCase()}`
                        : '-'}
                    </td>
                    <td className="px-4 py-2">
                      {frame.parsed?.isLeftFoot !== undefined ? (
                        <span className={frame.parsed.isLeftFoot ? 'text-blue-600' : 'text-green-600'}>
                          {frame.parsed.isLeftFoot ? '左🦶' : '右🦶'}
                        </span>
                      ) : (
                        '-'
                      )}
                    </td>
                    <td className="px-4 py-2">
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          setSelectedFrame(frame)
                        }}
                        className="text-blue-600 hover:text-blue-800 text-xs"
                      >
                        查看
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 选中的数据帧详情（弹窗） */}
      {selectedFrame && (
        <div
          className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4"
          onClick={() => setSelectedFrame(null)}
        >
          <div
            className="bg-white rounded-lg shadow-xl max-w-3xl w-full max-h-[80vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sticky top-0 bg-white border-b px-6 py-4 flex items-center justify-between">
              <h3 className="text-lg font-semibold">数据帧详情</h3>
              <button
                onClick={() => setSelectedFrame(null)}
                className="text-gray-500 hover:text-gray-700 text-2xl"
              >
                ×
              </button>
            </div>
            <div className="p-6">{renderFrameDetails(selectedFrame)}</div>
          </div>
        </div>
      )}
    </div>
  )
}
