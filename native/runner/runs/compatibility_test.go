package runs_test

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"runtime"
	"strings"
	"testing"
	"time"

	"kipivo.com/runner/runs"
)

func TestReadBunHistoryDuringUncommittedWrite(t *testing.T) {
	bun, err := exec.LookPath("bun")
	if err != nil {
		t.Skip("Bun is required to generate and hold the CLI fixture")
	}
	ctx, cancel := context.WithTimeout(t.Context(), 20*time.Second)
	defer cancel()
	home := t.TempDir()
	if err := os.Chmod(home, 0700); err != nil {
		t.Fatal(err)
	}
	fixture := filepath.Join("..", "..", "..", "apps", "cli", "tests", "fixtures", "runner-history.ts")
	cmd := exec.CommandContext(ctx, bun, fixture, home)
	input, err := cmd.StdinPipe()
	if err != nil {
		t.Fatal(err)
	}
	output, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	cmd.Stderr = os.Stderr
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() {
		input.Close()
		if err := cmd.Wait(); err != nil {
			t.Errorf("Bun fixture: %v", err)
		}
	}()
	var expected struct {
		List     json.RawMessage
		Finished json.RawMessage
		Running  json.RawMessage
	}
	if err := json.NewDecoder(output).Decode(&expected); err != nil {
		t.Fatal(err)
	}
	for _, suffix := range []string{"-wal", "-shm"} {
		if _, err := os.Stat(filepath.Join(home, "runs.sqlite"+suffix)); err != nil {
			t.Fatal(err)
		}
	}
	if runtime.GOOS == "darwin" || runtime.GOOS == "linux" {
		host, err := runs.OpenHost(ctx, home, nil)
		if err == nil {
			host.Close()
			t.Fatal("Go acquired the state directory while Bun held the host lock")
		}
		if !strings.Contains(err.Error(), "already using this state directory") {
			t.Fatal(err)
		}
	} else {
		if _, err := runs.OpenHost(ctx, home, nil); !errors.Is(err, runs.ErrHostUnsupported) {
			t.Fatalf("OpenHost error = %v", err)
		}
	}
	history, err := runs.OpenReadOnly(ctx, home)
	if err != nil {
		t.Fatal(err)
	}
	defer history.Close()
	summaries, err := history.ListRuns(ctx)
	if err != nil || len(summaries) != 20 {
		t.Fatalf("ListRuns returned %d runs, err = %v", len(summaries), err)
	}
	matchJSON(t, expected.List, summaries)
	for _, encoded := range []json.RawMessage{expected.Finished, expected.Running} {
		var item struct{ ID string }
		if err := json.Unmarshal(encoded, &item); err != nil {
			t.Fatal(err)
		}
		detail, err := history.GetRun(ctx, item.ID)
		if err != nil {
			t.Fatal(err)
		}
		matchJSON(t, encoded, detail)
	}
	if _, err := history.Submit(ctx); !errors.Is(err, runs.ErrReadOnly) {
		t.Fatalf("Submit error = %v", err)
	}
}

func matchJSON(t *testing.T, expected []byte, value any) {
	t.Helper()
	encoded, err := json.Marshal(value)
	if err != nil {
		t.Fatal(err)
	}
	var want, got any
	if err := json.Unmarshal(expected, &want); err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(encoded, &got); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(want, got) {
		t.Errorf("Go and Bun JSON differ (lengths: %d and %d bytes)", len(encoded), len(expected))
	}
}
