/**
 * 智能鞋垫动作选择器组件
 * 用于选择将哪些鞋垫动作信号绑定到K/S键
 */

'use client'

import React from 'react'
import { Checkbox } from '@/components/ui/checkbox'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { INSOLE_ACTION_METADATA } from '@/types/drum-settings'
import { cn } from '@/lib/utils'

interface InsoleActionSelectorProps {
  selectedActions: number[]
  onChange: (selectedActions: number[]) => void
  label?: string
  className?: string
}

export function InsoleActionSelector({
  selectedActions,
  onChange,
  label = '选择动作',
  className,
}: InsoleActionSelectorProps) {
  const handleToggle = (signal: number) => {
    if (selectedActions.includes(signal)) {
      // 取消选择
      onChange(selectedActions.filter(s => s !== signal))
    } else {
      // 添加选择
      onChange([...selectedActions, signal].sort())
    }
  }

  const handleSelectAll = () => {
    onChange([1, 2, 3, 4, 5, 6])
  }

  const handleClear = () => {
    onChange([])
  }

  const handleSelectLeft = () => {
    onChange([1, 3, 5]) // 点左脚、踏左脚、跺左脚
  }

  const handleSelectRight = () => {
    onChange([2, 4, 6]) // 点右脚、踏右脚、跺右脚
  }

  return (
    <div className={cn('space-y-4', className)}>
      {/* 标题和快捷按钮 */}
      <div className="flex items-center justify-between">
        <Label className="text-base font-semibold">{label}</Label>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleSelectLeft}
            className="text-xs"
          >
            左脚
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleSelectRight}
            className="text-xs"
          >
            右脚
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleSelectAll}
            className="text-xs"
          >
            全选
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleClear}
            className="text-xs"
          >
            清空
          </Button>
        </div>
      </div>

      {/* 已选数量提示 */}
      <div className="text-sm text-muted-foreground">
        已选择 {selectedActions.length} 个动作
      </div>

      {/* 动作选择网格 */}
      <div className="grid grid-cols-2 gap-4">
        {INSOLE_ACTION_METADATA.map((action) => {
          const isSelected = selectedActions.includes(action.signal)
          const isLeftFoot = action.signal % 2 === 1

          return (
            <div
              key={action.signal}
              className={cn(
                'flex items-start space-x-3 rounded-lg border p-4 transition-all cursor-pointer hover:bg-accent/50',
                isSelected && 'bg-primary/10 border-primary'
              )}
              onClick={() => handleToggle(action.signal)}
            >
              <Checkbox
                id={`action-${action.signal}`}
                checked={isSelected}
                onCheckedChange={() => handleToggle(action.signal)}
                className="mt-1"
              />
              <div className="flex-1 space-y-1">
                <Label
                  htmlFor={`action-${action.signal}`}
                  className="flex items-center gap-2 text-sm font-medium cursor-pointer"
                >
                  <span className="text-2xl" role="img" aria-label={action.name}>
                    {action.icon}
                  </span>
                  <span>{action.name}</span>
                  <span
                    className={cn(
                      'text-xs px-2 py-0.5 rounded-full',
                      isLeftFoot
                        ? 'bg-blue-100 text-blue-700 dark:bg-blue-900 dark:text-blue-300'
                        : 'bg-green-100 text-green-700 dark:bg-green-900 dark:text-green-300'
                    )}
                  >
                    {isLeftFoot ? '左' : '右'}
                  </span>
                </Label>
                <p className="text-xs text-muted-foreground">
                  {action.description}
                </p>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
