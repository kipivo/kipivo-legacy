package main

import (
	_ "embed"
	"log"
	"os"
	"runtime"
	"strings"

	"github.com/egoist/mygo"

	"kipivo.com/desktop/internal/auth"
	"kipivo.com/desktop/internal/runs"
	"kipivo.com/desktop/internal/tray"
	"kipivo.com/desktop/internal/window"
)

// Set with MYGO_LDFLAGS at build time or KIPIVO_DESKTOP_WEB_ORIGIN at runtime.
var webOrigin = "https://kipivo.com"

//go:embed resources/tray.png
var trayIcon []byte

func main() {
	app := mygo.App
	if !app.RequestSingleInstanceLock() {
		return
	}
	origin := webOrigin
	if override, ok := os.LookupEnv("KIPIVO_DESKTOP_WEB_ORIGIN"); ok {
		origin = override
	}
	account, receiveCallback := auth.New(origin, ensureCallback)
	mygo.BindAs("Auth", account)
	mygo.BindAs("Runs", runs.Service{})
	mygo.BindAs("Window", window.Service{})

	var win *mygo.Window
	app.OnOpenURL(func(rawURL string) {
		if receiveCallback(rawURL) {
			tray.ShowMainWindow(win)
		}
	})
	app.OnSecondInstance(func(args []string, _ string) {
		for _, arg := range args {
			if strings.HasPrefix(arg, auth.Scheme+":") {
				// MyGo delivers the URL through OnOpenURL.
				return
			}
		}
		tray.ShowMainWindow(win)
	})
	app.OnActivate(func(hasVisibleWindows bool) {
		if !hasVisibleWindows {
			tray.ShowMainWindow(win)
		}
	})
	app.WhenReady(func() {
		win = mygo.NewWindow(mygo.WindowOptions{
			Title:     "Kipivo",
			Width:     1080,
			Height:    760,
			MinWidth:  480,
			MinHeight: 400,
			StateKey:  "main",
			URL:       "/",
		})
		// The workbench does not request access to device APIs.
		win.Page().SetPermissionHandler(func(mygo.PermissionRequest) bool { return false })
		if err := tray.Install(win, trayIcon); err != nil {
			log.Printf("Unable to initialize the Kipivo tray: %v", err)
		}
	})
	if err := app.Run(); err != nil {
		log.Fatal(err)
	}
}

func ensureCallback() error {
	// Portable Linux builds and Windows development builds may lack an installer.
	if (runtime.GOOS == "linux" || (runtime.GOOS == "windows" && mygo.IsDev())) &&
		!mygo.App.IsURLSchemeRegistered(auth.Scheme) {
		return mygo.App.RegisterURLScheme(auth.Scheme)
	}
	return nil
}
