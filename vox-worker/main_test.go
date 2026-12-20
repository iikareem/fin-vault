package main

import (
	"net/http/httptest"
	"strings"
	"testing"
)

func TestParse(t *testing.T) {
	const html = `<input name=d value=20261221><article class="movie-compare"><h2>Avengers: Doomsday</h2>
 <div class="dates"><h3>Mall of Egypt</h3>
 <a class="action showtime" href="https://egy.voxcinemas.com/booking/1-2">7:30 pm</a>
 <a class="action showtime unavailable" href="https://egy.voxcinemas.com/booking/1-4">1:15pm</a>
 <a class="action showtime" href="https://example.org">6:30pm</a>
 <a class="action showtime" href="https://egy.voxcinemas.com/booking/1-3">12:15pm</a>
 </div></article>`
	s, err := parse(strings.NewReader(html), "mall-of-egypt", "20261221")
	if err != nil || len(s) != 2 || s[0].Time != "12:15" || s[1].Time != "19:30" {
		t.Fatal(s, err)
	}
	if _, err := parse(strings.NewReader(html), "mall-of-egypt", "20261222"); err == nil {
		t.Fatal("accepted wrong day")
	}
	if s, _ := parse(strings.NewReader(html), "city-centre-almaza", "20261221"); len(s) != 0 {
		t.Fatal("accepted wrong cinema")
	}
}
func TestReject(t *testing.T) {
	for _, tc := range []struct {
		token, query string
		code         int
	}{
		{"", "", 401}, {"secret", "cinema=other&day=2026-12-21", 400}, {"secret", "cinema=mall-of-egypt&day=2026-13-01", 400},
	} {
		r := httptest.NewRequest("GET", "/sessions?"+tc.query, nil)
		r.Header.Set("Authorization", "Bearer "+tc.token)
		w := httptest.NewRecorder()
		handle("secret")(w, r)
		if w.Code != tc.code {
			t.Fatal(w.Code)
		}
	}
}
