// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

package screentest

import (
	"context"
	"encoding/json"
	"fmt"
	"maps"
	"math"
	"net/http"
	"slices"
	"sort"
	"time"

	"github.com/dsx-ai-factory/remediation-orchestrator/modules/noderegistry"
	"github.com/dsx-ai-factory/remediation-orchestrator/modules/screentest/pipeline"
	"github.com/dsx-ai-factory/remediation-orchestrator/modules/screentest/touchless"
	"github.com/dsx-ai-factory/remediation-orchestrator/sdk/htmlutil"
)

// touchlessSpecShape resolves the spec the touchless scope ticks with, on the
// tenant's touchless platform, exactly as a tick loads it; registered is false
// while no tick has registered one, which is always so on a tenant with no
// touchless module, so that case reads nothing
func (m *Module) touchlessSpecShape(ctx context.Context) (touchless.SpecShape, bool, error) {
	if m.touchlessPlatform == "" {
		return touchless.SpecShape{}, false, nil
	}
	encoded, err := pipeline.ReadRegisteredSpec(ctx, m.pool, pipeline.TouchlessPipelineScope())
	if err != nil || encoded == nil {
		return touchless.SpecShape{}, false, err
	}
	shape, err := touchless.ResolveRegisteredSpec(encoded, m.touchlessPlatform)
	if err != nil {
		return touchless.SpecShape{}, false, fmt.Errorf("resolve touchless pipeline spec: %w", err)
	}
	return shape, true, nil
}

// setTouchlessPlatform records the platform the tenant's touchless module is
// configured for, once at tenant load, so the pipeline page parses the spec
// exactly as the tenant's ticks do
func (m *Module) setTouchlessPlatform(platform string) {
	m.touchlessPlatform = platform
}

// touchlessChecksSlurmPlacement says whether the reads verify slurm placement:
// only a pipeline running on slurm binds its roles to slurm reservations, and
// another platform's bindings are not reservation names, however many modules
// the deployment loads
func (m *Module) touchlessChecksSlurmPlacement() bool {
	return m.touchlessPlatform == touchless.PlatformSlurm
}

// touchlessVerifiedPhaseReservations is shape's phase reservations when the
// reads verify slurm placement, and nil otherwise -- shared so every read path
// verifies against one mapping
func (m *Module) touchlessVerifiedPhaseReservations(shape touchless.SpecShape) pipeline.PhaseReservations {
	if !m.touchlessChecksSlurmPlacement() {
		return nil
	}
	return touchlessPhaseReservations(shape)
}

// handleTouchlessPipelineOverview answers null while no spec is registered,
// like the state summary's unregistered answer: cycle time starts at the
// spec's first phase, and there is no spec to name it
func (m *Module) handleTouchlessPipelineOverview(w http.ResponseWriter, r *http.Request) {
	shape, registered, err := m.touchlessSpecShape(r.Context())
	if err != nil {
		m.logger.Error("read touchless pipeline spec", "err", err)
		http.Error(w, "failed to read pipeline spec", http.StatusInternalServerError)
		return
	}
	var stats *pipeline.PipelineOverviewStats
	if registered {
		stats, err = pipeline.GetPipelineOverviewStats(r.Context(), m.pool, pipeline.GetPipelineOverviewStatsArgs{
			Scope:        pipeline.TouchlessPipelineScope(),
			Now:          time.Now().UTC(),
			Reservations: m.touchlessVerifiedPhaseReservations(shape),
			// the resolved phases are in walk order, so the first is the entry
			EntryPhase: shape.Phases[0].Name,
		})
		if err != nil {
			m.logger.Error("get pipeline overview stats", "err", err)
			http.Error(w, "failed to fetch overview stats", http.StatusInternalServerError)
			return
		}
	}
	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(stats); err != nil {
		m.logger.Error("encode touchless pipeline overview response", "err", err)
	}
}

func (m *Module) handleTouchlessPipelineGraph(w http.ResponseWriter, r *http.Request) {
	htmlutil.RenderTemplate(r.Context(), templateFS, "templates/screen_test_touchless_pipeline.html", w, htmlutil.MapPage{
		"Title": "Touchless Pipeline",
	})
}

type touchlessPipelineStateSummaryResponse struct {
	// TouchlessConfigured is false on a tenant with no touchless module, where
	// no tick can ever register a spec
	TouchlessConfigured bool `json:"touchlessConfigured"`
	// SpecRegistered is false while no tick has registered the scope's spec;
	// the page then has no topology to draw and every other field is empty
	SpecRegistered bool   `json:"specRegistered"`
	Pipeline       string `json:"pipeline"`
	// touchlessTopology is embedded so its fields stay flat in the JSON
	touchlessTopology
	PhaseMetrics   []touchlessPhaseMetrics   `json:"phaseMetrics"`
	HandoffMetrics []touchlessHandoffMetrics `json:"handoffMetrics"`
	UpdatedAt      string                    `json:"updatedAt"`
}

type touchlessPhaseNode struct {
	ID    string `json:"id"`
	Label string `json:"label"`
	Role  string `json:"role"`
	// Binding is the role's role_bindings value: a reservation on slurm, a
	// node label value on kubernetes, a data hall on nico
	Binding string `json:"binding,omitempty"`
	Order   int    `json:"order"`
}

// touchlessTopology is the spec-derived half of the state summary: what the
// page draws, before any counts are attached
type touchlessTopology struct {
	Phases   []touchlessPhaseNode   `json:"phases"`
	Edges    []touchlessPhaseEdge   `json:"edges"`
	Handoffs []touchlessHandoffNode `json:"handoffs"`
}

// emptyTouchlessTopology has empty lists, not nil ones: the page ranges every list
func emptyTouchlessTopology() touchlessTopology {
	return touchlessTopology{Phases: []touchlessPhaseNode{}, Edges: []touchlessPhaseEdge{}, Handoffs: []touchlessHandoffNode{}}
}

// touchlessPhaseEdge is a phase's on_pass edge; Relationship is its via, upper-cased
type touchlessPhaseEdge struct {
	ID           string `json:"id"`
	FromPhaseID  string `json:"fromPhaseId"`
	ToPhaseID    string `json:"toPhaseId"`
	Relationship string `json:"relationship"`
}

// touchlessHandoffNode is one spec role. SourcePhaseIDs are the phases that
// route nodes there: graduating phases for a graduation target, on_fail
// phases for a failure role
type touchlessHandoffNode struct {
	ID    string `json:"id"`
	Label string `json:"label"`
	// Class is the touchless parser's role class
	Class string `json:"class"`
	// Binding is the role's role_bindings value, empty on a release role
	Binding string `json:"binding,omitempty"`
	// Release roles bind no placement; delivery clears the node's placements
	Release        bool     `json:"release,omitempty"`
	WaitSeconds    int64    `json:"waitSeconds,omitempty"`
	SourcePhaseIDs []string `json:"sourcePhaseIds"`
}

type touchlessPhaseMetrics struct {
	PhaseID           string   `json:"phaseId"`
	AvgRunningSeconds float64  `json:"avgRunningSeconds"`
	ReadyNodeIds      []string `json:"readyNodeIds"`
	RunningNodeIds    []string `json:"runningNodeIds"`
	FailedNodeIds     []string `json:"failedNodeIds"`
	ErroredNodeIds    []string `json:"erroredNodeIds"`
	SkippedNodeIds    []string `json:"skippedNodeIds"`
}

type touchlessHandoffMetrics struct {
	HandoffID string   `json:"handoffId"`
	Count     int64    `json:"count"`
	NodeIds   []string `json:"nodeIds"`
}

type touchlessPipelineNodeRef struct {
	hostname         string
	datacenterNodeID string
}

func (m *Module) handleTouchlessPipelineStateSummary(w http.ResponseWriter, r *http.Request) {
	scope := pipeline.TouchlessPipelineScope()
	shape, registered, err := m.touchlessSpecShape(r.Context())
	if err != nil {
		m.logger.Error("read touchless pipeline spec", "err", err)
		http.Error(w, "failed to read pipeline spec", http.StatusInternalServerError)
		return
	}
	if !registered {
		writeTouchlessPipelineStateSummary(w, m, touchlessPipelineStateSummaryResponse{
			TouchlessConfigured: m.touchlessPlatform != "",
			touchlessTopology:   emptyTouchlessTopology(),
			PhaseMetrics:        []touchlessPhaseMetrics{},
			HandoffMetrics:      []touchlessHandoffMetrics{},
			UpdatedAt:           time.Now().UTC().Format(time.RFC3339),
		})
		return
	}

	phaseInfo, err := pipeline.GetPhaseActivityInfo(r.Context(), m.pool, scope, m.touchlessVerifiedPhaseReservations(shape))
	if err != nil {
		m.logger.Error("get phase activity info", "err", err)
		http.Error(w, "failed to fetch phase metrics", http.StatusInternalServerError)
		return
	}

	topology := touchlessTopologyOf(shape)
	handoffArgs, rolesByDelivery := touchlessHandoffReads(scope, shape)
	handoffArgs.VerifyPlacement = m.touchlessChecksSlurmPlacement()
	handoffInfo, err := pipeline.GetHandoffStateInfo(r.Context(), m.pool, handoffArgs)
	if err != nil {
		m.logger.Error("get handoff state info", "err", err)
		http.Error(w, "failed to fetch handoff metrics", http.StatusInternalServerError)
		return
	}

	nodeRefs, err := collectTouchlessPipelineNodeRefs(phaseInfo, handoffInfo)
	if err != nil {
		m.logger.Error("collect touchless pipeline node refs", "err", err)
		http.Error(w, "failed to fetch pipeline metrics", http.StatusInternalServerError)
		return
	}
	liveNodeRefs, err := m.liveTouchlessPipelineNodeRefs(r.Context(), nodeRefs)
	if err != nil {
		m.logger.Error("filter touchless pipeline live inventory", "err", err)
		http.Error(w, "failed to fetch live inventory", http.StatusInternalServerError)
		return
	}

	phaseMetrics := make([]touchlessPhaseMetrics, 0, len(phaseInfo))
	for _, c := range phaseInfo {
		readyNodeIDs, err := filterTouchlessHostnamesByLiveInventory(c.ReadyHostnames, c.ReadyDatacenterNodeIDs, liveNodeRefs)
		if err != nil {
			m.logger.Error("filter touchless ready node IDs", "phase", c.Phase, "err", err)
			http.Error(w, "failed to filter phase metrics", http.StatusInternalServerError)
			return
		}
		runningNodeIDs, err := filterTouchlessHostnamesByLiveInventory(c.RunningHostnames, c.RunningDatacenterNodeIDs, liveNodeRefs)
		if err != nil {
			m.logger.Error("filter touchless running node IDs", "phase", c.Phase, "err", err)
			http.Error(w, "failed to filter phase metrics", http.StatusInternalServerError)
			return
		}
		failedNodeIDs, err := filterTouchlessHostnamesByLiveInventory(c.FailedHostnames, c.FailedDatacenterNodeIDs, liveNodeRefs)
		if err != nil {
			m.logger.Error("filter touchless failed node IDs", "phase", c.Phase, "err", err)
			http.Error(w, "failed to filter phase metrics", http.StatusInternalServerError)
			return
		}
		erroredNodeIDs, err := filterTouchlessHostnamesByLiveInventory(c.ErroredHostnames, c.ErroredDatacenterNodeIDs, liveNodeRefs)
		if err != nil {
			m.logger.Error("filter touchless errored node IDs", "phase", c.Phase, "err", err)
			http.Error(w, "failed to filter phase metrics", http.StatusInternalServerError)
			return
		}
		skippedNodeIDs, err := filterTouchlessHostnamesByLiveInventory(c.SkippedHostnames, c.SkippedDatacenterNodeIDs, liveNodeRefs)
		if err != nil {
			m.logger.Error("filter touchless skipped node IDs", "phase", c.Phase, "err", err)
			http.Error(w, "failed to filter phase metrics", http.StatusInternalServerError)
			return
		}
		avgRunningSeconds := c.AvgRunningSeconds
		if len(runningNodeIDs) == 0 {
			avgRunningSeconds = 0
		}
		phaseMetrics = append(phaseMetrics, touchlessPhaseMetrics{
			PhaseID:           string(c.Phase),
			AvgRunningSeconds: avgRunningSeconds,
			ReadyNodeIds:      readyNodeIDs,
			RunningNodeIds:    runningNodeIDs,
			FailedNodeIds:     failedNodeIDs,
			ErroredNodeIds:    erroredNodeIDs,
			SkippedNodeIds:    skippedNodeIDs,
		})
	}

	hostnamesByHandoff := map[string][]string{}
	for _, info := range handoffInfo {
		hostnames, err := filterTouchlessHostnamesByLiveInventory(info.Hostnames, info.DatacenterNodeIDs, liveNodeRefs)
		if err != nil {
			m.logger.Error("filter touchless handoff node IDs", "binding", info.ToReservation, "release_transition", info.ReleaseTransition, "err", err)
			http.Error(w, "failed to filter handoff metrics", http.StatusInternalServerError)
			return
		}
		for _, handoffID := range rolesByDelivery[touchlessHandoffKey(info.ToReservation, info.ReleaseTransition)] {
			hostnamesByHandoff[handoffID] = append(hostnamesByHandoff[handoffID], hostnames...)
		}
	}
	handoffMetrics := make([]touchlessHandoffMetrics, 0, len(hostnamesByHandoff))
	for _, handoffID := range slices.Sorted(maps.Keys(hostnamesByHandoff)) {
		hostnames := hostnamesByHandoff[handoffID]
		handoffMetrics = append(handoffMetrics, touchlessHandoffMetrics{
			HandoffID: handoffID,
			Count:     int64(len(hostnames)),
			NodeIds:   hostnames,
		})
	}

	writeTouchlessPipelineStateSummary(w, m, touchlessPipelineStateSummaryResponse{
		TouchlessConfigured: true,
		SpecRegistered:      true,
		Pipeline:            shape.Name,
		touchlessTopology:   topology,
		PhaseMetrics:        phaseMetrics,
		HandoffMetrics:      handoffMetrics,
		UpdatedAt:           time.Now().UTC().Format(time.RFC3339),
	})
}

func writeTouchlessPipelineStateSummary(w http.ResponseWriter, m *Module, resp touchlessPipelineStateSummaryResponse) {
	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(resp); err != nil {
		m.logger.Error("encode touchless pipeline response", "err", err)
	}
}

// touchlessHandoffKey names what a handoff's nodes were last delivered to: the
// role's binding as the transition recorded it, or for a release role, which
// binds nothing, the transition type of the delivery
func touchlessHandoffKey(binding string, releaseTransition pipeline.NodeTransitionType) string {
	if binding != "" {
		return "binding:" + binding
	}
	return "release:" + string(releaseTransition)
}

// touchlessRolesByDelivery maps what a store row says a node was last delivered
// to (touchlessHandoffKey: a binding, or a release role's transition) to the
// drawn roles that delivery counts toward; a list, since release roles sharing
// one transition type can't be told apart by the row
type touchlessRolesByDelivery map[string][]string

// touchlessHandoffReads is the read that counts the drawn handoff roles, and
// which roles each of its rows belongs to. Testing roles are no handoff: their
// nodes are counted by phase
func touchlessHandoffReads(scope pipeline.PipelineScope, shape touchless.SpecShape) (pipeline.GetHandoffStateInfoArgs, touchlessRolesByDelivery) {
	args := pipeline.GetHandoffStateInfoArgs{Scope: scope}
	rolesByDelivery := touchlessRolesByDelivery{}
	for _, role := range touchlessDrawnRoles(shape) {
		// a testing role takes no delivery: its nodes are counted by phase
		transition, delivers := touchless.DeliveryTransition(role.Class)
		if !delivers {
			continue
		}
		var key string
		if role.Release {
			args.ReleaseTransitions = append(args.ReleaseTransitions, transition)
			key = touchlessHandoffKey("", transition)
		} else {
			args.Bindings = append(args.Bindings, role.Binding)
			key = touchlessHandoffKey(role.Binding, "")
		}
		rolesByDelivery[key] = append(rolesByDelivery[key], role.Name)
	}
	return args, rolesByDelivery
}

func collectTouchlessPipelineNodeRefs(phaseInfo []pipeline.PhaseActivityInfo, handoffInfo []pipeline.HandoffStateInfo) ([]touchlessPipelineNodeRef, error) {
	refs := make([]touchlessPipelineNodeRef, 0)
	var err error
	for _, info := range phaseInfo {
		refs, err = appendTouchlessNodeRefs(refs, info.ReadyHostnames, info.ReadyDatacenterNodeIDs)
		if err != nil {
			return nil, fmt.Errorf("phase %s ready nodes: %w", info.Phase, err)
		}
		refs, err = appendTouchlessNodeRefs(refs, info.RunningHostnames, info.RunningDatacenterNodeIDs)
		if err != nil {
			return nil, fmt.Errorf("phase %s running nodes: %w", info.Phase, err)
		}
		refs, err = appendTouchlessNodeRefs(refs, info.FailedHostnames, info.FailedDatacenterNodeIDs)
		if err != nil {
			return nil, fmt.Errorf("phase %s failed nodes: %w", info.Phase, err)
		}
		refs, err = appendTouchlessNodeRefs(refs, info.ErroredHostnames, info.ErroredDatacenterNodeIDs)
		if err != nil {
			return nil, fmt.Errorf("phase %s errored nodes: %w", info.Phase, err)
		}
		refs, err = appendTouchlessNodeRefs(refs, info.SkippedHostnames, info.SkippedDatacenterNodeIDs)
		if err != nil {
			return nil, fmt.Errorf("phase %s skipped nodes: %w", info.Phase, err)
		}
	}
	for _, info := range handoffInfo {
		refs, err = appendTouchlessNodeRefs(refs, info.Hostnames, info.DatacenterNodeIDs)
		if err != nil {
			return nil, fmt.Errorf("handoff %s nodes: %w", touchlessHandoffKey(info.ToReservation, info.ReleaseTransition), err)
		}
	}
	return refs, nil
}

func appendTouchlessNodeRefs(refs []touchlessPipelineNodeRef, hostnames, datacenterNodeIDs []string) ([]touchlessPipelineNodeRef, error) {
	if len(hostnames) != len(datacenterNodeIDs) {
		return nil, fmt.Errorf("hostname count %d does not match datacenter node ID count %d", len(hostnames), len(datacenterNodeIDs))
	}
	for i, hostname := range hostnames {
		if hostname == "" || datacenterNodeIDs[i] == "" {
			continue
		}
		refs = append(refs, touchlessPipelineNodeRef{hostname: hostname, datacenterNodeID: datacenterNodeIDs[i]})
	}
	return refs, nil
}

func (m *Module) liveTouchlessPipelineNodeRefs(ctx context.Context, refs []touchlessPipelineNodeRef) (map[touchlessPipelineNodeRef]struct{}, error) {
	liveRefs := make(map[touchlessPipelineNodeRef]struct{})
	if len(refs) == 0 {
		return liveRefs, nil
	}
	if m.nodeRegistryProvider == nil {
		return nil, fmt.Errorf("node registry provider is not configured")
	}

	hostnames := uniqueTouchlessHostnames(refs)
	registryRefs, err := m.touchlessNodeRegistryRefs(ctx, hostnames)
	if err != nil {
		return nil, err
	}

	for _, ref := range refs {
		if _, ok := registryRefs[ref]; !ok {
			continue
		}
		liveRefs[ref] = struct{}{}
	}
	return liveRefs, nil
}

func (m *Module) touchlessNodeRegistryRefs(ctx context.Context, hostnames []string) (map[touchlessPipelineNodeRef]struct{}, error) {
	// Node Registry sync can briefly mark known nodes stale before the new current
	// rows land, so this intentionally does not filter by sync status. Hostname reuse
	// is still guarded by the datacenter_node_id match below. The page size is
	// unbounded for the same reason as in resolveDatacenterNodeIDsForHistory: this
	// query's cost is per call, not per row returned.
	result, err := m.nodeRegistryProvider.ListNodesWithFiltersCtx(ctx, noderegistry.ListNodesWithFiltersArgs{
		ExactHostnamesFilter: hostnames,
		Page:                 1,
		PageSize:             math.MaxInt32,
	})
	if err != nil {
		return nil, fmt.Errorf("list node registry nodes for touchless pipeline: %w", err)
	}
	if result == nil {
		return nil, fmt.Errorf("list node registry nodes for touchless pipeline returned nil result")
	}

	selected := make(map[string]*noderegistry.DatacenterNode, len(hostnames))
	for _, node := range result.Nodes {
		if node == nil || node.Hostname == "" || node.DatacenterNodeID == "" {
			continue
		}
		if existing := selected[node.Hostname]; existing != nil && !preferNodeForHistory(node, existing) {
			continue
		}
		selected[node.Hostname] = node
	}

	refs := make(map[touchlessPipelineNodeRef]struct{}, len(selected))
	for _, node := range selected {
		refs[touchlessPipelineNodeRef{hostname: node.Hostname, datacenterNodeID: node.DatacenterNodeID}] = struct{}{}
	}
	return refs, nil
}

func uniqueTouchlessHostnames(refs []touchlessPipelineNodeRef) []string {
	seen := make(map[string]struct{}, len(refs))
	hostnames := make([]string, 0, len(refs))
	for _, ref := range refs {
		if ref.hostname == "" {
			continue
		}
		if _, ok := seen[ref.hostname]; ok {
			continue
		}
		seen[ref.hostname] = struct{}{}
		hostnames = append(hostnames, ref.hostname)
	}
	sort.Strings(hostnames)
	return hostnames
}

func filterTouchlessHostnamesByLiveInventory(hostnames, datacenterNodeIDs []string, liveRefs map[touchlessPipelineNodeRef]struct{}) ([]string, error) {
	if len(hostnames) != len(datacenterNodeIDs) {
		return nil, fmt.Errorf("hostname count %d does not match datacenter node ID count %d", len(hostnames), len(datacenterNodeIDs))
	}

	filtered := make([]string, 0, len(hostnames))
	for i, hostname := range hostnames {
		ref := touchlessPipelineNodeRef{hostname: hostname, datacenterNodeID: datacenterNodeIDs[i]}
		if _, ok := liveRefs[ref]; !ok {
			continue
		}
		filtered = append(filtered, hostname)
	}
	return filtered, nil
}
