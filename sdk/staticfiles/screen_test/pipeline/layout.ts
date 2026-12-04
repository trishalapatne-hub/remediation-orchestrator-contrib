// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type {
    HandoffNode,
    PhaseEdge,
    PhaseNode,
    PipelineGraphView,
} from './types'

export type Point = {
    x: number
    y: number
}

export type PhaseLayout = {
    phaseId: string
    x: number
    y: number
    width: number
    height: number
    center: Point
    leftAnchor: Point
    rightAnchor: Point
    topAnchor: Point
    bottomAnchor: Point
}

export type HandoffLayout = {
    handoffId: string
    x: number
    y: number
    width: number
    height: number
    center: Point
    leftAnchor: Point
    rightAnchor: Point
    topAnchor: Point
}

export type EdgeLayout = {
    edgeId: string
    waypoints: Point[]
    fromPhaseId: string
    fromPhaseLabel: string
    relationship: PhaseEdge['relationship'] | 'GRADUATION'
    runningWeight: number
    runningCount: number
    labelAnchor: Point
}

// a testing role's box around the phases that run in it
export type BucketLayout = {
    roleId: string
    label: string
    x: number
    y: number
    width: number
    height: number
    leftAnchor: Point
    topAnchor: Point
}

// a failure route from a phase to a failure role, kind = the role's class
export type RoutingArrowKind = 'awaited_failure' | 'unhealthy_failure'

export type RoutingArrowLayout = {
    id: string
    waypoints: Point[]
    kind: RoutingArrowKind
    hasArrowhead: boolean
}

export type GraphLayout = {
    canvasWidth: number
    canvasHeight: number
    buckets: BucketLayout[]
    phases: PhaseLayout[]
    edges: EdgeLayout[]
    handoffs: HandoffLayout[]
    routingArrows: RoutingArrowLayout[]
}

// LayoutConfig holds the small set of dimensions a caller might want to tune.
// All other layout values are derived from these — bucket boxes from tank position,
// the routing corridor from the gap between tanks and handoffs, canvas size from
// content. The SVG itself scales to its container via viewBox + width=100%,
// so changing these affects internal proportions, not on-screen size
export type LayoutConfig = {
    tankWidth: number
    tankHeight: number
    // pipe length encodes latency: minTankGap when avgRunningSeconds=0,
    // maxTankGap when avgRunningSeconds >= latencyCap
    minTankGap: number
    maxTankGap: number
    latencyCap: number
    handoffWidth: number
    handoffHeight: number
    handoffGap: number
    sideMargin: number
    rowGap: number
    topMargin: number
    bucketPaddingX: number
    bucketLabelHeight: number
    bucketPaddingBottom: number
    // running count at which pipe thickness saturates to maxStroke. Above this,
    // the inline count keeps climbing but the pipe renders at full width
    runningCap: number
}

export const defaultLayoutConfig: LayoutConfig = {
    tankWidth: 160,
    tankHeight: 130,
    minTankGap: 80,
    maxTankGap: 280,
    latencyCap: 3600,
    handoffWidth: 220,
    handoffHeight: 80,
    handoffGap: 80,
    sideMargin: 80,
    rowGap: 160,
    topMargin: 80,
    bucketPaddingX: 24,
    bucketLabelHeight: 56,
    bucketPaddingBottom: 24,
    runningCap: 100,
}

type FailureRole = HandoffNode & { class: RoutingArrowKind }

function isFailureRole(handoff: HandoffNode): handoff is FailureRole {
    return (
        handoff.class === 'awaited_failure' ||
        handoff.class === 'unhealthy_failure'
    )
}

function isGraduationRole(handoff: HandoffNode): boolean {
    return handoff.class === 'graduation_target'
}

export function computeLayout(
    graph: PipelineGraphView,
    config: LayoutConfig = defaultLayoutConfig
): GraphLayout {
    const d = derive(graph, config)
    const orderedPhases = [...graph.phases].sort(
        function comparePhaseOrder(a, b) {
            return a.order - b.order
        }
    )

    const phases = layoutPhases(orderedPhases, d, config)
    const phaseLookup = new Map(
        phases.map(function indexPhase(p) {
            return [p.phaseId, p]
        })
    )
    const buckets = layoutBuckets(orderedPhases, phases, graph.handoffs, config)
    const failureRoles = graph.handoffs.filter(isFailureRole)
    const failureLayouts = layoutFailureRoles(failureRoles, d, config)
    const graduationLayouts = layoutGraduationRoles(
        graph.handoffs.filter(isGraduationRole),
        d,
        config
    )

    const phaseMetricByPhaseId = new Map(
        graph.phaseMetrics.map(function indexMetric(m) {
            return [m.phaseId, m]
        })
    )
    const phaseLabelById = new Map(
        graph.phases.map(function indexPhaseLabel(phase) {
            return [phase.id, phase.label]
        })
    )
    function pipe(
        edgeId: string,
        from: PhaseLayout,
        toAnchor: Point,
        relationship: EdgeLayout['relationship']
    ): EdgeLayout {
        const running =
            phaseMetricByPhaseId.get(from.phaseId)?.runningNodeIds.length ?? 0
        return {
            edgeId,
            waypoints: [from.rightAnchor, toAnchor],
            fromPhaseId: from.phaseId,
            fromPhaseLabel: phaseLabelById.get(from.phaseId) ?? from.phaseId,
            relationship,
            runningWeight: Math.min(running / config.runningCap, 1),
            runningCount: running,
            labelAnchor: {
                x: (from.rightAnchor.x + toAnchor.x) / 2,
                y: from.rightAnchor.y,
            },
        }
    }

    const edges: EdgeLayout[] = graph.edges.flatMap(
        function placeEdge(edge): EdgeLayout[] {
            const from = phaseLookup.get(edge.fromPhaseId)
            const to = phaseLookup.get(edge.toPhaseId)
            if (!from || !to) {
                return []
            }
            return [pipe(edge.id, from, to.leftAnchor, edge.relationship)]
        }
    )
    // a graduation target's pipe runs from each phase that graduates into it
    for (const target of graduationLayouts) {
        const node = graph.handoffs.find(function matchTarget(h) {
            return h.id === target.handoffId
        })
        for (const phaseId of node?.sourcePhaseIds ?? []) {
            const from = phaseLookup.get(phaseId)
            if (from) {
                edges.push(
                    pipe(
                        `${phaseId}-${target.handoffId}`,
                        from,
                        target.leftAnchor,
                        'GRADUATION'
                    )
                )
            }
        }
    }

    const routingArrows = layoutRoutingArrows(
        failureRoles,
        failureLayouts,
        phaseLookup,
        d
    )

    return {
        canvasWidth: d.canvasWidth,
        canvasHeight: d.canvasHeight,
        buckets,
        phases,
        edges,
        handoffs: [...failureLayouts, ...graduationLayouts],
        routingArrows,
    }
}

// derived values used by the layout functions. Keep this in one place so each
// callsite reads pre-computed corridor/canvas coords rather than recomputing
type derived = {
    canvasWidth: number
    canvasHeight: number
    phaseStartX: number
    handoffStartX: number
    tankY: number
    handoffY: number
    corridorY: number
    routeLaneStep: number
    // per-phase gap: key = phaseId of the source phase for each inter-phase edge
    gapByFromPhaseId: Map<string, number>
    graduationX: number
    graduationY: number
}

function phaseGap(avgRunningSeconds: number, c: LayoutConfig): number {
    const weight = Math.min(avgRunningSeconds / c.latencyCap, 1)
    return c.minTankGap + weight * (c.maxTankGap - c.minTankGap)
}

function derive(graph: PipelineGraphView, c: LayoutConfig): derived {
    const orderedPhases = [...graph.phases].sort(function compareOrder(a, b) {
        return a.order - b.order
    })
    const phaseCount = graph.phases.length
    const failureCount = graph.handoffs.filter(isFailureRole).length
    const graduationCount = graph.handoffs.filter(isGraduationRole).length

    const metricByPhaseId = new Map(
        graph.phaseMetrics.map(function indexMetric(m) {
            return [m.phaseId, m]
        })
    )

    // per inter-phase edge gap keyed by fromPhaseId
    const gapByFromPhaseId = new Map<string, number>()
    for (const edge of graph.edges) {
        const avg =
            metricByPhaseId.get(edge.fromPhaseId)?.avgRunningSeconds ?? 0
        gapByFromPhaseId.set(edge.fromPhaseId, phaseGap(avg, c))
    }

    // the gap before the graduation targets encodes the last phase's latency
    const lastPhase = orderedPhases[orderedPhases.length - 1]
    const lastAvg = lastPhase
        ? (metricByPhaseId.get(lastPhase.id)?.avgRunningSeconds ?? 0)
        : 0
    const graduationGap = phaseGap(lastAvg, c)

    let interPhaseGapSum = 0
    for (const gap of gapByFromPhaseId.values()) {
        interPhaseGapSum += gap
    }

    const phaseRowWidth =
        phaseCount * c.tankWidth +
        interPhaseGapSum +
        (graduationCount > 0 ? graduationGap + c.handoffWidth : 0)

    const handoffRowWidth =
        failureCount * c.handoffWidth +
        Math.max(0, failureCount - 1) * c.handoffGap

    const innerWidth = Math.max(phaseRowWidth, handoffRowWidth)
    const canvasWidth = innerWidth + c.sideMargin * 2
    const phaseStartX = (canvasWidth - phaseRowWidth) / 2

    const tankY = c.topMargin + c.bucketLabelHeight
    const handoffY = tankY + c.tankHeight + c.rowGap
    const corridorY = tankY + c.tankHeight + c.rowGap / 2
    // graduation targets stack in a column beside the last tank, the first
    // centered on the tank row so its pipe runs horizontally
    const graduationY = tankY + (c.tankHeight - c.handoffHeight) / 2
    const graduationBottom =
        graduationY +
        graduationCount * c.handoffHeight +
        Math.max(0, graduationCount - 1) * c.handoffGap
    // a column of graduation targets can run below the failure row, so the
    // canvas fits whichever reaches lower
    const rowBottom = Math.max(
        failureCount > 0 ? handoffY + c.handoffHeight : tankY + c.tankHeight,
        graduationBottom
    )
    const canvasHeight = rowBottom + c.bucketPaddingBottom

    const lastTankRightX =
        phaseStartX + phaseCount * c.tankWidth + interPhaseGapSum

    return {
        canvasWidth,
        canvasHeight,
        phaseStartX,
        handoffStartX: (canvasWidth - handoffRowWidth) / 2,
        tankY,
        handoffY,
        corridorY,
        routeLaneStep: Math.max(8, c.rowGap * 0.08),
        gapByFromPhaseId,
        graduationX: lastTankRightX + graduationGap,
        graduationY,
    }
}

function layoutPhases(
    orderedPhases: PhaseNode[],
    d: derived,
    c: LayoutConfig
): PhaseLayout[] {
    // Mutable cursor intentional: each phase is placed at the current x, then x
    // advances by tankWidth + the latency-encoded gap before the next phase
    //
    // reduce() would eliminate the let but requires an accumulator object and
    // O(n²) spread on every iteration — the local mutation is preferable here
    let x = d.phaseStartX
    return orderedPhases.map(function placePhase(phase) {
        const thisX = x
        const center: Point = {
            x: thisX + c.tankWidth / 2,
            y: d.tankY + c.tankHeight / 2,
        }
        const layout: PhaseLayout = {
            phaseId: phase.id,
            x: thisX,
            y: d.tankY,
            width: c.tankWidth,
            height: c.tankHeight,
            center,
            leftAnchor: { x: thisX, y: center.y },
            rightAnchor: { x: thisX + c.tankWidth, y: center.y },
            topAnchor: { x: center.x, y: d.tankY },
            bottomAnchor: { x: center.x, y: d.tankY + c.tankHeight },
        }
        const gap = d.gapByFromPhaseId.get(phase.id)
        if (gap !== undefined) {
            x += c.tankWidth + gap
        }
        return layout
    })
}

function handoffBox(
    handoffId: string,
    x: number,
    y: number,
    c: LayoutConfig
): HandoffLayout {
    const center: Point = {
        x: x + c.handoffWidth / 2,
        y: y + c.handoffHeight / 2,
    }
    return {
        handoffId,
        x,
        y,
        width: c.handoffWidth,
        height: c.handoffHeight,
        center,
        leftAnchor: { x, y: center.y },
        rightAnchor: { x: x + c.handoffWidth, y: center.y },
        topAnchor: { x: center.x, y },
    }
}

// failure roles share the bottom row, in the order the spec names them
function layoutFailureRoles(
    failureRoles: FailureRole[],
    d: derived,
    c: LayoutConfig
): HandoffLayout[] {
    return failureRoles.map(function placeFailureRole(handoff, index) {
        return handoffBox(
            handoff.id,
            d.handoffStartX + index * (c.handoffWidth + c.handoffGap),
            d.handoffY,
            c
        )
    })
}

function layoutGraduationRoles(
    graduationRoles: HandoffNode[],
    d: derived,
    c: LayoutConfig
): HandoffLayout[] {
    return graduationRoles.map(function placeGraduationRole(handoff, index) {
        return handoffBox(
            handoff.id,
            d.graduationX,
            d.graduationY + index * (c.handoffHeight + c.handoffGap),
            c
        )
    })
}

// a bucket boxes the phases of one testing role, labeled by the role and the
// placement it binds
function layoutBuckets(
    orderedPhases: PhaseNode[],
    phaseLayouts: PhaseLayout[],
    handoffs: HandoffNode[],
    c: LayoutConfig
): BucketLayout[] {
    const groups = new Map<string, PhaseLayout[]>()
    orderedPhases.forEach(function groupByRole(phase, index) {
        const list = groups.get(phase.role) ?? []
        list.push(phaseLayouts[index])
        groups.set(phase.role, list)
    })

    const buckets: BucketLayout[] = []
    for (const [roleId, members] of groups.entries()) {
        const minX = Math.min(
            ...members.map(function leftEdge(m) {
                return m.x
            })
        )
        const maxX = Math.max(
            ...members.map(function rightEdge(m) {
                return m.x + m.width
            })
        )
        const minY = Math.min(
            ...members.map(function topEdge(m) {
                return m.y
            })
        )
        const maxY = Math.max(
            ...members.map(function bottomEdge(m) {
                return m.y + m.height
            })
        )
        const x = minX - c.bucketPaddingX
        const y = minY - c.bucketLabelHeight
        const width = maxX - minX + c.bucketPaddingX * 2
        const height = maxY - minY + c.bucketLabelHeight + c.bucketPaddingBottom
        const binding = handoffs.find(function matchRole(h) {
            return h.id === roleId
        })?.binding
        buckets.push({
            roleId,
            label: binding ? `${roleId} · ${binding}` : roleId,
            x,
            y,
            width,
            height,
            leftAnchor: { x, y: y + height / 2 },
            topAnchor: { x: x + width / 2, y },
        })
    }
    buckets.sort(function byX(a, b) {
        return a.x - b.x
    })
    return buckets
}

// one arrow per declared failure route, from the routing phase down to its
// failure role. Each role gets its own corridor lane so routes to different
// roles never share a horizontal run
function layoutRoutingArrows(
    failureRoles: FailureRole[],
    failureLayouts: HandoffLayout[],
    phaseLookup: Map<string, PhaseLayout>,
    d: derived
): RoutingArrowLayout[] {
    const arrows: RoutingArrowLayout[] = []
    failureRoles.forEach(function routeFailureRole(role, index) {
        const target = failureLayouts[index]
        const laneY =
            d.corridorY +
            (index - (failureRoles.length - 1) / 2) * d.routeLaneStep
        for (const phaseId of role.sourcePhaseIds) {
            const src = phaseLookup.get(phaseId)?.bottomAnchor
            if (!src) {
                continue
            }
            arrows.push({
                id: `route-${phaseId}-${role.id}`,
                waypoints: [
                    src,
                    { x: src.x, y: laneY },
                    { x: target.topAnchor.x, y: laneY },
                    target.topAnchor,
                ],
                kind: role.class,
                hasArrowhead: true,
            })
        }
    })
    return arrows
}
