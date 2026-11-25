package window

import "github.com/egoist/mygo"

type Service struct{}

func (Service) SetTheme(theme mygo.ThemeSource) {
	switch theme {
	case mygo.ThemeSystem, mygo.ThemeLight, mygo.ThemeDark:
		mygo.Theme.SetSource(theme)
	}
}
