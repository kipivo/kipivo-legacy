package runs

import (
	"context"
	"crypto/rand"
	"database/sql"
	"errors"
	"fmt"
	"runtime"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"kipivo.com/runner/internal/sqlite"
)

const maxLogBytes = 256 * 1024

var (
	ErrReadOnly          = errors.New("runner history is read-only")
	ErrHostUnsupported   = errors.New("the local runner host supports macOS and Linux")
	ErrActiveRun         = errors.New("a check is already queued or running")
	ErrInvalidTransition = errors.New("invalid runner state transition")
)

// Service exposes history in both modes and permits mutations only on the lock owner.
type Service struct {
	store   *sqlite.Store
	host    *sqlite.HostLock
	publish func(StreamEvent)

	mu       sync.Mutex
	active   *activeLog
	closed   bool
	closeErr error
}

type activeLog struct {
	id         string
	bytes, seq int
	truncated  bool
}

func OpenReadOnly(ctx context.Context, home string) (*Service, error) {
	store, err := sqlite.OpenReadOnly(ctx, home)
	if err != nil {
		return nil, err
	}
	return &Service{store: store}, nil
}

// OpenHost acquires the shared state lock. Call RecoverInterrupted before accepting work.
// The callback runs synchronously after writes commit, in write order. It may read
// history but must not initiate writes or close the service.
func OpenHost(ctx context.Context, home string, publish func(StreamEvent)) (*Service, error) {
	if runtime.GOOS != "darwin" && runtime.GOOS != "linux" {
		return nil, ErrHostUnsupported
	}
	lock, err := sqlite.LockHost(ctx, home)
	if err != nil {
		return nil, err
	}
	store, err := sqlite.OpenWritable(ctx, home)
	if err != nil {
		return nil, errors.Join(err, lock.Close())
	}
	return &Service{store: store, host: lock, publish: publish}, nil
}

func (s *Service) Close() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.closed {
		s.closed = true
		s.closeErr = s.store.Close()
		if s.host != nil {
			s.closeErr = errors.Join(s.closeErr, s.host.Close())
		}
	}
	return s.closeErr
}

func (s *Service) ListRuns(ctx context.Context) ([]RunSummary, error) {
	rows, err := s.store.List(ctx)
	if err != nil {
		return nil, err
	}
	summaries := make([]RunSummary, len(rows))
	for i, row := range rows {
		summaries[i] = summary(row)
	}
	return summaries, nil
}

func (s *Service) GetRun(ctx context.Context, id string) (*RunDetail, error) {
	row, logs, err := s.store.Get(ctx, id)
	if err != nil || row == nil {
		return nil, err
	}
	return &RunDetail{RunSummary: summary(*row), Logs: logs}, nil
}

func (s *Service) Snapshot(ctx context.Context) (SnapshotEvent, error) {
	runs, err := s.ListRuns(ctx)
	return SnapshotEvent{Type: "snapshot", Runs: runs}, err
}

func (s *Service) Submit(ctx context.Context) (RunSummary, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.host == nil {
		return RunSummary{}, ErrReadOnly
	}
	var uuid [16]byte
	rand.Read(uuid[:])
	uuid[6] = uuid[6]&0x0f | 0x40
	uuid[8] = uuid[8]&0x3f | 0x80
	id := fmt.Sprintf("%x-%x-%x-%x-%x", uuid[:4], uuid[4:6], uuid[6:8], uuid[8:10], uuid[10:])
	row, err := s.store.Submit(ctx, id, timestamp())
	if errors.Is(err, sql.ErrNoRows) {
		return RunSummary{}, ErrActiveRun
	}
	if err != nil {
		return RunSummary{}, err
	}
	s.active = &activeLog{id: id}
	s.updated(row)
	return summary(row), nil
}

func (s *Service) Start(ctx context.Context, id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.host == nil {
		return ErrReadOnly
	}
	if s.active == nil || s.active.id != id {
		return ErrInvalidTransition
	}
	row, err := s.store.Start(ctx, id, timestamp())
	if errors.Is(err, sql.ErrNoRows) {
		return ErrInvalidTransition
	}
	if err != nil {
		return err
	}
	s.updated(row)
	return nil
}

func (s *Service) Finish(ctx context.Context, id string, exitCode *int, failure *string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.host == nil {
		return ErrReadOnly
	}
	if s.active == nil || s.active.id != id {
		return ErrInvalidTransition
	}
	status := Failed
	if exitCode != nil && *exitCode == 0 && failure == nil {
		status = Succeeded
	}
	row, err := s.store.Finish(ctx, id, timestamp(), string(status), exitCode, failure)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrInvalidTransition
	}
	if err != nil {
		return err
	}
	s.active = nil
	s.updated(row)
	return nil
}

func (s *Service) AppendLog(ctx context.Context, id, text string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.host == nil {
		return ErrReadOnly
	}
	active := s.active
	if active == nil || active.id != id {
		return ErrInvalidTransition
	}
	if active.truncated || text == "" {
		return nil
	}
	text = strings.ToValidUTF8(text, "\uFFFD")
	end := min(len(text), maxLogBytes-active.bytes)
	if end < len(text) {
		// Back up over any continuation bytes at the cutoff.
		for end > 0 && !utf8.RuneStart(text[end]) {
			end--
		}
	}
	chunk, truncated := text[:end], end < len(text)
	seq := active.seq + 1
	row, err := s.store.Append(ctx, id, seq, chunk, truncated)
	if err != nil {
		return err
	}
	active.seq, active.bytes, active.truncated = seq, active.bytes+end, truncated
	s.emit(LogEvent{Type: "run.log", ID: id, Seq: seq, Chunk: chunk, Truncated: truncated})
	if truncated {
		s.updated(row)
	}
	return nil
}

func (s *Service) RecoverInterrupted(ctx context.Context) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.host == nil {
		return ErrReadOnly
	}
	rows, err := s.store.Recover(ctx, timestamp())
	if err != nil {
		return err
	}
	s.active = nil
	for _, row := range rows {
		s.updated(row)
	}
	return nil
}

func (s *Service) updated(run sqlite.Run) {
	s.emit(UpdatedEvent{Type: "run.updated", Run: summary(run)})
}

func (s *Service) emit(event StreamEvent) {
	if s.publish != nil {
		s.publish(event)
	}
}

func timestamp() string { return time.Now().UTC().Format("2006-01-02T15:04:05.000Z") }

func summary(row sqlite.Run) RunSummary {
	return RunSummary{
		ID: row.ID, Kind: Kind(row.Kind), Status: Status(row.Status), CreatedAt: row.CreatedAt,
		StartedAt: row.StartedAt, FinishedAt: row.FinishedAt, ExitCode: row.ExitCode,
		Error: row.Error, LogTruncated: row.LogTruncated,
	}
}
