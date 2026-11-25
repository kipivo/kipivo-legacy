package auth

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/egoist/mygo"
)

func TestCallbackCode(t *testing.T) {
	code := strings.Repeat("a", 43)
	valid := callbackPrefix + "state=pending-state&code=" + code
	if got, ok := callbackCode(valid, "pending-state"); !ok || got != code {
		t.Fatal("did not accept the callback for the pending request")
	}
	for _, invalid := range []string{
		strings.Replace(valid, Scheme, "kipivo", 1),
		strings.Replace(valid, "//auth/", "//other/", 1),
		strings.Replace(valid, "callback?", "callback/other?", 1),
		strings.Replace(valid, "pending-state", "stale-state", 1),
		strings.Replace(valid, code, "invalid-code", 1),
		strings.Replace(valid, code, "%0A"+code[1:], 1),
		valid + "&code=" + code,
		valid + "&",
		valid + "#",
	} {
		if _, ok := callbackCode(invalid, "pending-state"); ok {
			t.Errorf("accepted invalid callback %q", invalid)
		}
	}
}

func TestCallbackCompletesPendingRequestOnce(t *testing.T) {
	service, receive := New("https://kipivo.example", nil)
	code := strings.Repeat("a", 43)
	callback := callbackPrefix + "code=" + code + "&state=pending-state"
	if receive(callback) {
		t.Fatal("accepted callback without a pending request")
	}
	request := &pendingCallback{state: "pending-state", code: make(chan string, 1)}
	service.pending = request
	if !receive(callback) || <-request.code != code || receive(callback) {
		t.Fatal("callback did not complete the pending request exactly once")
	}
	request = &pendingCallback{state: "pending-state", code: make(chan string, 1)}
	service.pending = request
	service.CancelSignIn()
	if _, open := <-request.code; open || receive(callback) {
		t.Fatal("canceled sign-in still accepted a callback")
	}
}

func TestSessionCookie(t *testing.T) {
	headers := http.Header{}
	for _, cookie := range []string{
		"__Secure-kipivo.session_data=ignored; Path=/; HttpOnly; Secure",
		"__Secure-kipivo.session_token=; Path=/; HttpOnly; Secure",
		"__Secure-kipivo.session_token=expired; Path=/; HttpOnly; Secure; Max-Age=0",
		"__Secure-kipivo.session_token=script-readable; Path=/; Secure",
		"__Secure-kipivo.session_token=wrong-path; Path=/auth; HttpOnly; Secure",
		"kipivo.session_token=insecure; Path=/; HttpOnly",
		"__Secure-kipivo.shared.session_token=signed%2Fvalue; Path=/; HttpOnly; Secure",
	} {
		headers.Add("Set-Cookie", cookie)
	}
	if got := sessionCookie(headers, true); got != "__Secure-kipivo.shared.session_token=signed%2Fvalue" {
		t.Errorf("HTTPS cookie = %q", got)
	}
	if got := sessionCookie(headers, false); got != "kipivo.session_token=insecure" {
		t.Errorf("HTTP cookie = %q", got)
	}
}

func TestWebURL(t *testing.T) {
	for input, want := range map[string]string{
		"https://KIPIVO.example:443/": "https://kipivo.example",
		"http://localhost:3000":       "http://localhost:3000",
		"http://[::1]:3000":           "http://[::1]:3000",
		"http://127.1.2.3:80":         "http://127.1.2.3",
	} {
		if got, err := webURL(input); err != nil || got.String() != want {
			t.Errorf("webURL(%q) = %v, %v; want %q", input, got, err, want)
		}
	}
	for _, input := range []string{
		"http://kipivo.example", "http://localhost.example", "http://[fe80::1]", "https://kipivo.example/path",
		"https://user@kipivo.example", "https://kipivo.example?client_id=desktop", "https://kipivo.example?",
		"https://kipivo.example#authorize", "https://kipivo.example#", "https://kipivo.example:65536",
	} {
		if _, err := webURL(input); err != errWebOriginInvalid {
			t.Errorf("webURL(%q) error = %v, want %v", input, err, errWebOriginInvalid)
		}
	}
}

func TestSessionLifecycle(t *testing.T) {
	const original = "kipivo.session_token=signed%2Fvalue"
	const refreshed = "kipivo.session_token=refreshed"
	account := Account{Name: "Kipivo User", Email: "user@example.test"}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method + " " + r.URL.Path {
		case "POST /api/auth/native/exchange":
			if r.Header.Get("Cookie") != "" || r.Header.Get("Origin") != "" {
				t.Error("exchange sent a browser credential header")
			}
			var body map[string]string
			if err := json.NewDecoder(r.Body).Decode(&body); err != nil || len(body) != 3 ||
				body["client_id"] != "desktop" || body["code"] != "code" || body["code_verifier"] != "verifier" {
				t.Errorf("wrong exchange body: %v, %v", body, err)
			}
			w.Header().Set("Set-Cookie", original+"; Path=/; HttpOnly")
		case "GET /api/auth/get-session":
			switch r.Header.Get("Cookie") {
			case original:
				w.Header().Set("Set-Cookie", refreshed+"; Path=/; HttpOnly")
			case refreshed:
			default:
				t.Error("session lookup sent the wrong cookie")
			}
			_ = json.NewEncoder(w).Encode(map[string]Account{"user": account})
		case "POST /api/auth/sign-out":
			if r.Header.Get("Cookie") != refreshed || r.Header.Get("Origin") != "http://"+r.Host {
				t.Error("sign-out omitted the session cookie or origin")
			}
		default:
			t.Errorf("unexpected request %s %s", r.Method, r.URL.Path)
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer server.Close()
	client, err := newSessionClient(server.URL)
	if err != nil {
		t.Fatal(err)
	}
	store := memoryStore{}
	client.secrets = store
	ctx := t.Context()
	if got, err := client.exchange(ctx, "code", "verifier"); err != nil || got == nil || *got != account {
		t.Fatalf("exchange = %v, %v", got, err)
	}
	if string(store[server.URL]) != refreshed {
		t.Fatal("exchange did not save the refreshed cookie under the configured origin")
	}
	if got, err := client.restore(ctx); err != nil || got == nil || *got != account {
		t.Fatalf("restore = %v, %v", got, err)
	}
	if err := client.signOut(ctx); err != nil || len(store) != 0 {
		t.Fatalf("sign-out did not delete the cookie: %v", err)
	}
	if got, err := client.restore(ctx); err != nil || got != nil {
		t.Fatalf("restore after sign-out = %v, %v", got, err)
	}
}

func TestSessionRequestsDoNotFollowRedirects(t *testing.T) {
	other := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
		t.Error("native auth followed a redirect to another origin")
	}))
	defer other.Close()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, other.URL, http.StatusTemporaryRedirect)
	}))
	defer server.Close()
	client, err := newSessionClient(server.URL)
	if err != nil {
		t.Fatal(err)
	}
	client.secrets = memoryStore{}
	if _, err := client.exchange(t.Context(), "code", "verifier"); err != errExchangeFailed {
		t.Fatalf("exchange error = %v; want %v", err, errExchangeFailed)
	}
}

type memoryStore map[string][]byte

func (m memoryStore) Get(key string) ([]byte, error) {
	if value, ok := m[key]; ok {
		return value, nil
	}
	return nil, mygo.ErrSecretNotFound
}

func (m memoryStore) Set(key string, value []byte) error {
	m[key] = value
	return nil
}

func (m memoryStore) Delete(key string) error {
	delete(m, key)
	return nil
}
