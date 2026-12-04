// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { PipelineCanvas } from './PipelineCanvas'
import { OverviewBar } from './OverviewBar'
import type { PipelineGraphView, PipelineOverviewStats } from './types'

type PageProps = {
    graph: PipelineGraphView
    overviewStats: PipelineOverviewStats | null
}

function touchlessLogParams(): URLSearchParams {
    const params = new URLSearchParams()
    const tenant = new URLSearchParams(window.location.search).get('tenant')
    if (tenant) {
        params.set('tenant', tenant)
    }
    return params
}

function touchlessLogHrefForHostname(hostname: string): string {
    const params = touchlessLogParams()
    params.set('filter_hostname', hostname)
    params.set('group_by', 'domain_name')
    return `/screen-test/pipeline/touchless/log?${params.toString()}`
}

// touchlessLogHrefForMissing links to the log's is_missing filter, which is computed live off
// the same reconciliation the pipeline page reads -- the log page owns the concept, so this
// only has to point at the filter, not enumerate a hostname list itself. domain_status=active
// is explicit (not left as the default) because the tile's count is itself already restricted
// to active-domain nodes -- stating it here documents that invariant instead of relying on it.
function touchlessLogHrefForMissing(): string {
    const params = touchlessLogParams()
    params.set('filter_is_missing', 'true')
    params.set('filter_domain_status', 'active')
    params.set('latest_only', 'true')
    return `/screen-test/pipeline/touchless/log?${params.toString()}`
}

export function Page({ graph, overviewStats }: PageProps) {
    // the page draws only what the registered spec declares, so with none
    // there is nothing truthful to draw
    if (!graph.touchlessConfigured) {
        return (
            <nve-alert status="accent" data-testid="touchless-not-configured">
                Touchless is not configured on this tenant.
            </nve-alert>
        )
    }
    if (!graph.specRegistered) {
        return (
            <nve-alert status="accent" data-testid="no-registered-spec">
                No registered spec for this pipeline yet. The page renders once
                a pipeline tick registers its spec.
            </nve-alert>
        )
    }

    // Missing is a pipeline-wide reconciliation concern, not a per-phase status like
    // ready/running/failed -- one combined link off the overview tile, not one per tank.
    const missingLogHref =
        (overviewStats?.missingCount ?? 0) > 0
            ? touchlessLogHrefForMissing()
            : undefined

    return (
        <>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <span nve-text="body sm muted">
                    Last updated {new Date(graph.updatedAt).toLocaleString()}
                </span>
            </div>
            <OverviewBar
                stats={overviewStats}
                missingLogHref={missingLogHref}
            />
            <PipelineCanvas
                graph={graph}
                nodeHrefFromHostname={touchlessLogHrefForHostname}
            />
        </>
    )
}
