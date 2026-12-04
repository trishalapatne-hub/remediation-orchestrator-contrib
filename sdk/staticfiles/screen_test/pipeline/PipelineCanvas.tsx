// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { Bucket } from './Bucket'
import { HandoffDrain } from './HandoffDrain'
import {
    computeLayout,
    defaultLayoutConfig,
    type LayoutConfig,
    type RoutingArrowKind,
} from './layout'
import { PhaseTank } from './PhaseTank'
import { PipeBody, PipeLabel } from './PipeEdge'
import { RoutingArrow } from './RoutingArrow'
import { routingColor, routingStyle } from './style'
import type { PipelineGraphView } from './types'

type PipelineCanvasProps = {
    graph: PipelineGraphView
    config?: LayoutConfig
    nodeHrefFromHostname?: (hostname: string) => string
}

const ARROW_KINDS: RoutingArrowKind[] = ['awaited_failure', 'unhealthy_failure']

const MARKER = {
    viewBox: '0 0 10 10',
    refX: 8,
    refY: 5,
    path: 'M 0 0 L 10 5 L 0 10 z',
}

export function PipelineCanvas({
    graph,
    config = defaultLayoutConfig,
    nodeHrefFromHostname,
}: PipelineCanvasProps) {
    const layout = computeLayout(graph, config)

    const phaseById = new Map(
        graph.phases.map(function indexPhase(phase) {
            return [phase.id, phase]
        })
    )
    const handoffById = new Map(
        graph.handoffs.map(function indexHandoff(handoff) {
            return [handoff.id, handoff]
        })
    )
    const phaseMetricById = new Map(
        graph.phaseMetrics.map(function indexPhaseMetric(metric) {
            return [metric.phaseId, metric]
        })
    )
    const handoffMetricById = new Map(
        graph.handoffMetrics.map(function indexHandoffMetric(metric) {
            return [metric.handoffId, metric]
        })
    )

    return (
        <svg
            role="img"
            aria-label={`pipeline ${graph.pipeline}`}
            viewBox={`0 0 ${layout.canvasWidth} ${layout.canvasHeight}`}
            width="100%"
            preserveAspectRatio="xMidYMid meet"
            style={{ display: 'block', maxHeight: 'calc(100vh - 160px)' }}
        >
            <defs>
                {ARROW_KINDS.map(function renderMarker(kind) {
                    return (
                        <marker
                            key={kind}
                            id={`routing-arrow-${kind}`}
                            viewBox={MARKER.viewBox}
                            refX={MARKER.refX}
                            refY={MARKER.refY}
                            markerWidth={routingStyle.markerSize}
                            markerHeight={routingStyle.markerSize}
                            orient="auto-start-reverse"
                        >
                            <path d={MARKER.path} fill={routingColor[kind]} />
                        </marker>
                    )
                })}
            </defs>

            <g aria-label="buckets">
                {layout.buckets.map(function renderBucket(bucket) {
                    return (
                        <Bucket
                            key={`bucket-${bucket.roleId}`}
                            layout={bucket}
                        />
                    )
                })}
            </g>

            <g aria-label="pipes">
                {layout.edges.map(function renderPipe(edge) {
                    return <PipeBody key={edge.edgeId} layout={edge} />
                })}
            </g>

            <g aria-label="phases">
                {layout.phases.map(function renderPhase(phaseLayout) {
                    const phase = phaseById.get(phaseLayout.phaseId)
                    if (!phase) {
                        return null
                    }
                    return (
                        <PhaseTank
                            key={phase.id}
                            phase={phase}
                            metric={phaseMetricById.get(phase.id)}
                            layout={phaseLayout}
                            nodeHrefFromHostname={nodeHrefFromHostname}
                        />
                    )
                })}
            </g>

            <g aria-label="handoffs">
                {layout.handoffs.map(function renderHandoff(handoffLayout) {
                    const handoff = handoffById.get(handoffLayout.handoffId)
                    if (!handoff) {
                        return null
                    }
                    return (
                        <HandoffDrain
                            key={handoff.id}
                            handoff={handoff}
                            metric={handoffMetricById.get(handoff.id)}
                            layout={handoffLayout}
                            nodeHrefFromHostname={nodeHrefFromHostname}
                        />
                    )
                })}
            </g>

            <g aria-label="routing">
                {layout.routingArrows.map(function renderArrow(arrow) {
                    return <RoutingArrow key={arrow.id} layout={arrow} />
                })}
            </g>

            <g aria-label="pipe-labels">
                {layout.edges.map(function renderPipeLabel(edge) {
                    return <PipeLabel key={edge.edgeId} layout={edge} />
                })}
            </g>
        </svg>
    )
}
