package data

import (
	"os"
	"path/filepath"
	"testing"

	"ltxlib-replica/internal/model"
)

func TestQueryPaginationAndFilters(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "items.json")
	raw := `{"fetched_at":"","total":3,"items":[` +
		`{"code":"AAA-001","title":"Alpha","title_zh":"甲","actors":["Aiko"],"maker":"StudioX","genres":["c1=2"],"cover":"https://c0.jdbstatic.com/a.jpg"},` +
		`{"code":"BBB-002","title":"Beta","title_zh":"乙","actors":["Aiko","Biko"],"maker":"StudioY","genres":["c2=1"]},` +
		`{"code":"CCC-003","title":"Gamma","title_zh":"丙","actors":["Ciko"],"maker":"StudioX","genres":["c1=2"]}` +
		`]}`
	if err := os.WriteFile(path, []byte(raw), 0o644); err != nil {
		t.Fatal(err)
	}
	s, err := Init(path)
	if err != nil {
		t.Fatal(err)
	}

	items, total := s.Query(0, 2, "", "", "", "")
	if total != 3 {
		t.Fatalf("total=%d", total)
	}
	if len(items) != 2 || items[0].Code != "AAA-001" || items[1].Code != "BBB-002" {
		t.Fatalf("page1=%v", codes(items))
	}

	items, total = s.Query(2, 2, "", "", "", "")
	if total != 3 || len(items) != 1 || items[0].Code != "CCC-003" {
		t.Fatalf("page2 total=%d items=%v", total, codes(items))
	}

	items, total = s.Query(0, 10, "aiko", "", "", "")
	if total != 2 || len(items) != 2 {
		t.Fatalf("search aiko total=%d items=%v", total, codes(items))
	}

	items, total = s.Query(0, 10, "", "Aiko", "StudioY", "")
	if total != 1 || items[0].Code != "BBB-002" {
		t.Fatalf("actor+maker total=%d items=%v", total, codes(items))
	}

	_, total = s.Query(0, 10, "", "Nobody", "", "")
	if total != 0 {
		t.Fatalf("missing actor total=%d", total)
	}

	it, ok := s.GetItem("aaa-001")
	if !ok || it.Code != "AAA-001" {
		t.Fatalf("GetItem=%v ok=%v", it.Code, ok)
	}

	if !s.HasProxyURL("https://c0.jdbstatic.com/a.jpg") {
		t.Fatal("expected cover url in proxy allow set")
	}
	if s.HasProxyURL("https://evil.example/x") {
		t.Fatal("unexpected url allowed")
	}
}

func codes(items []model.Item) []string {
	out := make([]string, len(items))
	for i, it := range items {
		out[i] = it.Code
	}
	return out
}
