// HTTP server: serves the MCP endpoint and the CSV upload endpoint.
// Each request carries a session id in the X-Session-Id header so each visitor's data stays separate.

import { createServer, IncomingMessage, ServerResponse } from 'node:http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { saveCsv } from './csv.ts';
import { registerTools } from './tools.ts';

const PORT = parseInt(process.env.PORT ?? '3001', 10);
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN ?? '*';

// 16 MB cap on uploaded CSVs.
const MAX_UPLOAD_BYTES = 16 * 1024 * 1024;

function setCors(response: ServerResponse): void {
  response.setHeader('Access-Control-Allow-Origin', ALLOWED_ORIGIN);
  response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  response.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Session-Id, mcp-session-id, last-event-id, Mcp-Method, Mcp-Protocol-Version');
  response.setHeader('Access-Control-Expose-Headers', 'mcp-session-id');
}

function readBody(request: IncomingMessage, maxBytes: number): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = '';
    let size = 0;
    request.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Payload too large.'));
        return;
      }
      body += chunk.toString();
    });
    request.on('end', () => resolve(body));
    request.on('error', reject);
  });
}

function sessionId(request: IncomingMessage): string {
  const id = request.headers['x-session-id'];
  // Fall back to a fixed id when the header is missing, so a single visitor still works.
  return (Array.isArray(id) ? id[0] : id) ?? 'default';
}

async function handleUpload(request: IncomingMessage, response: ServerResponse): Promise<void> {
  if (request.method === 'OPTIONS') {
    setCors(response);
    response.writeHead(204).end();
    return;
  }
  if (request.method !== 'POST') {
    setCors(response);
    response.writeHead(405, { Allow: 'POST' }).end();
    return;
  }
  setCors(response);
  let body: string;
  try {
    body = await readBody(request, MAX_UPLOAD_BYTES);
  } catch {
    response.writeHead(413, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'File too large. Keep it under 16 MB.' }));
    return;
  }
  let parsed: { filename: string; content: string };
  try {
    parsed = JSON.parse(body) as { filename: string; content: string };
  } catch {
    response.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'Expected JSON with filename and content.' }));
    return;
  }
  try {
    const result = saveCsv(sessionId(request), parsed.filename, parsed.content);
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(result));
  } catch (err) {
    response.writeHead(422, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
  }
}

async function handleMcp(request: IncomingMessage, response: ServerResponse): Promise<void> {
  if (request.method === 'OPTIONS') {
    setCors(response);
    response.writeHead(204).end();
    return;
  }
  setCors(response);
  const sid = sessionId(request);
  const server = new McpServer({ name: 'ai-data-analyst-mcp', version: '0.1.0' });
  registerTools(server, sid);
  // sessionIdGenerator: undefined = stateless mode; each POST is a self-contained request.
  // This avoids session routing issues when the client and server are on different origins.
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  response.on('close', () => void server.close());
  await server.connect(transport);
  await transport.handleRequest(request, response);
}

const httpServer = createServer((request, response) => {
  const url = request.url ?? '/';
  if (url.startsWith('/api/upload')) {
    handleUpload(request, response).catch((err) => {
      response.writeHead(500).end(String(err));
    });
  } else if (url.startsWith('/api/mcp')) {
    handleMcp(request, response).catch((err) => {
      response.writeHead(500).end(String(err));
    });
  } else {
    response.writeHead(404).end();
  }
});

httpServer.listen(PORT, () => {
  console.log(`AI Data Analyst MCP server running on http://localhost:${PORT}`);
  console.log(`  Upload endpoint: http://localhost:${PORT}/api/upload`);
  console.log(`  MCP endpoint:    http://localhost:${PORT}/api/mcp`);
});
