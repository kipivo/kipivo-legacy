package runs

import (
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"testing"

	runner "kipivo.com/runner/runs"
)

func TestMissingHistory(t *testing.T) {
	t.Setenv("KIPIVO_HOME", "")
	userHome := t.TempDir()
	if runtime.GOOS == "windows" {
		t.Setenv("USERPROFILE", userHome)
	} else {
		t.Setenv("HOME", userHome)
	}
	service := Service{}
	list, err := service.ListRuns(t.Context())
	if err != nil || list == nil || len(list) != 0 {
		t.Fatalf("ListRuns = %+v, err = %v", list, err)
	}
	detail, err := service.GetRun(t.Context(), "missing")
	if err != nil || detail != nil {
		t.Fatalf("GetRun = %+v, err = %v", detail, err)
	}
	if _, err := os.Stat(filepath.Join(userHome, ".kipivo")); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("Desktop created runner state, stat err = %v", err)
	}
}

func TestListAndGetActiveAndCompletedRuns(t *testing.T) {
	if runtime.GOOS != "darwin" && runtime.GOOS != "linux" {
		t.Skip("this test seeds history through a macOS/Linux runner host")
	}
	ctx := t.Context()
	home := filepath.Join(t.TempDir(), "runner-state")
	t.Setenv("KIPIVO_HOME", home)
	host, err := runner.OpenHost(ctx, home, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer host.Close()
	run, err := host.Submit(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if err := host.Start(ctx, run.ID); err != nil {
		t.Fatal(err)
	}
	if err := host.AppendLog(ctx, run.ID, "runner output"); err != nil {
		t.Fatal(err)
	}
	service := Service{}
	list, err := service.ListRuns(ctx)
	if err != nil || len(list) != 1 || list[0].ID != run.ID || list[0].Status != runner.Running {
		t.Fatalf("active runs = %+v, err = %v", list, err)
	}
	detail, err := service.GetRun(ctx, run.ID)
	if err != nil || detail == nil || detail.Status != runner.Running || detail.Logs != "runner output" {
		t.Fatalf("active run = %+v, err = %v", detail, err)
	}
	code := 0
	if err := host.Finish(ctx, run.ID, &code, nil); err != nil {
		t.Fatal(err)
	}
	detail, err = service.GetRun(ctx, run.ID)
	if err != nil || detail == nil || detail.Status != runner.Succeeded || detail.Logs != "runner output" {
		t.Fatalf("completed run = %+v, err = %v", detail, err)
	}
}
