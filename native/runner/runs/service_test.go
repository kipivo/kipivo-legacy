package runs

import (
	"errors"
	"fmt"
	"os"
	"runtime"
	"strings"
	"sync"
	"testing"
	"unicode/utf8"
)

func privateHome(t *testing.T) string {
	t.Helper()
	if runtime.GOOS != "darwin" && runtime.GOOS != "linux" {
		t.Skip("write hosts run on macOS and Linux")
	}
	home := t.TempDir()
	if err := os.Chmod(home, 0700); err != nil {
		t.Fatal(err)
	}
	return home
}

func TestHostLifecycleAndEvents(t *testing.T) {
	ctx := t.Context()
	home := privateHome(t)
	var svc *Service
	var events []StreamEvent
	svc, err := OpenHost(ctx, home, func(event StreamEvent) {
		events = append(events, event)
		if update, ok := event.(UpdatedEvent); ok {
			detail, err := svc.GetRun(ctx, update.Run.ID)
			if err != nil || detail == nil || detail.Status != update.Run.Status || detail.LogTruncated != update.Run.LogTruncated {
				t.Errorf("event before commit: %+v, detail = %+v, err = %v", update, detail, err)
			}
		}
	})
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	snapshot, err := svc.Snapshot(ctx)
	if err != nil || snapshot.Type != "snapshot" || snapshot.Runs == nil || len(snapshot.Runs) != 0 {
		t.Fatalf("snapshot = %+v, err = %v", snapshot, err)
	}
	run, err := svc.Submit(ctx)
	if err != nil || run.Status != Queued {
		t.Fatalf("submitted = %+v, err = %v", run, err)
	}
	if _, err := svc.Submit(ctx); !errors.Is(err, ErrActiveRun) {
		t.Fatalf("second Submit error = %v", err)
	}
	code := 0
	if err := svc.Finish(ctx, run.ID, &code, nil); !errors.Is(err, ErrInvalidTransition) {
		t.Fatalf("queued success error = %v", err)
	}
	if err := svc.Start(ctx, run.ID); err != nil {
		t.Fatal(err)
	}
	if err := svc.Start(ctx, run.ID); !errors.Is(err, ErrInvalidTransition) {
		t.Fatalf("second Start error = %v", err)
	}
	first := strings.Repeat("z", maxLogBytes-3) + "é"
	for _, text := range []string{first, "猫", "discarded"} {
		if err := svc.AppendLog(ctx, run.ID, text); err != nil {
			t.Fatal(err)
		}
	}
	if err := svc.Finish(ctx, run.ID, &code, nil); err != nil {
		t.Fatal(err)
	}
	if len(events) != 6 {
		t.Fatalf("event count = %d", len(events))
	}
	if log, ok := events[2].(LogEvent); !ok || log.Seq != 1 || log.Chunk != first || log.Truncated {
		t.Fatal("first log event differs from the committed chunk")
	}
	if log, ok := events[3].(LogEvent); !ok || log.Seq != 2 || log.Chunk != "" || !log.Truncated {
		t.Fatalf("truncation event = %+v", events[3])
	}
	detail, err := svc.GetRun(ctx, run.ID)
	if err != nil || detail == nil || detail.Status != Succeeded || detail.ExitCode == nil || *detail.ExitCode != 0 || !detail.LogTruncated || detail.Logs != first || !utf8.ValidString(detail.Logs) {
		t.Fatalf("finished run did not preserve valid truncated logs, err = %v", err)
	}
	pending, err := svc.Submit(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.Start(ctx, pending.ID); err != nil {
		t.Fatal(err)
	}
	if err := svc.Close(); err != nil {
		t.Fatal(err)
	}
	var recovered []StreamEvent
	next, err := OpenHost(ctx, home, func(event StreamEvent) { recovered = append(recovered, event) })
	if err != nil {
		t.Fatal(err)
	}
	defer next.Close()
	if err := next.RecoverInterrupted(ctx); err != nil {
		t.Fatal(err)
	}
	detail, err = next.GetRun(ctx, pending.ID)
	if err != nil || detail == nil || detail.Status != Failed || detail.Error == nil || *detail.Error != "interrupted" || detail.FinishedAt == nil || len(recovered) != 1 {
		t.Fatalf("recovered run = %+v, events = %d, err = %v", detail, len(recovered), err)
	}
}

func TestConcurrentReadWriteWAL(t *testing.T) {
	ctx := t.Context()
	home := privateHome(t)
	writer, err := OpenHost(ctx, home, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer writer.Close()
	reader, err := OpenReadOnly(ctx, home)
	if err != nil {
		t.Fatal(err)
	}
	defer reader.Close()
	run, err := writer.Submit(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if err := writer.Start(ctx, run.ID); err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	for range 4 {
		wg.Go(func() {
			for range 50 {
				detail, err := reader.GetRun(ctx, run.ID)
				if err != nil || detail == nil || detail.Status != Running {
					t.Errorf("concurrent GetRun = %v, err = %v", detail, err)
					return
				}
				if _, err := reader.ListRuns(ctx); err != nil {
					t.Error(err)
					return
				}
			}
		})
	}
	wg.Go(func() {
		for index := range 50 {
			if err := writer.AppendLog(ctx, run.ID, fmt.Sprintf("%d\n", index)); err != nil {
				t.Error(err)
				return
			}
		}
	})
	wg.Wait()
	detail, err := reader.GetRun(ctx, run.ID)
	if err != nil || detail == nil || strings.Count(detail.Logs, "\n") != 50 {
		t.Fatalf("incomplete committed log, err = %v", err)
	}
}
