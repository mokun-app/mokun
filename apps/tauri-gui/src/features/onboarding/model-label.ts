/** A model id without its folders (`/models/Qwen.gguf` → `Qwen.gguf`). */
export function modelLabel(id: string): string {
  const last = id.split(/[\\/]/).filter(Boolean).pop();
  return last ?? id;
}
