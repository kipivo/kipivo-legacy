package sqlite

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strings"

	_ "modernc.org/sqlite"
)

const runsFile = "runs.sqlite"

type Run struct {
	ID           string
	Kind         string
	Status       string
	CreatedAt    string
	StartedAt    *string
	FinishedAt   *string
	ExitCode     *int
	Error        *string
	LogTruncated bool
}

func (r *Run) scan(row interface{ Scan(...any) error }) error {
	return row.Scan(&r.ID, &r.Kind, &r.Status, &r.CreatedAt, &r.StartedAt, &r.FinishedAt, &r.ExitCode, &r.Error, &r.LogTruncated)
}

type Store struct {
	db *sql.DB
}

func open(path, mode, txlock, timeout string) (*sql.DB, error) {
	absolute, err := filepath.Abs(path)
	if err != nil {
		return nil, err
	}
	path = filepath.ToSlash(absolute)
	if !strings.HasPrefix(path, "/") {
		path = "/" + path
	}
	query := url.Values{"mode": {mode}, "_pragma": {"busy_timeout(" + timeout + ")", "foreign_keys(1)"}}
	if txlock != "" {
		query.Set("_txlock", txlock)
	}
	uri := url.URL{Scheme: "file", Path: path, RawQuery: query.Encode()}
	return sql.Open("sqlite", uri.String())
}

func OpenReadOnly(ctx context.Context, home string) (*Store, error) {
	path := filepath.Join(home, runsFile)
	if _, err := os.Stat(path); err != nil {
		return nil, err
	}
	return openStore(ctx, path, true)
}

func OpenWritable(ctx context.Context, home string) (*Store, error) {
	return openStore(ctx, filepath.Join(home, runsFile), false)
}

func openStore(ctx context.Context, path string, readOnly bool) (*Store, error) {
	mode, txlock := "rwc", "immediate"
	if readOnly {
		mode, txlock = "ro", ""
	}
	db, err := open(path, mode, txlock, "5000")
	if err != nil {
		return nil, err
	}
	if err := prepare(ctx, db, readOnly); err != nil {
		db.Close()
		return nil, err
	}
	return &Store{db: db}, nil
}

func prepare(ctx context.Context, db *sql.DB, readOnly bool) error {
	if readOnly {
		version, err := readVersion(ctx, db)
		if err != nil {
			return err
		}
		if version < schemaVersion {
			return fmt.Errorf("runs database schema version %d needs migration by a Kipivo runner", version)
		}
		return nil
	}
	if err := migrate(ctx, db); err != nil {
		return err
	}
	var journal string
	if err := db.QueryRowContext(ctx, "PRAGMA journal_mode = WAL").Scan(&journal); err != nil {
		return err
	}
	if journal != "wal" {
		return fmt.Errorf("could not enable WAL for the runs database (journal mode: %s)", journal)
	}
	return nil
}

func (s *Store) Close() error { return s.db.Close() }

func (s *Store) List(ctx context.Context) ([]Run, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT `+runFields+` FROM runs ORDER BY createdAt DESC, rowid DESC LIMIT 20`)
	if err != nil {
		return nil, err
	}
	return scanRuns(rows)
}

func scanRuns(rows *sql.Rows) ([]Run, error) {
	defer rows.Close()
	runs := make([]Run, 0)
	for rows.Next() {
		var run Run
		if err := run.scan(rows); err != nil {
			return nil, err
		}
		runs = append(runs, run)
	}
	return runs, rows.Err()
}

func (s *Store) Get(ctx context.Context, id string) (*Run, string, error) {
	// One statement gives the summary and log the same snapshot during concurrent writes.
	var run Run
	var logs string
	row := s.db.QueryRowContext(ctx, `SELECT `+runFields+`, COALESCE((
  SELECT group_concat(chunk, '' ORDER BY seq) FROM run_log_chunks WHERE runId = runs.id
 ), '') FROM runs WHERE id = ?`, id)
	err := row.Scan(&run.ID, &run.Kind, &run.Status, &run.CreatedAt, &run.StartedAt, &run.FinishedAt, &run.ExitCode, &run.Error, &run.LogTruncated, &logs)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, "", nil
	}
	if err != nil {
		return nil, "", err
	}
	return &run, logs, nil
}

func (s *Store) Submit(ctx context.Context, id, now string) (Run, error) {
	return s.change(ctx, `INSERT INTO runs (id, status, createdAt)
  SELECT ?, 'queued', ? WHERE NOT EXISTS (SELECT 1 FROM runs WHERE status IN ('queued', 'running'))`, id, now)
}

func (s *Store) Start(ctx context.Context, id, now string) (Run, error) {
	return s.change(ctx, `UPDATE runs SET status = 'running', startedAt = ? WHERE id = ? AND status = 'queued'`, now, id)
}

func (s *Store) Finish(ctx context.Context, id, now, status string, exitCode *int, failure *string) (Run, error) {
	return s.change(ctx, `UPDATE runs SET status = ?, finishedAt = ?, exitCode = ?, error = ?
  WHERE id = ? AND (status = 'running' OR (status = 'queued' AND ? = 'failed'))`, status, now, exitCode, failure, id, status)
}

func (s *Store) change(ctx context.Context, statement string, args ...any) (Run, error) {
	var run Run
	err := run.scan(s.db.QueryRowContext(ctx, statement+` RETURNING `+runFields, args...))
	return run, err
}

func (s *Store) Append(ctx context.Context, id string, seq int, chunk string, truncated bool) (Run, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return Run{}, err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `INSERT INTO run_log_chunks (runId, seq, chunk) VALUES (?, ?, ?)`, id, seq, chunk); err != nil {
		return Run{}, err
	}
	var run Run
	if truncated {
		err := run.scan(tx.QueryRowContext(ctx, `UPDATE runs SET logTruncated = 1 WHERE id = ? RETURNING `+runFields, id))
		if err != nil {
			return Run{}, err
		}
	}
	return run, tx.Commit()
}

func (s *Store) Recover(ctx context.Context, now string) ([]Run, error) {
	rows, err := s.db.QueryContext(ctx, `UPDATE runs SET status = 'failed', error = 'interrupted', finishedAt = ?
  WHERE status IN ('queued', 'running') RETURNING `+runFields, now)
	if err != nil {
		return nil, err
	}
	return scanRuns(rows)
}
