//go:build !android && !ios

package shell

import "github.com/wailsapp/wails/v3/pkg/application"

func openBrowser(raw string) error {
	return application.Get().Browser.OpenURL(raw)
}
