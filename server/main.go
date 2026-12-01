package main

import (
	"embed"
	"io/fs"
	"log"
	"mime"
	"net/http"
	"os"
	"strings"
)

//go:embed all:dist
var dist embed.FS

func main() {
	mime.AddExtensionType(".webmanifest", "application/manifest+json")

	root, err := fs.Sub(dist, "dist")
	if err != nil {
		log.Fatal(err)
	}
	if _, err := fs.Stat(root, "index.html"); err != nil {
		log.Fatal("dist/index.html missing: run `npm run build` in web/ first")
	}
	files := http.FileServerFS(root)

	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte("ok\n"))
	})
	mux.HandleFunc("GET /", func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/", "/index.html", "/sw.js", "/manifest.webmanifest":
			w.Header().Set("Cache-Control", "no-cache")
		default:
			if strings.HasPrefix(r.URL.Path, "/assets/") {
				w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
			}
		}
		files.ServeHTTP(w, r)
	})

	addr := ":8080"
	if port := os.Getenv("PORT"); port != "" {
		addr = ":" + port
	}
	log.Printf("listening on %s", addr)
	log.Fatal(http.ListenAndServe(addr, mux))
}
