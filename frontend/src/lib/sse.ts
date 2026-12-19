export type SSEEventHandler = (
  eventName: string,
  data: Record<string, unknown>
) => void;

function dispatchSSEBlock(block: string, onEvent: SSEEventHandler): void {
  let eventName = "message";
  const dataLines: string[] = [];

  for (const rawLine of block.split("\n")) {
    if (!rawLine || rawLine.startsWith(":")) {
      continue;
    }
    if (rawLine.startsWith("event:")) {
      eventName = rawLine.slice(6).trim() || "message";
    } else if (rawLine.startsWith("data:")) {
      const value = rawLine.slice(5);
      dataLines.push(value.startsWith(" ") ? value.slice(1) : value);
    }
  }

  if (dataLines.length === 0) return;

  const dataStr = dataLines.join("\n").trim();
  if (!dataStr) return;

  try {
    const parsed = JSON.parse(dataStr) as Record<string, unknown>;
    onEvent(eventName, parsed);
  } catch {
    // skip malformed JSON chunk
  }
}

/**
 * Parse a Server-Sent Events (SSE) byte stream supporting both CRLF (\r\n\r\n)
 * and LF (\n\n) delimiters, multi-event chunks, cross-chunk splits, and
 * flushing any final buffered event when the stream closes.
 */
export async function parseSSEStream(
  body: ReadableStream<Uint8Array>,
  onEvent: SSEEventHandler
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });

    // Hold back a trailing '\r' so a '\r\n' split across chunks is normalized cleanly.
    let trailingCr = "";
    if (buffer.endsWith("\r")) {
      trailingCr = "\r";
      buffer = buffer.slice(0, -1);
    }
    buffer = buffer.replace(/\r\n/g, "\n") + trailingCr;

    const processable = trailingCr ? buffer.slice(0, -1) : buffer;
    const blocks = processable.split("\n\n");
    const remainder = blocks.pop() || "";
    buffer = remainder + trailingCr;

    for (const block of blocks) {
      if (block.trim()) {
        dispatchSSEBlock(block, onEvent);
      }
    }
  }

  buffer += decoder.decode();
  buffer = buffer.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  for (const block of buffer.split("\n\n")) {
    if (block.trim()) {
      dispatchSSEBlock(block, onEvent);
    }
  }
}
