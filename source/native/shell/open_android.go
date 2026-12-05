package shell

import "github.com/wailsapp/wails/v3/pkg/application"

func openBrowser(raw string) error {
	application.Android.OpenURL(raw)
	return nil
}
