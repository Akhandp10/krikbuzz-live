import { z } from 'zod';

export const CHAT_MAX = 280;

/** Length in characters as people count them, so an emoji is not worth two. */
const length = (text: string) => [...text].length;

export const ChatInput = z.object({
  text: z
    .string()
    .max(4 * CHAT_MAX)
    // Line breaks and control characters could be used to fake or hide other messages.
    .transform((t) => t.replace(/[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]+/gu, ' ').trim())
    .refine((t) => length(t) >= 1 && length(t) <= CHAT_MAX, `must be 1 to ${CHAT_MAX} characters`),
});

export const ChatEntry = z.object({
  id: z.string(),
  userId: z.string(),
  name: z.string(),
  text: z.string(),
  createdAt: z.string(),
});
export type ChatEntry = z.infer<typeof ChatEntry>;
