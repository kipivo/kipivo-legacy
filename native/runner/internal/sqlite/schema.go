package sqlite

import (
	"context"
	"database/sql"
	"fmt"
)

const schemaVersion = 2

const runFields = "id, kind, status, createdAt, startedAt, finishedAt, exitCode, error, logTruncated"

const createRuns = `CREATE TABLE runs (
 id TEXT PRIMARY KEY, kind TEXT NOT NULL DEFAULT 'check', status TEXT NOT NULL,
 createdAt TEXT NOT NULL, startedAt TEXT, finishedAt TEXT, exitCode INTEGER,
 error TEXT, logTruncated INTEGER NOT NULL DEFAULT 0
)`

const createChunks = `CREATE TABLE run_log_chunks (
 runId TEXT NOT NULL REFERENCES runs(id), seq INTEGER NOT NULL, chunk TEXT NOT NULL,
 PRIMARY KEY (runId, seq)
)`

type querier interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

func readVersion(ctx context.Context, db querier) (int, error) {
	var version int
	if err := db.QueryRowContext(ctx, "PRAGMA user_version").Scan(&version); err != nil {
		return 0, err
	}
	if version < 0 || version > schemaVersion {
		return 0, fmt.Errorf("unsupported runs database schema version %d (max supported: %d)", version, schemaVersion)
	}
	return version, nil
}

func migrate(ctx context.Context, db *sql.DB) error {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	version, err := readVersion(ctx, tx)
	if err != nil {
		return err
	}
	if version == schemaVersion {
		return tx.Commit()
	}
	var runs, chunks bool
	err = tx.QueryRowContext(ctx, `SELECT
  EXISTS(SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'runs'),
  EXISTS(SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'run_log_chunks')`).Scan(&runs, &chunks)
	if err != nil {
		return err
	}
	var statements []string
	switch {
	case version == 0 && !runs && !chunks:
		statements = []string{createRuns, createChunks}
	case runs && !chunks:
		// The inline-log Bun store shipped before user_version was set.
		rows, err := tx.QueryContext(ctx, `SELECT `+runFields+`, logs FROM runs LIMIT 0`)
		if err != nil {
			return err
		}
		if err := rows.Close(); err != nil {
			return err
		}
		statements = []string{createChunks, `INSERT INTO run_log_chunks (runId, seq, chunk)
   SELECT id, 1, logs FROM runs WHERE length(CAST(logs AS BLOB)) > 0`, `ALTER TABLE runs DROP COLUMN logs`}
	default:
		return fmt.Errorf("unexpected runs database schema for version %d", version)
	}
	for _, statement := range statements {
		if _, err := tx.ExecContext(ctx, statement); err != nil {
			return err
		}
	}
	if _, err := tx.ExecContext(ctx, fmt.Sprintf("PRAGMA user_version = %d", schemaVersion)); err != nil {
		return err
	}
	return tx.Commit()
}
