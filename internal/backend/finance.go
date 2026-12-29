package backend

import "os"

// Finance is the person's investments: either 智投管家 Pro ("invest",
// https://invest.superleo.app/mcp) or the legacy "finance" MCP server in
// mcpServers.json. Both are gated by FeatureFinance and optional the same way:
// without either, there are no holdings and prices come from SuperLeo itself.

// InvestServer is the MCP server name for 智投管家 Pro (invest.superleo.app).
const InvestServer = "invest"

// FinanceServer is the legacy finance MCP server name in mcpServers.json.
const FinanceServer = "finance"

// FinanceServerName returns the active investments MCP server name ("invest"
// preferred over legacy "finance"), or "" when neither is configured and ready.
func FinanceServerName() string {
	sources := MCPConfigSources()
	if _, missing, _, found := findMCPServer(sources, InvestServer, os.LookupEnv); found && len(missing) == 0 {
		return InvestServer
	}
	if _, missing, _, found := findMCPServer(sources, FinanceServer, os.LookupEnv); found && len(missing) == 0 {
		return FinanceServer
	}
	return ""
}

// IsInvestServer reports whether investments are backed by 智投管家 Pro ("invest").
func IsInvestServer() bool {
	return FinanceServerName() == InvestServer
}

// FinanceConfigured reports whether either "invest" or legacy "finance" has an
// entry whose variables are all set.
func FinanceConfigured() bool {
	return FinanceServerName() != ""
}

// financeSection tells the model where money questions go when investments are
// connected.
func financeSection(configured bool) string {
	if !configured {
		return ""
	}
	if IsInvestServer() {
		return `

The person's investments live in 智投管家 Pro (tools mcp_invest_*): live portfolio holdings, multi-currency cash & brokerage/bank accounts, transactions, watchlist, price alerts, trading discipline & DCA plans, macro barometer, knowledge-graph news catalysts, and quant analytics. Holdings, trades, cash and plans are recorded there, never in noted. For "how is my portfolio", "what moved", "why did X drop" or a deep checkup, call mcp_invest_get_portfolio, mcp_invest_get_daily_summary, mcp_invest_get_advisor_brief, mcp_invest_lookup_quote, mcp_invest_get_asset_detail, mcp_invest_get_macro_context or mcp_invest_get_unified_context, and answer from the live numbers, market open/closed state, and evidence. Confirm financial writes (add_transaction, add_holding, rebalance_holding, update_cash) unless the user explicitly instructed them. It records and reports; it never moves money.`
	}
	return `

The person's investments live in finance (tools mcp_finance_*): holdings with every buy and sell, average cost and gain or loss at live prices, the monthly buying plan (定投) with its reminder, quotes for any symbol (stocks, funds, BTC, 黄金, A-shares by their code), and the news filed against each holding. Holdings, trades and plans are recorded there, never in noted: "bought 10 VOO at 520" is record_trade. For "how is my portfolio", "what moved", "why did X drop" read portfolio_summary or list_holdings, quote and news, and answer from the numbers and the reports with their dates and outlets. For "what is going on with X" or "what are people saying about X" read topics too: the stories about it with the viewpoints in them and how many outlets carry each. It records and reports; it never moves money.`
}
