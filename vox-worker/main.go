package main

import (
	"crypto/subtle"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"os"
	"regexp"
	"sort"
	"strings"
	"time"

	"github.com/PuerkitoBio/goquery"
)

var cinemas = map[string]string{
	"mall-of-egypt":          "Mall of Egypt",
	"city-centre-alexandria": "City Centre Alexandria",
	"city-centre-almaza":     "City Centre Almaza",
}
var bookingURL = regexp.MustCompile(`^https://egy\.voxcinemas\.com/booking/[0-9]+-[0-9]+$`)

type session struct {
	Title   string `json:"title"`
	Time    string `json:"time"`
	Booking string `json:"booking"`
}

func parse(page io.Reader, cinema, date string) ([]session, error) {
	doc, err := goquery.NewDocumentFromReader(page)
	if err != nil {
		return nil, err
	}
	if doc.Find("input[name=d]").First().AttrOr("value", "") != date {
		return nil, errors.New("unexpected VOX date")
	}
	shows := []session{}
	doc.Find("article.movie-compare").Each(func(_ int, article *goquery.Selection) {
		title := strings.TrimSpace(article.Find("h2").First().Text())
		if title == "" {
			return
		}
		article.Find(".dates").Each(func(_ int, dates *goquery.Selection) {
			h := dates.Find("h3")
			if h.Length() != 1 || strings.TrimSpace(h.Text()) != cinemas[cinema] {
				return
			}
			dates.Find("a.showtime:not(.unavailable)").Each(func(_ int, a *goquery.Selection) {
				link := a.AttrOr("href", "")
				if !bookingURL.MatchString(link) {
					return
				}
				raw := strings.ToLower(strings.Join(strings.Fields(a.Text()), ""))
				t, err := time.Parse("3:04pm", raw)
				if err == nil {
					shows = append(shows, session{title, t.Format("15:04"), link})
				}
			})
		})
	})
	sort.SliceStable(shows, func(i, j int) bool { return shows[i].Time < shows[j].Time })
	return shows, nil
}

var client = &http.Client{Timeout: 15 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

func handle(token string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if subtle.ConstantTimeCompare([]byte(r.Header.Get("Authorization")), []byte("Bearer "+token)) != 1 {
			http.Error(w, "unauthorized", 401)
			return
		}
		q := r.URL.Query()
		cinema, day := q.Get("cinema"), q.Get("day")
		d, err := time.Parse("2006-01-02", day)
		if err != nil || cinemas[cinema] == "" {
			http.Error(w, "invalid schedule", 400)
			return
		}
		date := d.Format("20060102")
		url := "https://egy.voxcinemas.com/showtimes?c=" + cinema + "&d=" + date
		req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, url, nil)
		if err != nil {
			http.Error(w, "invalid request", 400)
			return
		}
		res, err := client.Do(req)
		if err != nil {
			log.Print(err)
			http.Error(w, "VOX unavailable", 502)
			return
		}
		defer res.Body.Close()
		if res.StatusCode != 200 {
			log.Print(res.Status)
			http.Error(w, "VOX unavailable", 502)
			return
		}
		shows, err := parse(http.MaxBytesReader(w, res.Body, 3<<20), cinema, date)
		if err != nil {
			log.Print(err)
			http.Error(w, "invalid VOX response", 502)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(shows)
	}
}

func main() {
	token := os.Getenv("VOX_WORKER_TOKEN")
	if len(token) < 32 {
		log.Fatal("missing worker token")
	}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /sessions", handle(token))
	server := http.Server{Addr: ":8080", Handler: mux, ReadTimeout: 5 * time.Second, WriteTimeout: 20 * time.Second, IdleTimeout: 10 * time.Second}
	log.Println("VOX worker ready", os.Getenv("RAILWAY_REPLICA_REGION"))
	log.Fatal(server.ListenAndServe())
}
