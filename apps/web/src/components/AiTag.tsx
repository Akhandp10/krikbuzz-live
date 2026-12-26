/** Marks text that an AI wrote. Nothing else on the page may use these colours. */
export function AiTag({ title = 'This line was written by AI' }: { title?: string }) {
  return (
    <span title={title} className="ai-tag rounded px-1.5 py-px align-[1px] text-xs font-semibold">
      AI
    </span>
  );
}
