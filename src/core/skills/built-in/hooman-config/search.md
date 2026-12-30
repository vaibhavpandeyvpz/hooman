# Search configuration

`search.provider` must be `"brave"`, `"duckduckgo"`, `"exa"`, `"firecrawl"`, `"litellm"`, `"serper"`, or `"tavily"`.

```json
{
  "search": {
    "enabled": true,
    "provider": "duckduckgo",
    "brave": {
      "apiKey": "${secret:brave:api-key}"
    },
    "duckduckgo": {},
    "exa": {
      "apiKey": "${secret:exa:api-key}"
    },
    "firecrawl": {
      "apiKey": "${secret:firecrawl:api-key}"
    },
    "litellm": {
      "baseURL": "https://your-litellm-host",
      "apiKey": "${secret:litellm:api-key}",
      "tool": "perplexity-search"
    },
    "serper": {
      "apiKey": "${secret:serper:api-key}"
    },
    "tavily": {
      "apiKey": "${secret:tavily:api-key}"
    }
  }
}
```

Notes:

- The search tool calls DuckDuckGo by fetching the HTML results page (`https://html.duckduckgo.com/html/`) and parsing it with **cheerio**. No API key is required. `freshness` maps to `df`, `country` to `kl` when known, and `safe_search` to `kp`. `start_date`/`end_date` are not supported.
- The search tool calls Exa through the official **`exa-js`** SDK ([Exa search API](https://exa.ai/docs/reference/search-api-guide-for-coding-agents)).
- The search tool calls Firecrawl through **`@mendable/firecrawl-js`** ([Firecrawl search API](https://docs.firecrawl.dev/api-reference/endpoint/search)).
- The `litellm` provider calls a [LiteLLM](https://docs.litellm.ai/docs/search/) proxy's Perplexity-compatible `POST {baseURL}/v1/search/{tool}` endpoint using the virtual key as `apiKey`. It requires `baseURL`, `apiKey`, and `tool` (the `search_tool_name` registered on the proxy). The actual upstream search provider (perplexity, tavily, exa, brave, etc.) is chosen by the proxy config, so the agent stores only the proxy key.
- Defaults: `enabled: true`, `provider: "duckduckgo"`, all provider API keys unset.
