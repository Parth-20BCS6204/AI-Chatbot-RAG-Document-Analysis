export type DocumentSummary = {
  fileId: string;
  fileName: string;
  fileSize: number;
  totalChunks: number;
  uploadedAt: string;
};

export type ChatMessage = {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
};

export type ChatSource = {
  id: string;
  fileName: string;
  similarity: number;
};
