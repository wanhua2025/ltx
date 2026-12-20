package data

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"ltxlib-replica/internal/model"
)

type Store struct {
	mu          sync.RWMutex
	items       []model.Item
	hay         []string
	byCode      map[string]*model.Item
	actorIndex  map[string][]int
	genreIndex  map[string][]int
	makerIndex  map[string][]int
	urlSet      map[string]struct{}
	actors      []string
	actorCounts map[string]int
	genres      []string
	genreCounts map[string]int
	makers      []string
	makerCounts map[string]int
	updatedAt   int64
	filePath    string
}

var globalStore *Store

func Init(filePath string) (*Store, error) {
	s := &Store{
		byCode:      make(map[string]*model.Item),
		actorIndex:  make(map[string][]int),
		genreIndex:  make(map[string][]int),
		makerIndex:  make(map[string][]int),
		urlSet:      make(map[string]struct{}),
		actorCounts: make(map[string]int),
		genreCounts: make(map[string]int),
		makerCounts: make(map[string]int),
		filePath:    filePath,
	}
	if err := s.load(); err != nil {
		return nil, err
	}
	globalStore = s
	return s, nil
}

func Global() *Store { return globalStore }

func (s *Store) load() error {
	raw, err := os.ReadFile(s.filePath)
	if err != nil {
		return err
	}

	var root model.RootFile
	if err := json.Unmarshal(raw, &root); err != nil {
		return err
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	s.items = root.Items
	n := len(s.items)
	s.hay = make([]string, n)
	s.byCode = make(map[string]*model.Item, n)
	s.actorIndex = make(map[string][]int)
	s.genreIndex = make(map[string][]int)
	s.makerIndex = make(map[string][]int)
	s.urlSet = make(map[string]struct{}, n*2)
	s.actorCounts = make(map[string]int)
	s.genreCounts = make(map[string]int)
	s.makerCounts = make(map[string]int)
	s.actors = nil
	s.genres = nil
	s.makers = nil

	actorSet := make(map[string]struct{})
	genreSet := make(map[string]struct{})
	makerSet := make(map[string]struct{})

	for i := range s.items {
		it := &s.items[i]
		s.byCode[strings.ToUpper(strings.TrimSpace(it.Code))] = it
		s.hay[i] = buildHay(it)
		rememberURL(s.urlSet, it.Cover)
		rememberURL(s.urlSet, it.Shot)
		rememberURL(s.urlSet, it.Subtitle)
		rememberURL(s.urlSet, it.Link)
		for _, r := range it.Resources {
			rememberURL(s.urlSet, r.Link)
		}

		for _, a := range it.Actors {
			s.actorCounts[a]++
			actorSet[a] = struct{}{}
			s.actorIndex[a] = append(s.actorIndex[a], i)
		}
		for _, g := range it.Genres {
			s.genreCounts[g]++
			genreSet[g] = struct{}{}
			s.genreIndex[g] = append(s.genreIndex[g], i)
		}
		if it.Maker != "" {
			s.makerCounts[it.Maker]++
			makerSet[it.Maker] = struct{}{}
			s.makerIndex[it.Maker] = append(s.makerIndex[it.Maker], i)
		}
	}

	s.actors = setToSlice(actorSet)
	s.genres = setToSlice(genreSet)
	s.makers = setToSlice(makerSet)
	s.updatedAt = time.Now().UnixMilli()
	return nil
}

func buildHay(it *model.Item) string {
	var b strings.Builder
	b.Grow(len(it.Code) + len(it.Title) + len(it.TitleZh) + len(it.Maker) + 32)
	b.WriteString(it.Code)
	b.WriteByte(' ')
	b.WriteString(it.Title)
	b.WriteByte(' ')
	b.WriteString(it.TitleZh)
	b.WriteByte(' ')
	b.WriteString(it.Maker)
	for _, a := range it.Actors {
		b.WriteByte(' ')
		b.WriteString(a)
	}
	return strings.ToLower(b.String())
}

func rememberURL(set map[string]struct{}, u string) {
	u = strings.TrimSpace(u)
	if u == "" || strings.HasPrefix(u, "magnet:") {
		return
	}
	if strings.HasPrefix(u, "http://") || strings.HasPrefix(u, "https://") {
		set[u] = struct{}{}
	}
}

func setToSlice(set map[string]struct{}) []string {
	out := make([]string, 0, len(set))
	for k := range set {
		out = append(out, k)
	}
	return out
}

func (s *Store) Watch() {
	go func() {
		defer func() { recover() }()
		ticker := time.NewTicker(5 * time.Second)
		defer ticker.Stop()
		var lastMod time.Time
		for range ticker.C {
			info, err := os.Stat(s.filePath)
			if err != nil {
				continue
			}
			mod := info.ModTime()
			if !lastMod.IsZero() && mod.After(lastMod) {
				_ = s.load()
			}
			lastMod = mod
		}
	}()
}

func (s *Store) Count() int {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return len(s.items)
}

func (s *Store) Items() []model.Item {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]model.Item, len(s.items))
	copy(out, s.items)
	return out
}

func (s *Store) GetItem(code string) (model.Item, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	it, ok := s.byCode[strings.ToUpper(strings.TrimSpace(code))]
	if !ok {
		return model.Item{}, false
	}
	return *it, true
}

func (s *Store) HasProxyURL(u string) bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	_, ok := s.urlSet[u]
	return ok
}

func (s *Store) Query(offset, limit int, q, actor, maker, genre string) ([]model.Item, int) {
	s.mu.RLock()
	defer s.mu.RUnlock()

	if offset < 0 {
		offset = 0
	}
	if limit <= 0 {
		limit = 60
	}

	q = strings.ToLower(strings.TrimSpace(q))
	candidates, ok := s.candidates(actor, maker, genre)
	if !ok {
		return []model.Item{}, 0
	}

	if candidates == nil && q == "" {
		total := len(s.items)
		if offset >= total {
			return []model.Item{}, total
		}
		end := offset + limit
		if end > total {
			end = total
		}
		out := make([]model.Item, end-offset)
		copy(out, s.items[offset:end])
		return out, total
	}

	matched := 0
	out := make([]model.Item, 0, limit)
	visit := func(i int) {
		if q != "" && !strings.Contains(s.hay[i], q) {
			return
		}
		if matched >= offset && len(out) < limit {
			out = append(out, s.items[i])
		}
		matched++
	}

	if candidates != nil {
		for _, i := range candidates {
			visit(i)
		}
	} else {
		for i := range s.items {
			visit(i)
		}
	}
	return out, matched
}

// candidates 返回按条目原顺序的下标。nil 且 ok 表示不过滤；!ok 表示无匹配。
func (s *Store) candidates(actor, maker, genre string) ([]int, bool) {
	var lists [][]int
	if actor != "" {
		ids, ok := s.actorIndex[actor]
		if !ok {
			return nil, false
		}
		lists = append(lists, ids)
	}
	if maker != "" {
		ids, ok := s.makerIndex[maker]
		if !ok {
			return nil, false
		}
		lists = append(lists, ids)
	}
	if genre != "" {
		ids, ok := s.genreIndex[genre]
		if !ok {
			return nil, false
		}
		lists = append(lists, ids)
	}
	if len(lists) == 0 {
		return nil, true
	}
	smallestIdx := 0
	smallest := lists[0]
	for i, l := range lists[1:] {
		if len(l) < len(smallest) {
			smallest = l
			smallestIdx = i + 1
		}
	}
	if len(lists) == 1 {
		return smallest, true
	}
	sets := make([]map[int]struct{}, 0, len(lists)-1)
	for i, l := range lists {
		if i == smallestIdx {
			continue
		}
		m := make(map[int]struct{}, len(l))
		for _, id := range l {
			m[id] = struct{}{}
		}
		sets = append(sets, m)
	}
	out := make([]int, 0, len(smallest))
	for _, id := range smallest {
		ok := true
		for _, set := range sets {
			if _, hit := set[id]; !hit {
				ok = false
				break
			}
		}
		if ok {
			out = append(out, id)
		}
	}
	return out, true
}

func (s *Store) Meta() (actors, genres, makers []string, actorCounts, genreCounts, makerCounts map[string]int) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.actors, s.genres, s.makers, s.actorCounts, s.genreCounts, s.makerCounts
}

func (s *Store) UpdatedAt() int64 {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.updatedAt
}

func ResolveDataPath(p string) string {
	if filepath.IsAbs(p) {
		return p
	}
	exe, _ := os.Executable()
	base := filepath.Dir(exe)
	return filepath.Join(base, p)
}
