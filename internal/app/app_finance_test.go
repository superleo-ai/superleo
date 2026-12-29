package app

import (
	"math"
	"os"
	"path/filepath"
	"testing"

	"github.com/liliang-cn/superleo/internal/backend"
)

func TestAdaptInvestHoldingsConvertsNativeCurrencyAndPlans(t *testing.T) {
	port := map[string]any{
		"base_currency": "CNY",
		"holdings": []any{
			map[string]any{
				"asset":         "GOOGL",
				"name":          "Alphabet Inc.",
				"industry":      "Internet Content & Information",
				"currency":      "USD",
				"fx_rate":       6.6608,
				"shares":        30.0,
				"cost_price":    283.11,
				"current_price": 290.16,
				"market_value":  57980.93, // CNY in invest get_portfolio
				"pnl":           1408.76,  // CNY
				"pnl_pct":       2.49,
				"account_names": []any{"招商永隆银行"},
			},
		},
		"net_worth": map[string]any{
			"total_assets_cny":    763618.99,
			"holdings_value_cny":  403390.30,
			"investable_cash_cny": 279148.13,
			"reserve_cash_cny":    81080.56,
		},
	}
	sum := map[string]any{
		"quote_sync": map[string]any{"last_sync_at": "2026-12-29 20:13:12"},
		"today": map[string]any{
			"market_closed":     true,
			"discipline_alerts": []any{"OKLO 触及止损线"},
			"movers": []any{
				map[string]any{"asset": "GOOGL", "daily_pnl": -500.0},
			},
		},
	}
	disc := map[string]any{
		"dca": map[string]any{
			"items": []any{
				map[string]any{
					"code":                 "GOLD_G",
					"name":                 "黄金（克）",
					"currency":             "CNY",
					"enabled":              true,
					"active_step_amount":   23040.0,
					"current_price":        771.41,
					"cooldown_unlock_date": "2027-01-27",
					"status_label":         "冷静期锁至 2027-01-27",
					"note":                 "三档阶梯建仓",
				},
			},
		},
	}

	got := adaptInvestHoldings(port, sum, disc)
	if got["source"] != "invest" {
		t.Fatalf("source = %v, want invest", got["source"])
	}
	items, _ := got["items"].([]map[string]any)
	if len(items) != 2 {
		t.Fatalf("items len = %d, want 2 (1 holding + 1 unheld DCA plan)", len(items))
	}

	goog := items[0]
	if goog["symbol"] != "GOOGL" || goog["currency"] != "USD" {
		t.Fatalf("unexpected holding header: %+v", goog)
	}
	if goog["priceTime"] != "2026-12-29T20:13:12+08:00" {
		t.Fatalf("priceTime = %v", goog["priceTime"])
	}
	pos, _ := goog["position"].(map[string]any)
	mv, _ := pos["marketValue"].(map[string]any)
	// Must be native USD (30 * 290.16 = 8704.80), NOT CNY (57980.93).
	if math.Abs(asFloat(mv["amount"])-8704.80) > 0.02 {
		t.Fatalf("marketValue = %v, want 8704.80 USD", mv["amount"])
	}
	if math.Abs(asFloat(pos["unrealizedPercent"])-0.0249) > 1e-6 {
		t.Fatalf("unrealizedPercent = %v, want 0.0249", pos["unrealizedPercent"])
	}
	// Market is closed, so today's dayChange must remain 0.
	dc, _ := goog["dayChange"].(map[string]any)
	if asFloat(dc["amount"]) != 0 {
		t.Fatalf("dayChange on closed market = %v, want 0", dc["amount"])
	}

	gold := items[1]
	if gold["symbol"] != "GOLD_G" || gold["quoteSymbol"] != "GC=F" {
		t.Fatalf("unexpected DCA-only item: %+v", gold)
	}
	goldPos, _ := gold["position"].(map[string]any)
	if asFloat(goldPos["shares"]) != 0 {
		t.Fatalf("unheld DCA shares = %v, want 0", goldPos["shares"])
	}
	goldPlan, _ := gold["plan"].(map[string]any)
	if active, _ := goldPlan["active"].(bool); !active {
		t.Fatalf("expected active plan on GOLD_G: %+v", goldPlan)
	}
}

func TestAdaptInvestNewsAndTopics(t *testing.T) {
	sum := map[string]any{
		"today": map[string]any{
			"date": "2026-12-29",
			"news": []any{
				map[string]any{"title": "对华芯片法案生效", "asset": "NVDA", "direction": "利空"},
				map[string]any{"title": "对华芯片法案生效", "asset": "INTC", "direction": "利空"},
			},
		},
	}
	newsOut := adaptInvestSummaryNews(sum, 10)
	nitems, _ := newsOut["items"].([]map[string]any)
	if len(nitems) != 1 {
		t.Fatalf("expected deduplicated news count 1, got %d", len(nitems))
	}
	syms, _ := nitems[0]["symbols"].([]string)
	if len(syms) != 2 || syms[0] != "INTC" || syms[1] != "NVDA" {
		t.Fatalf("unexpected merged symbols: %v", syms)
	}

	detail := map[string]any{
		"forecast": map[string]any{
			"outlook":              "震荡观望",
			"confidence_pct":       85.0,
			"expected_5d_low_pct":  -2.88,
			"expected_5d_high_pct": 1.96,
		},
		"news_impact": map[string]any{
			"as_of_date":         20261229.0,
			"related_news_count": 53.0,
			"sentiment_verdict":  "显著利空",
			"news_impacts": []any{
				map[string]any{
					"news_id":          "macro_1",
					"title":            "稀土反制预期升温",
					"direction":        "利空",
					"impact_score":     -0.41,
					"propagation_path": "直接关联",
					"date":             20261228.0,
				},
			},
		},
	}
	topicsOut := adaptInvestTopics("VOO", detail, 3)
	topics, _ := topicsOut["topics"].([]map[string]any)
	if len(topics) != 2 {
		t.Fatalf("expected 2 topics (forecast + impact), got %d", len(topics))
	}
}

func TestLiveInvestFinance(t *testing.T) {
	if os.Getenv("SUPERLEO_INVEST_LIVE") != "1" {
		t.Skip("set SUPERLEO_INVEST_LIVE=1 to verify live invest.superleo.app MCP integration")
	}
	realHome := os.Getenv("REAL_HOME")
	if realHome == "" {
		t.Skip("set REAL_HOME to user's real home directory")
	}
	t.Setenv("SUPERLEO_HOME", filepath.Join(realHome, ".superleo"))
	backend.ApplyFeatures(&backend.Settings{FeaturesOn: []string{backend.FeatureFinance}})
	if !backend.IsInvestServer() {
		t.Fatalf("expected FinanceServerName=invest, got %q", backend.FinanceServerName())
	}
	a := NewApp()
	h, err := a.NotedHoldings()
	if err != nil {
		t.Fatalf("NotedHoldings: %v", err)
	}
	hm, _ := h.(map[string]any)
	items, _ := hm["items"].([]map[string]any)
	if hm["source"] != "invest" || len(items) == 0 {
		t.Fatalf("unexpected holdings response: source=%v len=%d", hm["source"], len(items))
	}
	t.Logf("NotedHoldings OK: source=%v items=%d netWorth=%v alerts=%v", hm["source"], len(items), hm["netWorth"], hm["disciplineAlerts"])
	for _, it := range items {
		pos, _ := it["position"].(map[string]any)
		t.Logf("  %v (%v) shares=%v mv=%v priceTime=%v", it["symbol"], it["currency"], pos["shares"], pos["marketValue"], it["priceTime"])
	}

	news, err := a.FinanceNews("", 3)
	if err != nil {
		t.Fatalf("FinanceNews: %v", err)
	}
	t.Logf("FinanceNews OK: %+v", news)

	topics, err := a.FinanceTopics("VOO", "7d", 2)
	if err != nil {
		t.Fatalf("FinanceTopics: %v", err)
	}
	t.Logf("FinanceTopics OK: %+v", topics)
}
