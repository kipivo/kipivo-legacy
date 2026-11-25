package tray

import (
	"runtime"

	"github.com/egoist/mygo"
)

func Install(win *mygo.Window, icon []byte) error {
	menu := mygo.NewMenu([]*mygo.MenuItem{
		{Label: "Open Kipivo", Click: func(*mygo.MenuItem, *mygo.Window) { ShowMainWindow(win) }},
		{Label: "Hide Window", Click: func(*mygo.MenuItem, *mygo.Window) { win.Hide() }},
		mygo.Separator(),
		{Label: "Quit Kipivo", Click: func(*mygo.MenuItem, *mygo.Window) { mygo.App.Quit() }},
	})
	iconTray, err := mygo.NewTray(mygo.TrayOptions{ID: "kipivo-tray", Icon: icon, ToolTip: "Kipivo", Menu: menu})
	if err != nil {
		return err
	}
	if runtime.GOOS == "windows" {
		iconTray.OnClick(func() { ShowMainWindow(win) })
	}
	HideOnClose(win)
	return nil
}

func ShowMainWindow(win *mygo.Window) {
	if win == nil || win.IsDestroyed() {
		return
	}
	if win.IsMinimized() {
		win.Restore()
	}
	win.Show()
	win.Focus()
}

func HideOnClose(win *mygo.Window) {
	quitting := false
	mygo.App.OnBeforeQuit(func(*mygo.QuitEvent) { quitting = true })
	mygo.App.OnQuitCanceled(func() { quitting = false })
	win.OnClose(func(event *mygo.CloseEvent) {
		if !quitting {
			win.Hide()
			event.PreventDefault()
		}
	})
}
