package runs

import (
	"context"
	"errors"
	"os"
	"path/filepath"

	"kipivo.com/runner/runs"
)

// Service exposes read-only Runner history through MyGo.
type Service struct{}

func (Service) ListRuns(ctx context.Context) ([]runs.RunSummary, error) {
	history, err := openHistory(ctx)
	if errors.Is(err, os.ErrNotExist) {
		return []runs.RunSummary{}, nil
	}
	if err != nil {
		return nil, err
	}
	defer history.Close()
	return history.ListRuns(ctx)
}

func (Service) GetRun(ctx context.Context, id string) (*runs.RunDetail, error) {
	history, err := openHistory(ctx)
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	defer history.Close()
	return history.GetRun(ctx, id)
}

func openHistory(ctx context.Context) (*runs.Service, error) {
	home := os.Getenv("KIPIVO_HOME")
	if home == "" {
		userHome, err := os.UserHomeDir()
		if err != nil {
			return nil, err
		}
		home = filepath.Join(userHome, ".kipivo")
	}
	return runs.OpenReadOnly(ctx, home)
}
