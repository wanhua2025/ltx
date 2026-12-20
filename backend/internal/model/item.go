package model

type Item struct {
	Code        string            `json:"code"`
	Title       string            `json:"title"`
	TitleZh     string            `json:"title_zh"`
	Actors      []string          `json:"actors"`
	Date        string            `json:"date"`
	Maker       string            `json:"maker"`
	Cover       string            `json:"cover"`
	URL         string            `json:"url"`
	Score       float64           `json:"score"`
	Votes       int               `json:"votes"`
	Pending     bool              `json:"pending"`
	Shot        string            `json:"shot"`
	Missing     bool              `json:"missing"`
	Waiting     bool              `json:"waiting"`
	AddedAt     int64             `json:"added_at"`
	Director    string            `json:"director"`
	Genres      []string          `json:"genres"`
	GenreLabels map[string]string `json:"genre_labels,omitempty"`
	Subtitle    string            `json:"subtitle"`
	Link        string            `json:"link"`
	LinkPending bool              `json:"linkPending"`
	LinkType    string            `json:"linkType"`
	Resources   []Res             `json:"resources,omitempty"`
	RawScore    float64           `json:"rawScore"`
	Comments    int               `json:"comments"`
	People      int               `json:"people"`
	Likers      int               `json:"likers"`
	Lists       int               `json:"lists"`
	Size        int64             `json:"size"`
}

type Res struct {
	Link    string `json:"link"`
	Type    string `json:"type"`
	Size    int64  `json:"size"`
	AddedAt int64  `json:"added_at"`
}

type APIResponse struct {
	Total            int          `json:"total"`
	CatalogTotal     int          `json:"catalogTotal"`
	BaseTotal        int          `json:"baseTotal"`
	HasPending       bool         `json:"hasPending"`
	DetailsPending   int          `json:"detailsPending"`
	StatusCounts     StatusCounts `json:"statusCounts"`
	ActorCounts      [][]any      `json:"actorCounts"`
	GenreCounts      [][]any      `json:"genreCounts"`
	MakerCounts      [][]any      `json:"makerCounts"`
	TypeCounts       [][]any      `json:"typeCounts"`
	SubCount         int          `json:"subCount"`
	Actors           []string     `json:"actors"`
	ActorTotals      []int        `json:"actorTotals"`
	GenreTotals      []int        `json:"genreTotals"`
	UpdatedAt        int64        `json:"updated_at"`
	Nyaa             any          `json:"nyaa"`
	Avatars          any          `json:"avatars"`
	Genres           []string     `json:"genres"`
	Items            []Item       `json:"items"`
	Offset           int          `json:"offset"`
	Limit            int          `json:"limit"`
	MetadataIncluded bool         `json:"metadataIncluded"`
	Snapshot         any          `json:"snapshot"`
}

type StatusCounts struct {
	All  int `json:"all"`
	OK   int `json:"ok"`
	Pend int `json:"pending"`
}

type RootFile struct {
	FetchedAt string `json:"fetched_at"`
	Total     int    `json:"total"`
	Items     []Item `json:"items"`
}
