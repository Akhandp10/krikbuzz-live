import { z } from 'zod';

export const ASK_MAX = 300;
export const AskInput = z.object({ question: z.string().trim().min(1).max(ASK_MAX) });

export const InningsSummary = z.object({
  runNo: z.number().int(),
  innings: z.number().int(),
  summary: z.string(),
  highlights: z.array(z.string()).length(3),
  source: z.enum(['ai', 'template']),
});
export type InningsSummary = z.infer<typeof InningsSummary>;
