package auth

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/egoist/mygo"
)

const secretService = "com.kipivo.desktop.session"

type Account struct {
	Name  string `json:"name"`
	Email string `json:"email"`
}

type sessionClient struct {
	origin  *url.URL
	http    *http.Client
	secrets credentialStore
}

type credentialStore interface {
	Get(string) ([]byte, error)
	Set(string, []byte) error
	Delete(string) error
}

func newSessionClient(origin string) (*sessionClient, error) {
	parsed, err := webURL(origin)
	if err != nil {
		return nil, err
	}
	return &sessionClient{
		origin: parsed,
		http: &http.Client{
			Timeout: 15 * time.Second,
			CheckRedirect: func(*http.Request, []*http.Request) error {
				return http.ErrUseLastResponse
			},
		},
		secrets: mygo.Secrets.Service(secretService),
	}, nil
}

func webURL(origin string) (*url.URL, error) {
	parsed, err := url.Parse(origin)
	if err != nil || parsed.Hostname() == "" || parsed.User != nil ||
		(parsed.EscapedPath() != "" && parsed.EscapedPath() != "/") ||
		parsed.ForceQuery || parsed.RawQuery != "" || strings.Contains(origin, "#") {
		return nil, errWebOriginInvalid
	}
	host := strings.ToLower(parsed.Hostname())
	ip, ipErr := netip.ParseAddr(host)
	loopback := host == "localhost" || (ipErr == nil && ip.Zone() == "" && ip.IsLoopback())
	if parsed.Scheme != "https" && !(parsed.Scheme == "http" && loopback) {
		return nil, errWebOriginInvalid
	}
	if ipErr == nil && ip.Zone() == "" {
		host = ip.String()
	}
	port := parsed.Port()
	if port != "" {
		number, err := strconv.ParseUint(port, 10, 16)
		if err != nil {
			return nil, errWebOriginInvalid
		}
		port = strconv.FormatUint(number, 10)
	}
	if (parsed.Scheme == "https" && port == "443") || (parsed.Scheme == "http" && port == "80") {
		port = ""
	}
	if port != "" {
		host = net.JoinHostPort(host, port)
	} else if strings.Contains(host, ":") {
		host = "[" + host + "]"
	}
	return &url.URL{Scheme: parsed.Scheme, Host: host}, nil
}

func (c *sessionClient) endpoint(path string) *url.URL {
	endpoint := *c.origin
	endpoint.Path = path
	return &endpoint
}

func (c *sessionClient) restore(ctx context.Context) (*Account, error) {
	cookie, err := c.storedCookie()
	if err != nil || cookie == "" {
		return nil, err
	}
	account, refreshed, err := c.readAccount(ctx, cookie)
	if err != nil {
		return nil, err
	}
	if account == nil {
		return nil, c.forget()
	}
	if refreshed != "" && refreshed != cookie {
		if err := c.store(refreshed); err != nil {
			return nil, err
		}
	}
	return account, nil
}

func (c *sessionClient) exchange(ctx context.Context, code, verifier string) (*Account, error) {
	body, _ := json.Marshal(struct {
		ClientID     string `json:"client_id"`
		Code         string `json:"code"`
		CodeVerifier string `json:"code_verifier"`
	}{"desktop", code, verifier})
	response, err := c.request(ctx, http.MethodPost, "/api/auth/native/exchange", "", string(body))
	if err != nil {
		return nil, err
	}
	defer response.Body.Close()
	if response.StatusCode == http.StatusBadRequest {
		return nil, errLinkExpired
	}
	if !successful(response.StatusCode) {
		return nil, errExchangeFailed
	}
	cookie := sessionCookie(response.Header, c.origin.Scheme == "https")
	if cookie == "" {
		return nil, errSessionMissing
	}
	account, refreshed, err := c.readAccount(ctx, cookie)
	if err != nil {
		return nil, err
	}
	if account == nil {
		return nil, errSessionUnverified
	}
	if refreshed != "" {
		cookie = refreshed
	}
	if err := c.store(cookie); err != nil {
		return nil, err
	}
	return account, nil
}

func (c *sessionClient) signOut(ctx context.Context) error {
	cookie, err := c.storedCookie()
	if err != nil || cookie == "" {
		return err
	}
	response, err := c.request(ctx, http.MethodPost, "/api/auth/sign-out", cookie, "{}")
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if !successful(response.StatusCode) && response.StatusCode != http.StatusUnauthorized {
		return errSignOutFailed
	}
	return c.forget()
}

func (c *sessionClient) readAccount(ctx context.Context, cookie string) (*Account, string, error) {
	response, err := c.request(ctx, http.MethodGet, "/api/auth/get-session", cookie, "")
	if err != nil {
		return nil, "", err
	}
	defer response.Body.Close()
	if response.StatusCode == http.StatusUnauthorized {
		return nil, "", nil
	}
	if !successful(response.StatusCode) {
		return nil, "", errSessionReadFailed
	}
	// Pointers distinguish missing fields from empty strings, as the Rust decoder did.
	var session *struct {
		User *struct {
			Name  *string `json:"name"`
			Email *string `json:"email"`
		} `json:"user"`
	}
	decoder := json.NewDecoder(io.LimitReader(response.Body, 1<<20))
	if err := decoder.Decode(&session); err != nil || decoder.Decode(new(json.RawMessage)) != io.EOF {
		return nil, "", errSessionInvalid
	}
	if session == nil {
		return nil, "", nil
	}
	if session.User == nil || session.User.Name == nil || session.User.Email == nil {
		return nil, "", errSessionInvalid
	}
	return &Account{Name: *session.User.Name, Email: *session.User.Email},
		sessionCookie(response.Header, c.origin.Scheme == "https"), nil
}

func (c *sessionClient) request(ctx context.Context, method, path, cookie, body string) (*http.Response, error) {
	var payload io.Reader
	if body != "" {
		payload = strings.NewReader(body)
	}
	request, err := http.NewRequestWithContext(ctx, method, c.endpoint(path).String(), payload)
	if err != nil {
		return nil, errConnectionUnavailable
	}
	if body != "" {
		request.Header.Set("Content-Type", "application/json")
	}
	if cookie != "" {
		request.Header.Set("Cookie", cookie)
		if method == http.MethodPost {
			request.Header.Set("Origin", c.origin.String())
		}
	}
	response, err := c.http.Do(request)
	if err != nil {
		return nil, errNetworkUnavailable
	}
	return response, nil
}

func (c *sessionClient) storedCookie() (string, error) {
	cookie, err := c.secrets.Get(c.origin.String())
	if errors.Is(err, mygo.ErrSecretNotFound) {
		return "", nil
	}
	if err != nil {
		return "", errStorageUnavailable
	}
	if string(cookie) != cookiePair(string(cookie), c.origin.Scheme == "https") || len(cookie) == 0 {
		return "", errSessionInvalid
	}
	return string(cookie), nil
}

func (c *sessionClient) store(cookie string) error {
	if err := c.secrets.Set(c.origin.String(), []byte(cookie)); err != nil {
		return errStorageUnavailable
	}
	return nil
}

func (c *sessionClient) forget() error {
	if err := c.secrets.Delete(c.origin.String()); err != nil {
		return errStorageUnavailable
	}
	return nil
}

func successful(status int) bool { return status >= 200 && status < 300 }

func sessionCookie(headers http.Header, secure bool) string {
	for _, line := range headers.Values("Set-Cookie") {
		cookie, err := http.ParseSetCookie(line)
		if err == nil && cookie.HttpOnly && cookie.Secure == secure && cookie.Path == "/" && cookie.MaxAge >= 0 {
			pair, _, _ := strings.Cut(line, ";")
			if value := cookiePair(strings.TrimSpace(pair), secure); value != "" {
				return value
			}
		}
	}
	return ""
}

func cookiePair(pair string, secure bool) string {
	cookies, err := http.ParseCookie(pair)
	if err != nil || len(cookies) != 1 || cookies[0].Value == "" {
		return ""
	}
	prefix := ""
	if secure {
		prefix = "__Secure-"
	}
	name := cookies[0].Name
	if name != prefix+"kipivo.session_token" && name != prefix+"kipivo.shared.session_token" {
		return ""
	}
	return name + "=" + cookies[0].Value
}
