// MCP tools the visitor's AI calls to analyse the uploaded CSV.
// Each tool is stateless in its definition; the session id comes from the request header.

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { getStore } from './csv.ts';

export function registerTools(server: McpServer, sessionId: string): void {
  // Returns the column names and a sample of the first five rows so the model knows the shape of the data.
  server.registerTool('get_columns', {
    title: 'Get columns',
    description: 'List the column names and their inferred types, with a sample of the first five rows.',
    inputSchema: {},
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, () => {
    const csv = getStore(sessionId);
    if (!csv) {
      return { content: [{ type: 'text', text: 'No CSV uploaded yet. Ask the visitor to upload a file first.' }] };
    }
    const sample = csv.rows.slice(0, 5);
    const types = inferTypes(csv.headers, csv.rows);
    return {
      content: [{
        type: 'text',
        text: JSON.stringify({ filename: csv.filename, columns: types, sample }),
      }],
    };
  });

  // Filters rows and returns them, optionally limited.
  server.registerTool('query_data', {
    title: 'Query data',
    description: 'Filter rows where a column matches a value, and return up to `limit` rows. '
      + 'Leave `column` and `value` out to return all rows. '
      + 'Use this to answer specific questions about the data.',
    inputSchema: {
      column: z.string().optional().describe('The column to filter on.'),
      value: z.string().optional().describe('The value to match (case-insensitive).'),
      limit: z.number().int().min(1).max(500).optional().describe('Maximum rows to return. Defaults to 100.'),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, ({ column, value, limit = 100 }) => {
    const csv = getStore(sessionId);
    if (!csv) {
      return { content: [{ type: 'text', text: 'No CSV uploaded yet.' }] };
    }
    let rows = csv.rows;
    if (column && value !== undefined) {
      const col = column.toLowerCase();
      const val = value.toLowerCase();
      rows = rows.filter((r) => {
        const key = Object.keys(r).find((k) => k.toLowerCase() === col);
        return key ? r[key].toLowerCase().includes(val) : false;
      });
    }
    return {
      content: [{
        type: 'text',
        text: JSON.stringify({ total: rows.length, rows: rows.slice(0, limit) }),
      }],
    };
  });

  // Computes basic statistics for a numeric column.
  server.registerTool('summarize_column', {
    title: 'Summarize column',
    description: 'Compute count, sum, mean, min and max for a numeric column. '
      + 'Use this to answer "what is the average", "what is the total", "what is the highest" questions.',
    inputSchema: {
      column: z.string().describe('The column to summarize.'),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, ({ column }) => {
    const csv = getStore(sessionId);
    if (!csv) {
      return { content: [{ type: 'text', text: 'No CSV uploaded yet.' }] };
    }
    const col = Object.keys(csv.rows[0] ?? {}).find((k) => k.toLowerCase() === column.toLowerCase());
    if (!col) {
      return { content: [{ type: 'text', text: `Column "${column}" not found. Available: ${csv.headers.join(', ')}` }] };
    }
    const numbers = csv.rows.map((r) => parseFloat(r[col])).filter((n) => !isNaN(n));
    if (numbers.length === 0) {
      return { content: [{ type: 'text', text: `Column "${col}" has no numeric values.` }] };
    }
    const sum = numbers.reduce((a, b) => a + b, 0);
    const mean = sum / numbers.length;
    const min = Math.min(...numbers);
    const max = Math.max(...numbers);
    return {
      content: [{
        type: 'text',
        text: JSON.stringify({ column: col, count: numbers.length, sum, mean, min, max }),
      }],
    };
  });

  // Groups rows by a column and optionally aggregates a numeric column.
  server.registerTool('group_by', {
    title: 'Group by',
    description: 'Group rows by a column and count them, or sum/average a numeric column per group. '
      + 'Use this for "how many per category", "total sales by region", "average score by department" questions. '
      + 'The result is suitable for a bar or pie chart.',
    inputSchema: {
      group_column: z.string().describe('The column to group by.'),
      value_column: z.string().optional().describe('A numeric column to aggregate. Leave out to count rows per group.'),
      aggregation: z.enum(['count', 'sum', 'mean']).optional().describe('How to aggregate. Defaults to count.'),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, ({ group_column, value_column, aggregation = 'count' }) => {
    const csv = getStore(sessionId);
    if (!csv) {
      return { content: [{ type: 'text', text: 'No CSV uploaded yet.' }] };
    }
    const gcol = Object.keys(csv.rows[0] ?? {}).find((k) => k.toLowerCase() === group_column.toLowerCase());
    if (!gcol) {
      return {
        content: [{
          type: 'text',
          text: `Column "${group_column}" not found. Available: ${csv.headers.join(', ')}`,
        }],
      };
    }
    const groups = new Map<string, number[]>();
    for (const row of csv.rows) {
      const key = row[gcol] ?? '';
      if (!groups.has(key)) {
        groups.set(key, []);
      }
      if (value_column) {
        const vcol = Object.keys(row).find((k) => k.toLowerCase() === value_column.toLowerCase());
        const n = vcol ? parseFloat(row[vcol]) : NaN;
        if (!isNaN(n)) {
          groups.get(key)!.push(n);
        }
      } else {
        groups.get(key)!.push(1);
      }
    }
    const result = Array.from(groups.entries()).map(([label, values]) => {
      let aggregate: number;
      if (aggregation === 'sum') {
        aggregate = values.reduce((a, b) => a + b, 0);
      } else if (aggregation === 'mean') {
        aggregate = values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
      } else {
        aggregate = values.length;
      }
      return { label, value: Math.round(aggregate * 100) / 100 };
    }).sort((a, b) => b.value - a.value);
    return {
      content: [{
        type: 'text',
        text: JSON.stringify({ group_by: gcol, aggregation, data: result }),
      }],
    };
  });
}

// Infer whether each column looks numeric, date-like or text.
function inferTypes(headers: string[], rows: Record<string, string>[]): Array<{ name: string; type: string }> {
  return headers.map((h) => {
    const values = rows.slice(0, 20).map((r) => r[h]).filter(Boolean);
    const numericCount = values.filter((v) => !isNaN(parseFloat(v))).length;
    const dateCount = values.filter((v) => !isNaN(Date.parse(v))).length;
    let type = 'text';
    if (numericCount > values.length * 0.8) {
      type = 'number';
    } else if (dateCount > values.length * 0.8) {
      type = 'date';
    }
    return { name: h, type };
  });
}
