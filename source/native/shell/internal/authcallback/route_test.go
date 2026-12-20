package authcallback

import "testing"

func TestRoute(t *testing.T) {
	const resident = "kz.munartau.resident"
	const staff = "kz.munartau.staff"
	for _, tc := range []struct{ name, raw, scheme, want string }{
		{"resident", resident + "://auth/callback?code=a%2Bb&state=unused", resident, "/?code=a%2Bb"},
		{"staff", staff + "://auth/callback?code=fixture", staff, "/?code=fixture"},
		{"cancel", staff + "://auth/callback?error=access_denied", staff, "/?error=access_denied"},
		{"other app", staff + "://auth/callback?code=fixture", resident, ""},
		{"other path", resident + "://auth/elsewhere?code=fixture", resident, ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got, handled := Route(tc.raw, tc.scheme)
			if got != tc.want || handled != (tc.want != "") {
				t.Errorf("got (%q, %t), want %q", got, handled, tc.want)
			}
		})
	}
}
