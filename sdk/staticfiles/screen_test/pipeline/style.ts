// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { RoleClass } from './types'
import type { RoutingArrowKind } from './layout'

// Semantic color tokens used by every renderer component. Each falls back to a
// hard-coded hex so the SVG still renders if the NVE design tokens are missing
export const colors = {
    surface1: 'var(--nve-sys-layer-canvas-background, #111827)',
    surface2: 'var(--nve-sys-layer-container-background, #1f2937)',
    surface3: 'var(--nve-sys-layer-container-accent-background, #374151)',
    border: 'var(--nve-ref-border-color, #4b5563)',
    text: 'var(--nve-sys-text-color, #f3f4f6)',
    textMuted: 'var(--nve-sys-text-muted-color, #9ca3af)',
    ready: 'var(--nve-sys-visualization-categorical-cyan, #06b6d4)',
    running: 'var(--nve-sys-status-running-color, #3b82f6)',
    breakfix: 'var(--nve-sys-support-warning-emphasis-color, #f59e0b)',
    missing: 'var(--nve-sys-support-warning-color, #f59e0b)',
    unhealthy: 'var(--nve-sys-support-danger-color, #ef4444)',
    healthy: 'var(--nve-sys-support-success-color, #22c55e)',
    statusQueued: 'var(--nve-sys-status-queued-color, #4f46e5)',
    statusFailed: 'var(--nve-sys-status-failed-color, #dc2626)',
    statusRestarting: 'var(--nve-sys-status-restarting-color, #d97706)',
    statusIgnored: 'var(--nve-sys-status-ignored-color, #6b7280)',
} as const

export const tankStyle = {
    cellReady: colors.statusQueued,
    cellFailed: colors.statusFailed,
    cellErrored: colors.statusRestarting,
    cellSkipped: colors.statusIgnored,
} as const

export const handoffColor: Record<RoleClass, string> = {
    testing: colors.textMuted,
    graduation_target: colors.healthy,
    awaited_failure: colors.breakfix,
    unhealthy_failure: colors.unhealthy,
}

export const routingColor: Record<RoutingArrowKind, string> = {
    awaited_failure: colors.breakfix,
    unhealthy_failure: colors.unhealthy,
}

// Shared visual constants. Numbers that appear in both the live canvas and the
// legend live here so the two stay visually consistent
export const pipeStyle = {
    bodyColor: colors.surface3,
    fluidColor: colors.running,
    minStroke: 12,
    maxStroke: 72,
    fluidOpacity: 0.9,
    countFill: colors.text,
    annotationFill: colors.textMuted,
} as const

export const routingStyle = {
    strokeWidth: 2,
    dashArray: '5 4',
    opacity: 0.9,
    markerSize: 8,
} as const
