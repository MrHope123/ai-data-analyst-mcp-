# ai-data-analyst-mcp

A standalone MCP server that exposes CSV data analysis tools — query rows, summarize columns, group and aggregate data. Connect it from any MCP-compatible client: Claude Desktop, Cursor, Copilot, or AI Connect.

## Endpoints

| Endpoint | Method | What it does |
|---|---|---|
| `/api/upload` | POST | Upload a CSV. Send `{ filename, content }` as JSON with an `X-Session-Id` header. |
| `/api/mcp` | POST | MCP endpoint. The visitor's AI calls tools here using the same `X-Session-Id`. |

## Tools

| Tool | What it does |
|---|---|
| `get_columns` | Lists column names, inferred types and a 5-row sample |
| `query_data` | Filters rows by column value, returns up to 500 rows |
| `summarize_column` | count, sum, mean, min, max for a numeric column |
| `group_by` | Groups rows by a column, counts or aggregates — returns data ready for a chart |

## Run locally

You need Node.js 22 or later.

```bash
git clone https://github.com/MrHope123/ai-data-analyst-mcp.git
cd ai-data-analyst-mcp
npm install
npm start
```

The server runs on http://localhost:3001.

**Upload a CSV:**

```bash
curl -X POST http://localhost:3001/api/upload \
  -H "Content-Type: application/json" \
  -H "X-Session-Id: test-session" \
  -d '{"filename":"data.csv","content":"name,salary\nAlice,80000\nBob,90000"}'
```

**Then ask a question** using any MCP client pointed at `http://localhost:3001/api/mcp` with the same `X-Session-Id` header.

## Deploy to Railway

1. Push this repo to GitHub.
2. Create a new project on [railway.app](https://railway.app) and connect this repo.
3. Railway detects Node.js and runs `npm start` automatically.
4. Copy the Railway URL — it goes into the frontend's `app.js` as the `SERVER_URL`.

## Environment variables

| Variable | Default | What it does |
|---|---|---|
| `PORT` | `3001` | Port the server listens on |
| `ALLOWED_ORIGIN` | `*` | Restricts CORS to your frontend domain in production |

Set `ALLOWED_ORIGIN` to your GitHub Pages URL in Railway once the frontend is deployed.

## Used by

- [ai-data-analyst](https://github.com/MrHope123/ai-data-analyst) — the AI Connect frontend that uses this server
