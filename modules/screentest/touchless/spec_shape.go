// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

package touchless

import (
	"encoding/json"
	"fmt"
	"maps"
	"slices"
	"time"

	"github.com/dsx-ai-factory/remediation-orchestrator/modules/screentest/pipeline"
)

// The parser's role classes, for readers comparing SpecShapeRole.Class
const (
	RoleClassTesting          = string(roleClassTesting)
	RoleClassGraduationTarget = string(roleClassGraduationTarget)
	RoleClassAwaitedFailure   = string(roleClassAwaitedFailure)
	RoleClassUnhealthyFailure = string(roleClassUnhealthyFailure)
)

// SpecShape is a registered spec's phases and roles as the parser resolved
// them, for readers that draw the pipeline rather than run it
type SpecShape struct {
	Name string
	// Phases are in walk order, whatever order the spec declares them in:
	// Phases[0] is the entry phase a tick starts every node's walk from, and
	// each phase's on_pass leads to the next
	Phases []SpecShapePhase
	// Roles are sorted by name
	Roles []SpecShapeRole
}

// SpecShapePhase is one phase's role and edges
type SpecShapePhase struct {
	Name pipeline.PhaseType
	Role string
	// OnPassTo is the next phase, and OnPassVia its declared mechanism
	// ("history" or "move"); empty on the terminal phase
	OnPassTo  pipeline.PhaseType
	OnPassVia string
	// OnPassToRole is the terminal phase's to_role; it names the phase's own
	// role when the phase finishes in place
	OnPassToRole string
	// OnFail maps each failure level to its destination role
	OnFail map[string]string
}

// SpecShapeRole is one role's class (the parser's own vocabulary: testing,
// graduation_target, awaited_failure, unhealthy_failure), its wait when
// awaited, and its binding
type SpecShapeRole struct {
	Name    string
	Class   string
	Wait    time.Duration
	Binding string
	// Release roles bind no placement; delivery clears the node's placements
	Release bool
}

// ResolveRegisteredSpec parses a spec as pipeline.EncodeSpec recorded it,
// exactly as a tick on the wired platform loads it
//
//workflowcheck:ignore copies a map and ranges sorted role names; no order is observable in the result
func ResolveRegisteredSpec(encoded []byte, platform string) (SpecShape, error) {
	var raw map[string]any
	if err := json.Unmarshal(encoded, &raw); err != nil {
		return SpecShape{}, fmt.Errorf("decode registered spec: %w", err)
	}
	spec, err := parsePipelineSpec(raw, platform)
	if err != nil {
		return SpecShape{}, err
	}
	entry, err := spec.entryPhase()
	if err != nil {
		return SpecShape{}, err
	}
	shape := SpecShape{Name: spec.Name}
	// the parser refuses specs with several chains or a phase owed by two, so
	// the pass chain from the entry visits every phase once
	for phase := entry; ; {
		onFail := make(map[string]string, len(phase.OnFailEdges))
		for level, edge := range phase.OnFailEdges {
			onFail[level] = edge.ToRole
		}
		shape.Phases = append(shape.Phases, SpecShapePhase{
			Name: phase.Name, Role: phase.Role,
			OnPassTo: phase.OnPassTo, OnPassVia: string(phase.OnPassMechanism),
			OnPassToRole: phase.OnPassToGraduationRole, OnFail: onFail,
		})
		if phase.OnPassTo == "" {
			break
		}
		if phase, err = spec.phaseByName(phase.OnPassTo); err != nil {
			return SpecShape{}, err
		}
	}
	for _, name := range slices.Sorted(maps.Keys(spec.roles)) {
		record := spec.roles[name]
		shape.Roles = append(shape.Roles, SpecShapeRole{
			Name: name, Class: string(record.class), Wait: record.wait,
			Binding: spec.bindings.roleBindings[name], Release: spec.bindings.releaseRoles[name],
		})
	}
	return shape, nil
}
