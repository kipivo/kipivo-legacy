package sqlite

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"

	driver "modernc.org/sqlite"
	sqlite3 "modernc.org/sqlite/lib"
)

type HostLock struct {
	db   *sql.DB
	conn *sql.Conn
}

func LockHost(ctx context.Context, home string) (*HostLock, error) {
	if err := os.MkdirAll(home, 0700); err != nil {
		return nil, err
	}
	info, err := os.Lstat(home)
	if err != nil {
		return nil, err
	}
	if !info.IsDir() || info.Mode().Perm()&0077 != 0 {
		return nil, errors.New("KIPIVO_HOME must be a private directory with permissions 0700")
	}
	// Hold the same immediate write lock as Bun on a dedicated connection.
	db, err := open(filepath.Join(home, "runner.lock.sqlite"), "rwc", "", "0")
	if err != nil {
		return nil, err
	}
	conn, err := db.Conn(ctx)
	if err != nil {
		db.Close()
		return nil, err
	}
	if _, err := conn.ExecContext(ctx, "BEGIN IMMEDIATE"); err != nil {
		conn.Close()
		db.Close()
		var failure *driver.Error
		if errors.As(err, &failure) && failure.Code()&0xff == sqlite3.SQLITE_BUSY {
			return nil, fmt.Errorf("a Kipivo runner is already using this state directory: %w", err)
		}
		return nil, err
	}
	return &HostLock{db: db, conn: conn}, nil
}

func (l *HostLock) Close() error {
	_, err := l.conn.ExecContext(context.Background(), "ROLLBACK")
	return errors.Join(err, l.conn.Close(), l.db.Close())
}
