package runs

type Kind string

const Check Kind = "check"

type Status string

const (
	Queued    Status = "queued"
	Running   Status = "running"
	Succeeded Status = "succeeded"
	Failed    Status = "failed"
)

// RunSummary matches the local runner wire schema in @kipivo/runtime/runs.
type RunSummary struct {
	ID           string  `json:"id"`
	Kind         Kind    `json:"kind"`
	Status       Status  `json:"status"`
	CreatedAt    string  `json:"createdAt"`
	StartedAt    *string `json:"startedAt"`
	FinishedAt   *string `json:"finishedAt"`
	ExitCode     *int    `json:"exitCode"`
	Error        *string `json:"error"`
	LogTruncated bool    `json:"logTruncated"`
}

type RunDetail struct {
	RunSummary
	Logs string `json:"logs"`
}

// StreamEvent has one of the three shapes supported by the runner wire schema.
type StreamEvent interface{ streamEvent() }

type SnapshotEvent struct {
	Type string       `json:"type"`
	Runs []RunSummary `json:"runs"`
}

type UpdatedEvent struct {
	Type string     `json:"type"`
	Run  RunSummary `json:"run"`
}

type LogEvent struct {
	Type      string `json:"type"`
	ID        string `json:"id"`
	Seq       int    `json:"seq"`
	Chunk     string `json:"chunk"`
	Truncated bool   `json:"truncated"`
}

func (SnapshotEvent) streamEvent() {}
func (UpdatedEvent) streamEvent()  {}
func (LogEvent) streamEvent()      {}
