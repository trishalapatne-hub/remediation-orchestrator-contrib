// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

// a phase's on_pass via: history keeps the node in its role, move relocates it
// to the next phase's role
export type EdgeRelationship = 'HISTORY' | 'MOVE'

// a spec role's class, as the touchless spec parser classes it: phases run in a
// testing role, a graduation target receives nodes that pass the terminal phase,
// and a failure role either waits for its nodes back (awaited) or never does
// (unhealthy)
export type RoleClass =
    'testing' | 'graduation_target' | 'awaited_failure' | 'unhealthy_failure'

// a phase is a set of validation workflows that are run on a set of nodes
// e.g. SNST phase has 3 validation workflows: snst_test_1, snst_test_2, snst_test_3
export type PhaseNode = {
    id: string
    label: string
    role: string
    // the role's role_bindings value: a reservation on slurm, a node label
    // value on kubernetes, a data hall on nico
    binding?: string
    order: number
}

export type PhaseEdge = {
    id: string
    fromPhaseId: string
    toPhaseId: string
    relationship: EdgeRelationship
}

// one spec role; sourcePhaseIds are the phases that route nodes to it
export type HandoffNode = {
    id: string
    label: string
    class: RoleClass
    // the role's role_bindings value, absent on a release role
    binding?: string
    // a release role binds no placement: delivery clears the node's placements
    release?: boolean
    waitSeconds?: number
    sourcePhaseIds: string[]
}

export type PhaseMetrics = {
    phaseId: string
    avgRunningSeconds: number
    readyNodeIds: string[]
    runningNodeIds: string[]
    failedNodeIds: string[]
    erroredNodeIds: string[]
    skippedNodeIds: string[]
}

export type HandoffMetrics = {
    handoffId: string
    count: number
    nodeIds: string[]
}

export type PipelineOverviewStats = {
    shortWindowLabel: string
    longWindowLabel: string
    rateUnit: string
    inPipelineCount: number
    inPipelineRunning: number
    throughputCount: number
    throughputRate: number
    throughputAvg: number
    failureRate: number
    avgCycleSeconds: number
    p95CycleSeconds: number
    prevCycleSeconds: number
    breakfixCount: number
    breakfixAvg: number
    unhealthyCount: number
    missingCount: number
}

export type PipelineGraphView = {
    // false on a tenant with no touchless module, where no spec can register
    touchlessConfigured: boolean
    // false while no tick has registered the pipeline's spec; there is then no
    // topology to draw
    specRegistered: boolean
    pipeline: string // the registered spec's name
    phases: PhaseNode[]
    edges: PhaseEdge[]
    handoffs: HandoffNode[]
    phaseMetrics: PhaseMetrics[]
    handoffMetrics: HandoffMetrics[]
    updatedAt: string
}
