package handler

import (
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"

	"ltxlib-replica/internal/data"
	"ltxlib-replica/internal/model"
)

type ItemsQuery struct {
	Offset   int    `form:"offset"`
	Limit    int    `form:"limit"`
	Q        string `form:"q"`
	Actor    string `form:"actor"`
	Maker    string `form:"maker"`
	Genre    string `form:"genre"`
	Metadata bool   `form:"metadata"`
}

func Register(r *gin.Engine, webDir string) {
	r.GET("/health", func(c *gin.Context) { c.JSON(200, gin.H{"status": "ok"}) })
	r.GET("/healthz", func(c *gin.Context) { c.JSON(200, gin.H{"status": "ok"}) })

	r.GET("/api/items", handleItems)
	r.GET("/api/items/:code", handleItemDetail)
	r.POST("/api/items/query", handleItemsQuery)
	r.GET("/api/meta", handleMeta)
	r.GET("/api/export", handleExport)
	r.GET("/api/img", handleProxy)

	r.NoRoute(func(c *gin.Context) {
		path := c.Request.URL.Path
		if strings.HasPrefix(path, "/api/") {
			c.JSON(http.StatusNotFound, gin.H{"error": "api not found"})
			return
		}
		if path == "/" || getExt(path) == "" {
			c.File(webDir + "/index.html")
			return
		}
		c.File(webDir + path)
	})
}

func getExt(p string) string {
	if i := strings.LastIndex(p, "."); i >= 0 {
		return strings.ToLower(p[i:])
	}
	return ""
}

func clampLimit(limit int) int {
	if limit <= 0 || limit > 500 {
		return 60
	}
	return limit
}

func handleItems(c *gin.Context) {
	var q ItemsQuery
	if err := c.ShouldBindQuery(&q); err != nil {
		c.JSON(400, gin.H{"error": err.Error()})
		return
	}
	q.Limit = clampLimit(q.Limit)

	s := data.Global()
	items, total := s.Query(q.Offset, q.Limit, q.Q, q.Actor, q.Maker, q.Genre)
	transformItems(items)

	resp := model.APIResponse{
		Total:            total,
		CatalogTotal:     s.Count(),
		BaseTotal:        s.Count(),
		StatusCounts:     model.StatusCounts{All: total, OK: total},
		Offset:           q.Offset,
		Limit:            q.Limit,
		Items:            items,
		UpdatedAt:        s.UpdatedAt(),
		MetadataIncluded: q.Metadata,
	}
	if q.Metadata {
		actors, genres, makers, aCounts, gCounts, mCounts := s.Meta()
		resp.ActorTotals = buildTotals(actors, aCounts)
		resp.GenreTotals = buildTotals(genres, gCounts)
		resp.Actors = actors
		resp.Genres = genres
		resp.ActorCounts = buildCounts(actors, aCounts)
		resp.GenreCounts = buildCounts(genres, gCounts)
		resp.MakerCounts = buildCounts(makers, mCounts)
	}

	c.JSON(200, resp)
}

func handleItemDetail(c *gin.Context) {
	code := c.Param("code")
	s := data.Global()
	it, ok := s.GetItem(code)
	if !ok {
		c.JSON(404, gin.H{"error": "not found"})
		return
	}
	transformItem(&it)
	c.JSON(200, it)
}

type itemsQueryBody struct {
	WantCodes []string `json:"wantCodes"`
	Status    string   `json:"status"`
	Metadata  bool     `json:"metadata"`
	Limit     int      `json:"limit"`
	Offset    int      `json:"offset"`
	Q         string   `json:"q"`
	Actor     string   `json:"actor"`
	Maker     string   `json:"maker"`
	Genre     string   `json:"genre"`
}

func handleItemsQuery(c *gin.Context) {
	var body itemsQueryBody
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(400, gin.H{"error": err.Error()})
		return
	}
	body.Limit = clampLimit(body.Limit)

	s := data.Global()

	if len(body.WantCodes) > 0 {
		items := make([]model.Item, 0, len(body.WantCodes))
		for _, code := range body.WantCodes {
			if it, ok := s.GetItem(code); ok {
				items = append(items, it)
			}
		}
		transformItems(items)
		c.JSON(200, model.APIResponse{
			Total: len(items),
			Items: items,
			Limit: body.Limit,
		})
		return
	}

	items, total := s.Query(body.Offset, body.Limit, body.Q, body.Actor, body.Maker, body.Genre)
	transformItems(items)
	c.JSON(200, model.APIResponse{
		Total:  total,
		Items:  items,
		Offset: body.Offset,
		Limit:  body.Limit,
	})
}

func handleMeta(c *gin.Context) {
	s := data.Global()
	actors, genres, makers, aCounts, gCounts, mCounts := s.Meta()
	c.JSON(200, gin.H{
		"actors":       actors,
		"genres":       genres,
		"makers":       makers,
		"actorCounts":  aCounts,
		"genreCounts":  gCounts,
		"makerCounts":  mCounts,
		"total":        s.Count(),
		"updatedAt":    s.UpdatedAt(),
		"statusCounts": model.StatusCounts{All: s.Count(), OK: s.Count()},
	})
}

func handleExport(c *gin.Context) {
	s := data.Global()
	c.Header("Content-Type", "application/json; charset=utf-8")
	c.Header("Content-Disposition", "attachment; filename=ltxlib-items.json")
	c.JSON(200, gin.H{
		"fetched_at": "",
		"total":      s.Count(),
		"items":      s.Items(),
	})
}

func buildTotals(names []string, counts map[string]int) []int {
	out := make([]int, len(names))
	for i, n := range names {
		out[i] = counts[n]
	}
	return out
}

func buildCounts(names []string, counts map[string]int) [][]any {
	out := make([][]any, len(names))
	for i, n := range names {
		out[i] = []any{n, counts[n]}
	}
	return out
}
