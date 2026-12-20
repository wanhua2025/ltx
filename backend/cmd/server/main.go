package main

import (
	"log"
	"net/http"
	"path/filepath"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/spf13/viper"

	"ltxlib-replica/internal/data"
	"ltxlib-replica/internal/handler"
)

func main() {
	viper.SetDefault("server.port", 8080)
	viper.SetDefault("server.mode", "debug")
	viper.SetDefault("data.file", "../data/ltxlib-items.json")
	viper.SetDefault("web.dir", "../frontend/dist")
	viper.AutomaticEnv()
	viper.SetEnvPrefix("LTXLIB")

	dataPath := viper.GetString("data.file")
	store, err := data.Init(dataPath)
	if err != nil {
		log.Fatal("加载数据失败: ", err, "  (路径: ", dataPath, ")")
	}
	store.Watch()
	log.Printf("数据加载完成, 共 %d 条番号", store.Count())

	mode := viper.GetString("server.mode")
	if mode == "release" {
		gin.SetMode(gin.ReleaseMode)
	}
	r := gin.New()
	r.Use(gin.Logger(), gin.Recovery(), handler.Gzip())

	webDir, _ := filepath.Abs(viper.GetString("web.dir"))
	log.Printf("前端目录: %s", webDir)

	handler.Register(r, webDir)

	port := viper.GetString("server.port")
	addr := ":" + port
	log.Printf("服务启动 http://localhost:%s", port)
	srv := &http.Server{
		Addr:              addr,
		Handler:           r,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      120 * time.Second,
		IdleTimeout:       90 * time.Second,
	}
	if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		log.Fatal(err)
	}
}
