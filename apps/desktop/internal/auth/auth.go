package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo"
)

const Scheme = "kipivo-desktop"
const callbackPrefix = Scheme + "://auth/callback?"
const signInTimeout = 10 * time.Minute

type authError string

func (e authError) Error() string { return string(e) }

const (
	errRandomUnavailable     authError = "randomUnavailable"
	errBusy                  authError = "busy"
	errCallbackUnavailable   authError = "callbackUnavailable"
	errBrowserUnavailable    authError = "browserUnavailable"
	errTimedOut              authError = "timedOut"
	errWebOriginInvalid      authError = "webOriginInvalid"
	errConnectionUnavailable authError = "connectionUnavailable"
	errNetworkUnavailable    authError = "networkUnavailable"
	errStorageUnavailable    authError = "storageUnavailable"
	errLinkExpired           authError = "linkExpired"
	errExchangeFailed        authError = "exchangeFailed"
	errSessionMissing        authError = "sessionMissing"
	errSessionUnverified     authError = "sessionUnverified"
	errSignOutFailed         authError = "signOutFailed"
	errSessionReadFailed     authError = "sessionReadFailed"
	errSessionInvalid        authError = "sessionInvalid"
)

var progress = mygo.NewEvent[string]("auth:progress")

type Service struct {
	client         *sessionClient
	clientErr      error
	ensureCallback func() error
	operation      sync.Mutex
	pendingMu      sync.Mutex
	pending        *pendingCallback
}

type pendingCallback struct {
	state string
	code  chan string
}

// New returns the IPC service and a callback entry point for native events only.
func New(origin string, ensureCallback func() error) (*Service, func(string) bool) {
	client, err := newSessionClient(origin)
	service := &Service{client: client, clientErr: err, ensureCallback: ensureCallback}
	return service, service.receiveCallback
}

func (s *Service) Session(ctx context.Context) (*Account, error) {
	s.operation.Lock()
	defer s.operation.Unlock()
	if s.clientErr != nil {
		return nil, s.clientErr
	}
	return s.client.restore(ctx)
}

func (s *Service) SignIn(ctx context.Context) (*Account, error) {
	if !s.operation.TryLock() {
		return nil, errBusy
	}
	defer s.operation.Unlock()
	if s.clientErr != nil {
		return nil, s.clientErr
	}
	if err := s.ensureCallback(); err != nil {
		return nil, errCallbackUnavailable
	}
	verifier, err := randomToken()
	if err != nil {
		return nil, err
	}
	state, err := randomToken()
	if err != nil {
		return nil, err
	}
	challenge := sha256.Sum256([]byte(verifier))
	authorize := s.client.endpoint("/authorize")
	authorize.RawQuery = url.Values{
		"client_id":             {"desktop"},
		"state":                 {state},
		"code_challenge":        {base64.RawURLEncoding.EncodeToString(challenge[:])},
		"code_challenge_method": {"S256"},
	}.Encode()

	request := &pendingCallback{state: state, code: make(chan string, 1)}
	s.pendingMu.Lock()
	s.pending = request
	s.pendingMu.Unlock()
	defer s.CancelSignIn()
	if err := mygo.Shell.OpenExternal(authorize.String()); err != nil {
		return nil, errBrowserUnavailable
	}
	win := mygo.CallerWindow(ctx)
	_ = progress.Emit(win, "waiting")
	timer := time.NewTimer(signInTimeout)
	defer timer.Stop()
	select {
	case code, ok := <-request.code:
		if !ok {
			return nil, nil
		}
		_ = progress.Emit(win, "finishing")
		return s.client.exchange(ctx, code, verifier)
	case <-timer.C:
		return nil, errTimedOut
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

func (s *Service) CancelSignIn() {
	s.pendingMu.Lock()
	defer s.pendingMu.Unlock()
	if s.pending != nil {
		close(s.pending.code)
		s.pending = nil
	}
}

func (s *Service) SignOut(ctx context.Context) error {
	s.operation.Lock()
	defer s.operation.Unlock()
	if s.clientErr != nil {
		return s.clientErr
	}
	return s.client.signOut(ctx)
}

func (s *Service) receiveCallback(rawURL string) bool {
	s.pendingMu.Lock()
	defer s.pendingMu.Unlock()
	if s.pending == nil {
		return false
	}
	code, ok := callbackCode(rawURL, s.pending.state)
	if !ok {
		return false
	}
	s.pending.code <- code
	s.pending = nil
	return true
}

func callbackCode(rawURL, state string) (string, bool) {
	query, ok := strings.CutPrefix(rawURL, callbackPrefix)
	if !ok || strings.Contains(query, "#") {
		return "", false
	}
	first, second, ok := strings.Cut(query, "&")
	if !ok || first == "" || second == "" || strings.Contains(second, "&") {
		return "", false
	}
	params, err := url.ParseQuery(query)
	if err != nil || len(params["code"]) != 1 || len(params["state"]) != 1 || params.Get("state") != state {
		return "", false
	}
	code := params.Get("code")
	if len(code) != 43 || strings.ContainsAny(code, "\r\n") {
		return "", false
	}
	_, err = base64.RawURLEncoding.DecodeString(code)
	return code, err == nil
}

func randomToken() (string, error) {
	var bytes [32]byte
	if _, err := rand.Read(bytes[:]); err != nil {
		return "", errRandomUnavailable
	}
	return base64.RawURLEncoding.EncodeToString(bytes[:]), nil
}
