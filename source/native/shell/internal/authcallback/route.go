// Package authcallback maps an application's OIDC callback to its local webview.
package authcallback

import "net/url"

func Route(raw, scheme string) (string, bool) {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != scheme || u.Host != "auth" || u.Path != "/callback" || u.User != nil {
		return "", false
	}
	values := url.Values{}
	if code := u.Query().Get("code"); code != "" {
		values.Set("code", code)
	} else {
		values.Set("error", "access_denied")
	}
	return "/?" + values.Encode(), true
}
