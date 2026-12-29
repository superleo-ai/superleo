package app

import (
	"fmt"
	"math"
	"net/http"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/liliang-cn/superleo/internal/backend"
)

const investWebURL = "https://invest.superleo.app/"

// Finance: the person's investments, backed either by 智投管家 Pro ("invest",
// https://invest.superleo.app/mcp) or by the legacy "finance" MCP server.
// NotedHoldings, Quotes, FinanceNews and FinanceTopics adapt invest's schema
// into SuperLeo's Finance view & iOS holdings contract transparently.

func (a *App) financeHoldings() (any, error) {
	switch backend.FinanceServerName() {
	case backend.InvestServer:
		return a.investHoldings()
	case backend.FinanceServer:
		return a.mcpRead(backend.FinanceServer, "list_holdings", map[string]any{})
	default:
		return nil, &callError{http.StatusServiceUnavailable, "finance is not configured"}
	}
}

func (a *App) investHoldings() (any, error) {
	var (
		portOut any
		portErr error
		sumOut  any
		discOut any
		wg      sync.WaitGroup
	)
	wg.Add(3)
	go func() {
		defer wg.Done()
		portOut, portErr = a.mcpRead(backend.InvestServer, "get_portfolio", map[string]any{})
	}()
	go func() {
		defer wg.Done()
		sumOut, _ = a.mcpRead(backend.InvestServer, "get_daily_summary", map[string]any{})
	}()
	go func() {
		defer wg.Done()
		discOut, _ = a.mcpRead(backend.InvestServer, "get_discipline", map[string]any{})
	}()
	wg.Wait()

	if portErr != nil {
		return nil, portErr
	}
	port, _ := portOut.(map[string]any)
	sum, _ := sumOut.(map[string]any)
	disc, _ := discOut.(map[string]any)
	return adaptInvestHoldings(port, sum, disc), nil
}

// FinanceNews is the latest reports about one symbol, or about every holding
// when symbol is empty, newest first.
func (a *App) FinanceNews(symbol string, limit int) (any, error) {
	switch backend.FinanceServerName() {
	case backend.InvestServer:
		return a.investNews(symbol, limit)
	case backend.FinanceServer:
		args := map[string]any{}
		if symbol != "" {
			args["symbol"] = symbol
		}
		if limit > 0 {
			args["limit"] = limit
		}
		return a.mcpRead(backend.FinanceServer, "news", args)
	default:
		return nil, &callError{http.StatusServiceUnavailable, "finance is not configured"}
	}
}

func (a *App) investNews(symbol string, limit int) (any, error) {
	if limit <= 0 {
		limit = 14
	}
	sym := strings.TrimSpace(symbol)
	if sym != "" {
		out, err := a.mcpRead(backend.InvestServer, "get_asset_detail", map[string]any{"asset": sym})
		if err != nil {
			return nil, err
		}
		detail, _ := out.(map[string]any)
		return adaptInvestAssetNews(sym, detail, limit), nil
	}
	out, err := a.mcpRead(backend.InvestServer, "get_daily_summary", map[string]any{})
	if err != nil {
		return nil, err
	}
	sum, _ := out.(map[string]any)
	return adaptInvestSummaryNews(sum, limit), nil
}

// FinanceTopics is what is being said about one holding now.
func (a *App) FinanceTopics(symbol, since string, limit int) (any, error) {
	switch backend.FinanceServerName() {
	case backend.InvestServer:
		return a.investTopics(symbol, limit)
	case backend.FinanceServer:
		args := map[string]any{"symbol": symbol}
		if since != "" {
			args["since"] = since
		}
		if limit > 0 {
			args["limit"] = limit
		}
		return a.mcpRead(backend.FinanceServer, "topics", args)
	default:
		return nil, &callError{http.StatusServiceUnavailable, "finance is not configured"}
	}
}

func (a *App) investTopics(symbol string, limit int) (any, error) {
	sym := strings.TrimSpace(symbol)
	if sym == "" {
		return map[string]any{"topics": []map[string]any{}}, nil
	}
	if limit <= 0 {
		limit = 3
	}
	out, err := a.mcpRead(backend.InvestServer, "get_asset_detail", map[string]any{"asset": sym})
	if err != nil {
		return nil, err
	}
	detail, _ := out.(map[string]any)
	return adaptInvestTopics(sym, detail, limit), nil
}

// investQuoteFallback fills any missing symbols from Quotes() using invest's
// lookup_quote (useful for custom assets such as GOLD_G).
func (a *App) investQuoteFallback(missing []string) map[string]backend.Quote {
	if len(missing) == 0 || !backend.IsInvestServer() {
		return nil
	}
	var (
		mu  sync.Mutex
		out = make(map[string]backend.Quote)
		wg  sync.WaitGroup
	)
	for _, sym := range missing {
		wg.Add(1)
		go func(sym string) {
			defer wg.Done()
			res, err := a.mcpRead(backend.InvestServer, "lookup_quote", map[string]any{"asset": sym})
			if err != nil {
				return
			}
			m, _ := res.(map[string]any)
			price := floatField(m, "price")
			if price <= 0 {
				return
			}
			q := backend.Quote{
				Symbol:        sym,
				Currency:      stringField(m, "currency"),
				Price:         price,
				Change:        floatField(m, "extended_change"),
				ChangePercent: floatField(m, "extended_change_pct"),
			}
			mu.Lock()
			out[sym] = q
			mu.Unlock()
		}(sym)
	}
	wg.Wait()
	return out
}

// ── invest → SuperLeo Finance adapters ──────────────────────────────────

func adaptInvestHoldings(port, sum, disc map[string]any) map[string]any {
	priceTime := parseInvestTimestamp(nestedString(sum, "quote_sync", "last_sync_at"))
	if priceTime == "" {
		priceTime = parseInvestTimestamp(stringField(sum, "generated_at"))
	}

	// Daily change per asset (only during open market sessions, respecting market_closed).
	todayMap, _ := sum["today"].(map[string]any)
	marketClosed, _ := todayMap["market_closed"].(bool)
	dailyPnlCny := map[string]float64{}
	if !marketClosed {
		for _, raw := range sliceField(todayMap, "movers") {
			m, _ := raw.(map[string]any)
			if code := stringField(m, "asset"); code != "" {
				dailyPnlCny[code] = floatField(m, "daily_pnl")
			}
		}
	}

	// DCA / tranche plans indexed by asset code.
	dcaMap, _ := disc["dca"].(map[string]any)
	plansByAsset := map[string]map[string]any{}
	dcaRawItems := sliceField(dcaMap, "items")
	for _, raw := range dcaRawItems {
		p, _ := raw.(map[string]any)
		if code := stringField(p, "code"); code != "" {
			plansByAsset[code] = p
		}
	}

	rawHoldings := sliceField(port, "holdings")
	items := make([]map[string]any, 0, len(rawHoldings)+len(dcaRawItems))
	seen := map[string]bool{}

	for _, raw := range rawHoldings {
		h, _ := raw.(map[string]any)
		code := stringField(h, "asset")
		if code == "" {
			continue
		}
		seen[code] = true
		cur := stringField(h, "currency")
		if cur == "" {
			cur = "USD"
		}
		name := stringField(h, "name")
		if name == "" {
			name = code
		}
		shares := floatField(h, "shares")
		costPrice := floatField(h, "cost_price")
		curPrice := floatField(h, "current_price")
		fxRate := floatField(h, "fx_rate")
		mvCny := floatField(h, "market_value")
		pnlCny := floatField(h, "pnl")
		pnlPct := floatField(h, "pnl_pct")

		// get_portfolio reports market_value & pnl in base_currency (CNY),
		// while cost_price & current_price are in the holding's native currency.
		costNative := shares * costPrice
		mvNative := shares * curPrice
		if mvNative == 0 && mvCny > 0 && fxRate > 0 {
			mvNative = mvCny / fxRate
		}
		unrealNative := mvNative - costNative
		if costNative == 0 && fxRate > 0 && pnlCny != 0 {
			unrealNative = pnlCny / fxRate
		}
		unrealFrac := pnlPct / 100.0
		if unrealFrac == 0 && costNative > 0 {
			unrealFrac = unrealNative / costNative
		}

		dayNative := 0.0
		if dp := dailyPnlCny[code]; dp != 0 {
			if fxRate > 0 {
				dayNative = dp / fxRate
			} else {
				dayNative = dp
			}
		}

		notesParts := []string{}
		for _, an := range stringSliceField(h, "account_names") {
			if an != "" {
				notesParts = append(notesParts, an)
			}
		}
		if ind := stringField(h, "industry"); ind != "" {
			notesParts = append(notesParts, ind)
		}

		item := map[string]any{
			"id":          code,
			"name":        name,
			"symbol":      code,
			"quoteSymbol": investQuoteSymbol(code),
			"currency":    cur,
			"notes":       strings.Join(notesParts, " · "),
			"price":       moneyObj(curPrice, cur),
			"priceTime":   priceTime,
			"dayChange":   moneyObj(round2(dayNative), cur),
			"position": map[string]any{
				"shares":            shares,
				"avgCost":           moneyObj(costPrice, cur),
				"costBasis":         moneyObj(round2(costNative), cur),
				"marketValue":       moneyObj(round2(mvNative), cur),
				"unrealizedPnl":     moneyObj(round2(unrealNative), cur),
				"unrealizedPercent": unrealFrac,
				"realizedPnl":       moneyObj(0, cur),
				"hasPrice":          curPrice > 0,
			},
		}
		if dp, ok := plansByAsset[code]; ok {
			item["plan"] = adaptInvestPlan(dp, cur)
		}
		items = append(items, item)
	}

	// Include active DCA/tranche plans for currently unheld targets (e.g. GOLD_G)
	// with shares=0 so PlansCard displays them without inflating held positions.
	for _, raw := range dcaRawItems {
		dp, _ := raw.(map[string]any)
		code := stringField(dp, "code")
		if code == "" || seen[code] {
			continue
		}
		enabled, _ := dp["enabled"].(bool)
		if !enabled {
			continue
		}
		cur := stringField(dp, "currency")
		if cur == "" {
			cur = "CNY"
		}
		name := stringField(dp, "name")
		if name == "" {
			name = code
		}
		curPrice := floatField(dp, "current_price")
		items = append(items, map[string]any{
			"id":          code,
			"name":        name,
			"symbol":      code,
			"quoteSymbol": investQuoteSymbol(code),
			"currency":    cur,
			"notes":       stringField(dp, "note"),
			"price":       moneyObj(curPrice, cur),
			"priceTime":   priceTime,
			"position": map[string]any{
				"shares":   0.0,
				"hasPrice": curPrice > 0,
			},
			"plan": adaptInvestPlan(dp, cur),
		})
	}

	out := map[string]any{
		"source":    "invest",
		"sourceUrl": investWebURL,
		"items":     items,
	}
	if nw, ok := port["net_worth"].(map[string]any); ok {
		out["netWorth"] = nw
	}
	if cb := sliceField(port, "cash_balances"); len(cb) > 0 {
		out["cashBalances"] = cb
	}
	if alerts := stringSliceField(todayMap, "discipline_alerts"); len(alerts) > 0 {
		out["disciplineAlerts"] = alerts
	}
	if macro, ok := sum["macro"].(map[string]any); ok {
		out["macro"] = macro
	}
	out["marketClosed"] = marketClosed
	return out
}

func adaptInvestPlan(dp map[string]any, fallbackCur string) map[string]any {
	enabled, _ := dp["enabled"].(bool)
	cur := stringField(dp, "currency")
	if cur == "" {
		cur = fallbackCur
	}
	amt := floatField(dp, "active_step_amount")
	if amt <= 0 {
		amt = floatField(dp, "amount")
	}
	done, _ := dp["executed_this_cycle"].(bool)
	day := int(floatField(dp, "schedule_day"))
	completed := int(floatField(dp, "completed_tranches"))
	nextRaw := stringField(dp, "cooldown_unlock_date")
	if nextRaw == "" {
		nextRaw = stringField(dp, "next_due_date")
	}
	plan := map[string]any{
		"active":        enabled,
		"amount":        moneyObj(amt, cur),
		"day":           day,
		"doneThisMonth": done,
		"streakMonths":  completed,
		"label":         stringField(dp, "status_label"),
		"trigger":       stringField(dp, "active_step_trigger"),
	}
	if iso := parseInvestDate(nextRaw); iso != "" {
		plan["nextTime"] = iso
	}
	return plan
}

func adaptInvestSummaryNews(sum map[string]any, limit int) map[string]any {
	type bucket struct {
		title     string
		outlet    string
		published string
		syms      []string
		seenSym   map[string]bool
	}
	order := []string{}
	byTitle := map[string]*bucket{}

	ingest := func(sectionKey string) {
		sec, _ := sum[sectionKey].(map[string]any)
		pub := parseInvestDate(stringField(sec, "date"))
		for _, raw := range sliceField(sec, "news") {
			n, _ := raw.(map[string]any)
			title := strings.TrimSpace(stringField(n, "title"))
			if title == "" {
				continue
			}
			b := byTitle[title]
			if b == nil {
				dir := stringField(n, "direction")
				outlet := "智投管家"
				if dir != "" {
					outlet = "智投管家 · " + dir
				}
				b = &bucket{title: title, outlet: outlet, published: pub, seenSym: map[string]bool{}}
				byTitle[title] = b
				order = append(order, title)
			}
			if sym := stringField(n, "asset"); sym != "" && !b.seenSym[sym] {
				b.seenSym[sym] = true
				b.syms = append(b.syms, sym)
			}
		}
	}
	ingest("today")
	ingest("yesterday")

	items := make([]map[string]any, 0, min(len(order), limit))
	for _, title := range order {
		if len(items) >= limit {
			break
		}
		b := byTitle[title]
		sort.Strings(b.syms)
		items = append(items, map[string]any{
			"title":     b.title,
			"url":       investWebURL,
			"outlet":    b.outlet,
			"published": b.published,
			"symbols":   b.syms,
		})
	}
	return map[string]any{"items": items}
}

func adaptInvestAssetNews(symbol string, detail map[string]any, limit int) map[string]any {
	ni, _ := detail["news_impact"].(map[string]any)
	impacts := sliceField(ni, "news_impacts")
	items := make([]map[string]any, 0, min(len(impacts), limit))
	seen := map[string]bool{}
	for _, raw := range impacts {
		if len(items) >= limit {
			break
		}
		n, _ := raw.(map[string]any)
		title := strings.TrimSpace(stringField(n, "title"))
		if title == "" || seen[title] {
			continue
		}
		seen[title] = true
		parts := []string{}
		if dir := stringField(n, "direction"); dir != "" {
			parts = append(parts, dir)
		}
		if path := stringField(n, "propagation_path"); path != "" {
			parts = append(parts, path)
		}
		outlet := "智投管家"
		if len(parts) > 0 {
			outlet = strings.Join(parts, " · ")
		}
		items = append(items, map[string]any{
			"title":     title,
			"url":       investWebURL,
			"outlet":    outlet,
			"published": parseInvestIntDate(n["date"]),
			"symbols":   []string{symbol},
		})
	}
	return map[string]any{"items": items}
}

func adaptInvestTopics(symbol string, detail map[string]any, limit int) map[string]any {
	topics := make([]map[string]any, 0, limit)

	// Lead topic: multi-factor forecast & news sentiment verdict from 智投管家 Pro.
	if fc, ok := detail["forecast"].(map[string]any); ok {
		outlook := stringField(fc, "outlook")
		conf := floatField(fc, "confidence_pct")
		lo := floatField(fc, "expected_5d_low_pct")
		hi := floatField(fc, "expected_5d_high_pct")
		ni, _ := detail["news_impact"].(map[string]any)
		verdict := stringField(ni, "sentiment_verdict")
		relCount := int(floatField(ni, "related_news_count"))
		if outlook != "" || verdict != "" {
			title := strings.TrimSpace(strings.Join(nonEmpty(outlook, verdict), " · "))
			summary := fmt.Sprintf("5日预期区间 %.2f%% ~ %.2f%%（置信度 %.0f%%），关联图谱催化 %d 条。", lo, hi, conf, relCount)
			topics = append(topics, map[string]any{
				"id":      "forecast-" + symbol,
				"title":   title,
				"summary": summary,
				"updated": parseInvestIntDate(ni["as_of_date"]),
				"outlets": []string{"智投管家 Pro"},
			})
		}
	}

	ni, _ := detail["news_impact"].(map[string]any)
	for _, raw := range sliceField(ni, "news_impacts") {
		if len(topics) >= limit {
			break
		}
		n, _ := raw.(map[string]any)
		title := strings.TrimSpace(stringField(n, "title"))
		if title == "" {
			continue
		}
		dir := stringField(n, "direction")
		path := stringField(n, "propagation_path")
		impact := floatField(n, "impact_score")
		id := stringField(n, "news_id")
		if id == "" {
			id = fmt.Sprintf("ni-%d", len(topics))
		}
		topics = append(topics, map[string]any{
			"id":      id,
			"title":   title,
			"summary": fmt.Sprintf("%s（影响分 %.2f · %s）", dir, impact, path),
			"updated": parseInvestIntDate(n["date"]),
			"outlets": nonEmpty("智投管家", dir),
		})
	}
	return map[string]any{"topics": topics}
}

func investQuoteSymbol(code string) string {
	switch strings.ToUpper(strings.TrimSpace(code)) {
	case "GOLD_G":
		return "GC=F"
	default:
		return code
	}
}

func moneyObj(amount float64, currency string) map[string]any {
	return map[string]any{"amount": amount, "currency": currency}
}

func round2(v float64) float64 {
	return math.Round(v*100) / 100
}

func parseInvestTimestamp(s string) string {
	s = strings.TrimSpace(s)
	if s == "" {
		return ""
	}
	if t, err := time.Parse(time.RFC3339, s); err == nil {
		return t.Format(time.RFC3339)
	}
	loc, err := time.LoadLocation("Asia/Shanghai")
	if err != nil {
		loc = time.FixedZone("CST", 8*3600)
	}
	if t, err := time.ParseInLocation("2006-01-02 15:04:05", s, loc); err == nil {
		return t.Format(time.RFC3339)
	}
	return parseInvestDate(s)
}

func parseInvestDate(s string) string {
	s = strings.TrimSpace(s)
	if len(s) >= 10 {
		// Find YYYY-MM-DD anywhere (handles "解锁 2027-01-27" as well as "2026-12-29").
		for i := 0; i+10 <= len(s); i++ {
			sub := s[i : i+10]
			if sub[4] == '-' && sub[7] == '-' {
				if t, err := time.Parse("2006-01-02", sub); err == nil {
					return t.Format("2006-01-02T00:00:00+08:00")
				}
			}
		}
	}
	return ""
}

func parseInvestIntDate(v any) string {
	n := int(asFloat(v))
	if n >= 19000101 && n <= 29991231 {
		y, m, d := n/10000, (n/100)%100, n%100
		return fmt.Sprintf("%04d-%02d-%02dT00:00:00+08:00", y, m, d)
	}
	if s, ok := v.(string); ok {
		return parseInvestDate(s)
	}
	return ""
}

func stringField(m map[string]any, key string) string {
	if m == nil {
		return ""
	}
	s, _ := m[key].(string)
	return strings.TrimSpace(s)
}

func nestedString(m map[string]any, keys ...string) string {
	cur := m
	for i, k := range keys {
		if cur == nil {
			return ""
		}
		if i == len(keys)-1 {
			return stringField(cur, k)
		}
		cur, _ = cur[k].(map[string]any)
	}
	return ""
}

func floatField(m map[string]any, key string) float64 {
	if m == nil {
		return 0
	}
	return asFloat(m[key])
}

func asFloat(v any) float64 {
	switch n := v.(type) {
	case float64:
		if math.IsNaN(n) || math.IsInf(n, 0) {
			return 0
		}
		return n
	case float32:
		return float64(n)
	case int:
		return float64(n)
	case int64:
		return float64(n)
	default:
		return 0
	}
}

func sliceField(m map[string]any, key string) []any {
	if m == nil {
		return nil
	}
	s, _ := m[key].([]any)
	return s
}

func stringSliceField(m map[string]any, key string) []string {
	raw := sliceField(m, key)
	if len(raw) == 0 {
		return nil
	}
	out := make([]string, 0, len(raw))
	for _, v := range raw {
		if s, ok := v.(string); ok && strings.TrimSpace(s) != "" {
			out = append(out, strings.TrimSpace(s))
		}
	}
	return out
}

func nonEmpty(ss ...string) []string {
	out := make([]string, 0, len(ss))
	for _, s := range ss {
		if s = strings.TrimSpace(s); s != "" {
			out = append(out, s)
		}
	}
	return out
}
