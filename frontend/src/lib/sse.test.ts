import assert from "node:assert/strict";
import test from "node:test";
import { parseSSEStream } from "./sse.ts";

function streamFromChunks(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
}

test("parseSSEStream parses CRLF (\\r\\n\\r\\n) events from sse-starlette", async () => {
  const events: Array<{ name: string; data: Record<string, unknown> }> = [];
  const body = streamFromChunks([
    'event: session\r\ndata: {"session_id": "abc-123"}\r\n\r\n',
    'event: done\r\ndata: {"status": "success", "latency_ms": 42}\r\n\r\n',
  ]);

  await parseSSEStream(body, (name, data) => events.push({ name, data }));

  assert.equal(events.length, 2);
  assert.deepEqual(events[0], { name: "session", data: { session_id: "abc-123" } });
  assert.deepEqual(events[1], {
    name: "done",
    data: { status: "success", latency_ms: 42 },
  });
});

test("parseSSEStream parses LF (\\n\\n) events", async () => {
  const events: Array<{ name: string; data: Record<string, unknown> }> = [];
  const body = streamFromChunks([
    'event: plan\ndata: {"selected_agents": ["delivery_analyst"]}\n\n',
  ]);

  await parseSSEStream(body, (name, data) => events.push({ name, data }));

  assert.equal(events.length, 1);
  assert.deepEqual(events[0], {
    name: "plan",
    data: { selected_agents: ["delivery_analyst"] },
  });
});

test("parseSSEStream parses multiple events in a single chunk", async () => {
  const events: Array<{ name: string; data: Record<string, unknown> }> = [];
  const singleChunk =
    'event: session\r\ndata: {"session_id": "s1"}\r\n\r\n' +
    'event: status\r\ndata: {"step": "coordinator"}\r\n\r\n' +
    'event: done\r\ndata: {"status": "success"}\r\n\r\n';

  await parseSSEStream(streamFromChunks([singleChunk]), (name, data) =>
    events.push({ name, data })
  );

  assert.equal(events.length, 3);
  assert.deepEqual(
    events.map((e) => e.name),
    ["session", "status", "done"]
  );
});

test("parseSSEStream handles events split across arbitrary chunk boundaries including mid-CRLF", async () => {
  const events: Array<{ name: string; data: Record<string, unknown> }> = [];
  const payload =
    'event: agent_finding\r\ndata: {"agent": "route_analyst", "title": "Route Intelligence"}\r\n\r\n' +
    'event: done\r\ndata: {"status": "success"}\r\n\r\n';

  // Split 1 byte at a time to stress-test every possible boundary (\r | \n | \r | \n)
  const byteChunks = Array.from(payload);
  await parseSSEStream(streamFromChunks(byteChunks), (name, data) =>
    events.push({ name, data })
  );

  assert.equal(events.length, 2);
  assert.deepEqual(events[0], {
    name: "agent_finding",
    data: { agent: "route_analyst", title: "Route Intelligence" },
  });
  assert.deepEqual(events[1], { name: "done", data: { status: "success" } });
});

test("parseSSEStream flushes the final buffered event when stream closes without trailing delimiter", async () => {
  const events: Array<{ name: string; data: Record<string, unknown> }> = [];
  const body = streamFromChunks([
    'event: session\r\ndata: {"session_id": "s2"}\r\n\r\n',
    'event: done\r\ndata: {"status": "success", "final": true}',
  ]);

  await parseSSEStream(body, (name, data) => events.push({ name, data }));

  assert.equal(events.length, 2);
  assert.deepEqual(events[1], {
    name: "done",
    data: { status: "success", final: true },
  });
});

test("parseSSEStream skips SSE comments and malformed JSON without dropping valid events", async () => {
  const events: Array<{ name: string; data: Record<string, unknown> }> = [];
  const body = streamFromChunks([
    ": keepalive ping\r\n\r\n",
    "event: broken\r\ndata: {not-valid-json\r\n\r\n",
    'event: done\r\ndata: {"ok": true}\r\n\r\n',
  ]);

  await parseSSEStream(body, (name, data) => events.push({ name, data }));

  assert.equal(events.length, 1);
  assert.deepEqual(events[0], { name: "done", data: { ok: true } });
});
