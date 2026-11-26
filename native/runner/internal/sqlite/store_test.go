package sqlite

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestMigrateInlineHistory(t *testing.T) {
	for _, version := range []string{"0", "1"} {
		t.Run(version, func(t *testing.T) {
			ctx := t.Context()
			home := t.TempDir()
			db, err := open(filepath.Join(home, runsFile), "rwc", "", "5000")
			if err != nil {
				t.Fatal(err)
			}
			defer db.Close()
			if _, err := db.ExecContext(ctx, `CREATE TABLE runs (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL DEFAULT 'check', status TEXT NOT NULL,
    createdAt TEXT NOT NULL, startedAt TEXT, finishedAt TEXT, exitCode INTEGER,
    error TEXT, logTruncated INTEGER NOT NULL DEFAULT 0, logs TEXT NOT NULL DEFAULT ''
   ); INSERT INTO runs (id, status, createdAt, logs) VALUES ('older', 'failed', 'same', '日本語'), ('newer', 'queued', 'same', '');
   PRAGMA user_version = `+version); err != nil {
				t.Fatal(err)
			}
			_, err = OpenReadOnly(ctx, home)
			if err == nil || !strings.Contains(err.Error(), "needs migration") {
				t.Fatalf("OpenReadOnly error = %v", err)
			}
			store, err := OpenWritable(ctx, home)
			if err != nil {
				t.Fatal(err)
			}
			defer store.Close()
			rows, err := store.List(ctx)
			if err != nil || len(rows) != 2 || rows[0].ID != "newer" || rows[1].ID != "older" {
				t.Fatalf("migrated list = %+v, err = %v", rows, err)
			}
			_, logs, err := store.Get(ctx, "older")
			if err != nil || logs != "日本語" {
				t.Fatalf("migrated logs = %q, err = %v", logs, err)
			}
			var journal string
			if err := store.db.QueryRowContext(ctx, "PRAGMA journal_mode").Scan(&journal); err != nil || journal != "wal" {
				t.Fatalf("journal mode = %q, err = %v", journal, err)
			}
			reader, err := OpenReadOnly(ctx, home)
			if err != nil {
				t.Fatal(err)
			}
			defer reader.Close()
			if _, err := reader.db.ExecContext(ctx, "DELETE FROM runs"); err == nil || !strings.Contains(strings.ToLower(err.Error()), "readonly") {
				t.Fatalf("read-only DELETE error = %v", err)
			}
		})
	}
}

func TestRejectFutureSchemaWithoutMutation(t *testing.T) {
	ctx := t.Context()
	home := filepath.Join(t.TempDir(), "history #%")
	if err := os.Mkdir(home, 0700); err != nil {
		t.Fatal(err)
	}
	if _, err := OpenReadOnly(ctx, home); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("missing database error = %v", err)
	}
	path := filepath.Join(home, runsFile)
	if _, err := os.Stat(path); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("reader created a database, stat err = %v", err)
	}
	db, err := open(path, "rwc", "", "5000")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.ExecContext(ctx, `CREATE TABLE runs (saved TEXT); INSERT INTO runs VALUES ('keep'); PRAGMA user_version = 99;`); err != nil {
		t.Fatal(err)
	}
	for _, openStore := range []func() (*Store, error){
		func() (*Store, error) { return OpenReadOnly(ctx, home) },
		func() (*Store, error) { return OpenWritable(ctx, home) },
	} {
		store, err := openStore()
		if err == nil {
			store.Close()
			t.Fatal("opened an unsupported database")
		}
		if !strings.Contains(err.Error(), "unsupported runs database schema version 99 (max supported: 2)") {
			t.Fatal(err)
		}
	}
	var version int
	if err := db.QueryRowContext(ctx, "PRAGMA user_version").Scan(&version); err != nil || version != 99 {
		t.Fatalf("remaining version = %d, err = %v", version, err)
	}
	var saved, journal string
	if err := db.QueryRowContext(ctx, "SELECT saved FROM runs").Scan(&saved); err != nil || saved != "keep" {
		t.Fatalf("remaining data = %q, err = %v", saved, err)
	}
	if err := db.QueryRowContext(ctx, "PRAGMA journal_mode").Scan(&journal); err != nil || journal != "delete" {
		t.Fatalf("remaining journal mode = %q, err = %v", journal, err)
	}
}
