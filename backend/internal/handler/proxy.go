package handler

import (
	"crypto/tls"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"

	"ltxlib-replica/internal/data"
	"ltxlib-replica/internal/model"
)

var allowPrefixes = []string{
	"https://c0.jdbstatic.com/",
	"https://c1.jdbstatic.com/",
	"https://c2.jdbstatic.com/",
	"https://cf.javfree.me/",
	"https://www.subtitlecat.com/",
}

var proxyClient = &http.Client{
	Timeout: 30 * time.Second,
	Transport: &http.Transport{
		ForceAttemptHTTP2:  false,
		TLSNextProto:       make(map[string]func(string, *tls.Conn) http.RoundTripper),
		TLSClientConfig:    &tls.Config{MinVersion: tls.VersionTLS12},
		MaxIdleConns:       200,
		MaxConnsPerHost:    50,
		IdleConnTimeout:    90 * time.Second,
		DisableKeepAlives:  false,
		DisableCompression: false,
	},
	CheckRedirect: func(req *http.Request, via []*http.Request) error {
		if len(via) >= 5 {
			return http.ErrUseLastResponse
		}
		return nil
	},
}

type cacheEntry struct {
	data []byte
	ct   string
	ts   time.Time
}

const (
	imgCacheTTL        = 2 * time.Hour
	imgCacheMaxEntries = 400
	imgCacheMaxBytes   = 256 << 20
)

var (
	imgCache      = make(map[string]cacheEntry)
	imgCacheBytes int
	imgCacheMu    sync.RWMutex
)

func getCached(u string) (cacheEntry, bool) {
	imgCacheMu.RLock()
	e, ok := imgCache[u]
	imgCacheMu.RUnlock()
	if !ok || time.Since(e.ts) >= imgCacheTTL {
		return cacheEntry{}, false
	}
	return e, true
}

func putCache(u string, e cacheEntry) {
	imgCacheMu.Lock()
	defer imgCacheMu.Unlock()
	if old, ok := imgCache[u]; ok {
		imgCacheBytes -= len(old.data)
	}
	imgCache[u] = e
	imgCacheBytes += len(e.data)
	for (len(imgCache) > imgCacheMaxEntries || imgCacheBytes > imgCacheMaxBytes) && len(imgCache) > 1 {
		evictOldestLocked()
	}
}

func evictOldestLocked() {
	var oldestK string
	var oldestT time.Time
	first := true
	for k, e := range imgCache {
		if first || e.ts.Before(oldestT) {
			oldestK, oldestT, first = k, e.ts, false
		}
	}
	if oldestK == "" {
		return
	}
	imgCacheBytes -= len(imgCache[oldestK].data)
	delete(imgCache, oldestK)
}

func proxyAllowed(u string) bool {
	for _, p := range allowPrefixes {
		if strings.HasPrefix(u, p) {
			return true
		}
	}
	if s := data.Global(); s != nil && s.HasProxyURL(u) {
		return true
	}
	return false
}

func RegisterProxy(r *gin.Engine) {
	r.GET("/api/img", handleProxy)
}

func isCloudflareHost(u string) bool {
	return strings.Contains(u, "cf.javfree.me") || strings.Contains(u, "subtitlecat")
}

// browserUA 是发送给上游图床的浏览器标识，绕过基础反爬。
const browserUA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

// fetchViaPowerShell 通过 Windows 原生网络栈(Schannel)抓取，
// 用于 Cloudflare 拦截 Go TLS 指纹的图床。
// 关键：使用 -OutFile 写入临时文件再读取字节，避免 PS 5.1 把二进制
// 响应当作字符串处理导致的编码损坏与 chunked 帧未解码问题。
func fetchViaPowerShell(u string) ([]byte, string, error) {
	tmp, err := os.CreateTemp("", "ltximg-*.bin")
	if err != nil {
		return nil, "", err
	}
	tmpPath := tmp.Name()
	tmp.Close()
	defer os.Remove(tmpPath)

	// PowerShell 单引号字符串内仅需转义单引号；URL/路径中的反斜杠与空格原样保留。
	psU := strings.ReplaceAll(u, "'", "''")
	psPath := strings.ReplaceAll(tmpPath, "'", "''")
	ps := fmt.Sprintf(`
$ProgressPreference='SilentlyContinue'
$ErrorActionPreference='Stop'
try {
  $headers = @{ 'Referer' = 'https://ltxlib.dpdns.org/'; 'User-Agent' = '%s' }
  Invoke-WebRequest -Uri '%s' -Headers $headers -UseBasicParsing -TimeoutSec 60 -OutFile '%s'
} catch {
  exit 1
}
`, browserUA, psU, psPath)

	cmd := exec.Command("powershell", "-NoProfile", "-NonInteractive", "-Command", ps)
	if out, err := cmd.CombinedOutput(); err != nil {
		return nil, "", fmt.Errorf("powershell: %v: %s", err, strings.TrimSpace(string(out)))
	}

	data, err := os.ReadFile(tmpPath)
	if err != nil {
		return nil, "", err
	}
	if len(data) == 0 {
		return nil, "", errors.New("empty image from powershell")
	}
	// 依据魔数嗅探真实类型(webp/jpeg/png/gif)，比按扩展名猜测更可靠。
	return data, http.DetectContentType(data), nil
}

// fetchViaGo 使用 Go 原生 HTTP 客户端抓取，能正确处理二进制与 chunked 编码。
func fetchViaGo(u string) ([]byte, string, int, error) {
	req, err := http.NewRequest("GET", u, nil)
	if err != nil {
		return nil, "", 0, err
	}
	parsed, _ := url.Parse(u)
	req.Header.Set("User-Agent", browserUA)
	req.Header.Set("Accept", "image/avif,image/webp,image/png,image/*,*/*;q=0.8")
	req.Header.Set("Accept-Language", "zh-CN,zh;q=0.9,en;q=0.8")
	req.Header.Set("Accept-Encoding", "identity")
	req.Header.Set("Cache-Control", "no-cache")
	req.Header.Set("Pragma", "no-cache")
	if parsed != nil {
		req.Host = parsed.Host
		req.Header.Set("Referer", parsed.Scheme+"://"+parsed.Host+"/")
	}

	t0 := time.Now()
	resp, err := proxyClient.Do(req)
	if err != nil {
		return nil, "", 0, err
	}
	defer resp.Body.Close()

	data, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, "", resp.StatusCode, err
	}
	fmt.Printf("[proxy] go %s -> %d %d bytes in %dms\n", u, resp.StatusCode, len(data), time.Since(t0).Milliseconds())

	ct := resp.Header.Get("Content-Type")
	if ct == "" || strings.Contains(ct, "application/octet-stream") {
		if len(data) > 0 {
			ct = http.DetectContentType(data)
		} else {
			ct = guessCT(u)
		}
	}
	return data, ct, resp.StatusCode, nil
}

func guessCT(u string) string {
	ext := strings.ToLower(getExt(u))
	switch ext {
	case ".jpg", ".jpeg":
		return "image/jpeg"
	case ".png":
		return "image/png"
	case ".webp":
		return "image/webp"
	case ".gif":
		return "image/gif"
	case ".srt":
		return "text/plain; charset=utf-8"
	default:
		return "application/octet-stream"
	}
}

func handleProxy(c *gin.Context) {
	u := c.Query("u")
	if u == "" {
		c.JSON(400, gin.H{"error": "missing u"})
		return
	}
	decoded, err := url.QueryUnescape(u)
	if err == nil {
		u = decoded
	}
	if !strings.HasPrefix(u, "https://") {
		c.JSON(400, gin.H{"error": "bad url"})
		return
	}
	if !proxyAllowed(u) {
		c.JSON(403, gin.H{"error": "forbidden host"})
		return
	}

	if e, ok := getCached(u); ok {
		c.Header("Cache-Control", "public, max-age=86400")
		c.Data(200, e.ct, e.data)
		return
	}

	var (
		body   []byte
		ct     string
		status = 200
		err2   error
	)
	if isCloudflareHost(u) {
		body, ct, err2 = fetchViaPowerShell(u)
		if err2 != nil || len(body) == 0 {
			fmt.Printf("[proxy] powershell ERR %s -> %v\n", u, err2)
			c.JSON(502, gin.H{"error": "upstream fail"})
			return
		}
	} else {
		body, ct, status, err2 = fetchViaGo(u)
		if err2 != nil {
			fmt.Printf("[proxy] ERR %s -> %v\n", u, err2)
			c.JSON(502, gin.H{"error": "upstream fail"})
			return
		}
	}

	if status == 200 && len(body) > 0 {
		putCache(u, cacheEntry{data: body, ct: ct, ts: time.Now()})
	}
	c.Header("Cache-Control", "public, max-age=86400")
	c.Data(status, ct, body)
}

func ProxyURL(u string) string {
	if u == "" {
		return ""
	}
	if strings.HasPrefix(u, "/api/") {
		return u
	}
	if !strings.HasPrefix(u, "http://") && !strings.HasPrefix(u, "https://") {
		return u
	}
	return "/api/img?u=" + url.QueryEscape(u)
}

func transformItems(items []model.Item) {
	for i := range items {
		transformItem(&items[i])
	}
}

func transformItem(it *model.Item) {
	it.Cover = ProxyURL(it.Cover)
	it.Shot = ProxyURL(it.Shot)
	it.Subtitle = ProxyURL(it.Subtitle)
	if it.Link != "" && !strings.HasPrefix(it.Link, "magnet:") {
		it.Link = ProxyURL(it.Link)
	}
	for i := range it.Resources {
		if !strings.HasPrefix(it.Resources[i].Link, "magnet:") {
			it.Resources[i].Link = ProxyURL(it.Resources[i].Link)
		}
	}
	if len(it.Genres) > 0 && it.GenreLabels == nil {
		it.GenreLabels = make(map[string]string, len(it.Genres))
		for _, g := range it.Genres {
			it.GenreLabels[g] = labelGenre(g)
		}
	}
}

func transformExportItems(items []model.Item) []model.Item {
	out := make([]model.Item, len(items))
	for i := range items {
		cp := items[i]
		transformItem(&cp)
		out[i] = cp
	}
	return out
}
