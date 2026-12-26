/** Marks text that an AI wrote. Nothing else on the page may use this colour. */
export function AiTag({ title = 'This line was written by AI' }: { title?: string }) {
  return (
    <span title={title} className="shrink-0 text-xs font-semibold text-ai-text">
      AI
    </span>
  );
}
