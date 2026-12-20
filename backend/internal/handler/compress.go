package handler

import (
	"compress/gzip"
	"io"
	"strings"
	"sync"

	"github.com/gin-gonic/gin"
)

var gzipPool = sync.Pool{
	New: func() any {
		w, _ := gzip.NewWriterLevel(io.Discard, gzip.BestSpeed)
		return w
	},
}

type gzipWriter struct {
	gin.ResponseWriter
	w *gzip.Writer
}

func (g gzipWriter) Write(data []byte) (int, error) {
	g.Header().Del("Content-Length")
	return g.w.Write(data)
}

func (g gzipWriter) WriteString(s string) (int, error) {
	return g.w.Write([]byte(s))
}

func Gzip() gin.HandlerFunc {
	return func(c *gin.Context) {
		if !strings.Contains(c.GetHeader("Accept-Encoding"), "gzip") {
			c.Next()
			return
		}
		if strings.HasPrefix(c.Request.URL.Path, "/api/img") {
			c.Next()
			return
		}
		gw := gzipPool.Get().(*gzip.Writer)
		defer gzipPool.Put(gw)
		gw.Reset(c.Writer)
		defer gw.Close()

		c.Header("Content-Encoding", "gzip")
		c.Header("Vary", "Accept-Encoding")
		c.Writer = gzipWriter{ResponseWriter: c.Writer, w: gw}
		c.Next()
	}
}
