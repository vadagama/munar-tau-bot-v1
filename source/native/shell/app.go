package shell

import (
	"embed"
	"errors"
	"log"
	"net/http"
	"net/url"
	"path"
	"runtime"
	"strings"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

// AuthOrigin is set at build time to the same Supabase origin as the frontend.
var AuthOrigin string
var handleLogin func(string)

type Login struct{}

func (Login) Open(raw string) error {
	u, err := url.Parse(raw)
	if err != nil || u.User != nil || u.Scheme+"://"+u.Host != AuthOrigin ||
		u.Path != "/auth/v1/authorize" || u.Query().Get("provider") != "custom:telegram" {
		return errors.New("Некорректный адрес входа")
	}
	return openBrowser(raw)
}

func Run(assets embed.FS, title, scheme string) {
	static := application.AssetFileServerFS(assets)
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet && path.Ext(r.URL.Path) == "" && !strings.HasPrefix(r.URL.Path, "/wails/") {
			r.URL.Path = "/"
		}
		static.ServeHTTP(w, r)
	})
	app := application.New(application.Options{
		DisableDefaultSignalHandler: runtime.GOOS == "ios",
		Name:                        title, Assets: application.AssetOptions{Handler: handler},
		Services: []application.Service{application.NewService(&Login{})},
		Mac:      application.MacOptions{ApplicationShouldTerminateAfterLastWindowClosed: true},
	})
	window := app.Window.NewWithOptions(application.WebviewWindowOptions{
		Title: title, URL: "/", Width: 1180, Height: 800,
	})
	handleLogin = func(raw string) {
		u, err := url.Parse(raw)
		if err != nil || u.Scheme != scheme || u.Host != "auth" || u.Path != "/callback" || u.User != nil {
			return
		}
		values := url.Values{}
		if code := u.Query().Get("code"); code != "" {
			values.Set("code", code)
		} else {
			values.Set("error", "access_denied")
		}
		window.SetURL("/?" + values.Encode())
		window.Focus()
	}
	app.Event.OnApplicationEvent(events.Common.ApplicationLaunchedWithUrl, func(e *application.ApplicationEvent) {
		handleLogin(e.Context().URL())
	})
	if err := app.Run(); err != nil {
		log.Fatal(err)
	}
}
