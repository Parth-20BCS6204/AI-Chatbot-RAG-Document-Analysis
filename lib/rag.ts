const TARGET_CHUNK_SIZE = 1200;
const CHUNK_OVERLAP = 180;

export function splitMarkdown(markdown: string) {
  const normalized = markdown.replace(/\r\n/g, "\n").trim();

  if (!normalized) {
    return [];
  }

  const blocks = normalized
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let currentChunk = "";

  blocks.forEach((block) => {
    const nextChunk = currentChunk ? `${currentChunk}\n\n${block}` : block;

    if (nextChunk.length <= TARGET_CHUNK_SIZE) {
      currentChunk = nextChunk;
      return;
    }

    if (currentChunk) {
      chunks.push(currentChunk);
    }

    if (block.length <= TARGET_CHUNK_SIZE) {
      currentChunk = block;
      return;
    }

    let start = 0;
    while (start < block.length) {
      const end = start + TARGET_CHUNK_SIZE;
      chunks.push(block.slice(start, end));
      start += TARGET_CHUNK_SIZE - CHUNK_OVERLAP;
    }

    currentChunk = "";
  });

  if (currentChunk) {
    chunks.push(currentChunk);
  }

  return chunks;
}

export function toVectorString(vector: number[]) {
  return `[${vector.join(",")}]`;
}
