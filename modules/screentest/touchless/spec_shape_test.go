// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

package touchless

import (
	"reflect"
	"testing"
	"time"

	"github.com/dsx-ai-factory/remediation-orchestrator/modules/screentest/pipeline"
)

// A registered spec round-trips through JSON (numbers come back as floats) and
// resolves on its wired platform, block included, to the parser's own classes
func TestResolveRegisteredSpec(t *testing.T) {
	t.Parallel()
	phase := func(name, role string, onPass map[string]any) map[string]any {
		return map[string]any{
			"name": name, "role": role, "on_pass": onPass, "suites": []any{name},
			"grouping": map[string]any{"unit": "node"}, "launch": map[string]any{"unit": "node"},
		}
	}
	snst := phase("snst", "screening", map[string]any{"to": "mrst", "via": "history"})
	snst["on_fail"] = map[string]any{"node": map[string]any{"to_role": "failed", "on_return": "credit"}}
	encoded, err := pipeline.EncodeSpec(map[string]any{
		"name": "e2e_touchless_pipeline",
		"suites": map[string]any{
			"snst": map[string]any{"script_name": "screen.star", "workflow_name": "snst"},
			"mrst": map[string]any{"script_name": "screen.star", "workflow_name": "mrst"},
		},
		"phases": []any{snst, phase("mrst", "screening", map[string]any{"to_role": "healthy"})},
		"hold_policy": map[string]any{
			"failed":  map[string]any{"wait_seconds": 10800},
			"holding": "never",
		},
		"bindings": map[string]any{
			"role_bindings":        map[string]any{"screening": "screentest", "failed": "screentest-failed", "holding": "screentest-holding"},
			"release_roles":        []any{"healthy"},
			"role_intake_policy":   map[string]any{"failed": "none", "holding": "none", "healthy": "none"},
			"notification_channel": "example-notifications",
			"slurm":                map[string]any{"transient_drain_reason_prefix": "[example]"},
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	got, err := ResolveRegisteredSpec(encoded, PlatformSlurm)
	if err != nil {
		t.Fatalf("ResolveRegisteredSpec: %v", err)
	}
	want := SpecShape{
		Name: "e2e_touchless_pipeline",
		Phases: []SpecShapePhase{
			{Name: "SNST", Role: "screening", OnPassTo: "MRST", OnPassVia: "history", OnFail: map[string]string{"node": "failed"}},
			{Name: "MRST", Role: "screening", OnPassToRole: "healthy", OnFail: map[string]string{}},
		},
		Roles: []SpecShapeRole{
			{Name: "failed", Class: RoleClassAwaitedFailure, Wait: 3 * time.Hour, Binding: "screentest-failed"},
			{Name: "healthy", Class: RoleClassGraduationTarget, Release: true},
			{Name: "holding", Class: RoleClassUnhealthyFailure, Binding: "screentest-holding"},
			{Name: "screening", Class: RoleClassTesting, Binding: "screentest"},
		},
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("shape =\n%+v\nwant\n%+v", got, want)
	}
}
