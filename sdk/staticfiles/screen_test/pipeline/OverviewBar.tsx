// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { ReactNode } from 'react'
import type { PipelineOverviewStats } from './types'

function formatCycleTime(seconds: number): string {
    if (!isFinite(seconds) || seconds <= 0) return '—'
    const h = Math.floor(seconds / 3600)
    const m = Math.floor((seconds % 3600) / 60)
    if (h === 0) return `${m}m`
    return `${h}h ${m}m`
}

type StatCardProps = {
    id: string
    label: string
    tooltip: string
    primary: ReactNode
    secondary?: string
    href?: string
}

function StatCard({
    id,
    label,
    tooltip,
    primary,
    secondary,
    href,
}: StatCardProps) {
    const tipId = `overview-${id}-tip`
    const content = (
        <div nve-layout="column gap:xs">
            <div nve-layout="row gap:xxs align:center">
                <span
                    nve-text="body xs muted"
                    style={{
                        textTransform: 'uppercase',
                        letterSpacing: '0.05em',
                    }}
                >
                    {label}
                </span>
                <nve-tooltip id={tipId}>{tooltip}</nve-tooltip>
                <nve-icon-button
                    interestfor={tipId}
                    container="flat"
                    icon-name="information-circle"
                    size="sm"
                    aria-label={`About ${label}`}
                />
            </div>
            <div nve-text={href ? 'heading link' : 'heading'}>{primary}</div>
            {secondary !== undefined && (
                <span nve-text="body xs muted">{secondary}</span>
            )}
        </div>
    )
    if (!href) {
        return content
    }
    return (
        <a
            href={href}
            aria-label={`View ${label.toLowerCase()} nodes in log`}
            style={{ textDecoration: 'none', cursor: 'pointer' }}
        >
            {content}
        </a>
    )
}

type OverviewBarProps = {
    stats: PipelineOverviewStats | null
    // Link for the MISSING tile, pointing at the log's is_missing filter. Undefined when
    // there's nothing to link to (no missing nodes).
    missingLogHref?: string
}

export function OverviewBar({ stats, missingLogHref }: OverviewBarProps) {
    if (!stats) return null

    const cycleTime = formatCycleTime(stats.avgCycleSeconds)
    const p95CycleTime = formatCycleTime(stats.p95CycleSeconds)
    const prevCycleTime = formatCycleTime(stats.prevCycleSeconds)
    const shortLabel = stats.shortWindowLabel
    const longLabel = stats.longWindowLabel
    const rateUnit = stats.rateUnit

    return (
        <section
            aria-label="Pipeline overview"
            nve-layout="row gap:xl align:center"
            style={{
                padding: 'var(--spacing-md) var(--spacing-lg)',
                borderBottom: '1px solid var(--separator-color)',
            }}
        >
            <StatCard
                id="in-pipeline"
                label="IN PIPELINE"
                tooltip="Nodes currently active in the touchless pipeline across all phases."
                primary={`${stats.inPipelineCount} nodes`}
                secondary={`${stats.inPipelineRunning} running`}
            />
            <nve-divider orientation="vertical" />
            <StatCard
                id="throughput"
                label="THROUGHPUT"
                tooltip={`Rate of nodes completing the full pipeline (moved to healthy) over the last ${shortLabel}. Failure rate is sent-to-unhealthy / (moved-to-healthy + sent-to-unhealthy) over the same window — breakfix routings aren't counted since those nodes haven't reached a final outcome yet.`}
                primary={`${Math.round(stats.throughputRate)} nodes / ${rateUnit} @ ${(stats.failureRate * 100).toFixed(0)}% failure`}
                secondary={`last ${shortLabel} · ${longLabel} avg ${stats.throughputAvg.toFixed(1)} / ${rateUnit}`}
            />
            <nve-divider orientation="vertical" />
            <StatCard
                id="cycle-time"
                label="AVG CYCLE TIME"
                tooltip={`Average time from a node entering the pipeline's first phase to completing the pipeline (moved to healthy), over the last ${longLabel}. Baseline is the prior ${longLabel}.`}
                primary={cycleTime}
                secondary={`last ${longLabel} · baseline ${prevCycleTime}`}
            />
            <nve-divider orientation="vertical" />
            <StatCard
                id="p95-cycle-time"
                label="P95 CYCLE TIME"
                tooltip={`95th-percentile cycle time over the last ${longLabel} — a stuck subset of nodes shows up here even when it's too small to move the average.`}
                primary={p95CycleTime}
                secondary={`last ${longLabel}`}
            />
            <nve-divider orientation="vertical" />
            <StatCard
                id="breakfix"
                label="SENT TO BREAKFIX"
                tooltip={`Nodes routed to breakfix in the last ${shortLabel}. These nodes can return to the pipeline after repair.`}
                primary={`${stats.breakfixCount} nodes`}
                secondary={`last ${shortLabel} · ${longLabel} avg ${stats.breakfixAvg.toFixed(1)} / ${rateUnit}`}
            />
            <nve-divider orientation="vertical" />
            <StatCard
                id="unhealthy"
                label="SENT TO UNHEALTHY"
                tooltip={`Nodes sent to unhealthy in the last ${shortLabel}. These are nodes that failed breakfix remediation.`}
                primary={`${stats.unhealthyCount} nodes`}
                secondary={`last ${shortLabel}`}
            />
            <nve-divider orientation="vertical" />
            <StatCard
                id="missing"
                label="MISSING"
                tooltip="Nodes that left their live slurm reservation without the pipeline observing the move (e.g. run manually, outside the pipeline). Excluded from ready/running/failed counts. Click to view them in the log."
                primary={`${stats.missingCount} nodes`}
                href={missingLogHref}
            />
        </section>
    )
}
