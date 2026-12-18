import { z } from "zod";
import { MOODS, RUNTIME_OPTIONS, SERVICES, type RoomSettings } from "@/lib/types";
import { SUPPORTED_LANGUAGES } from "./catalog";

const settingsSchema = z
  .object({
    languages: z
      .array(z.enum(SUPPORTED_LANGUAGES as [string, ...string[]]))
      .max(10)
      .default([]),
    maxRuntime: z
      .number()
      .int()
      .refine((n) => (RUNTIME_OPTIONS as readonly number[]).includes(n))
      .nullable()
      .default(null),
    mood: z
      .enum(Object.keys(MOODS) as [keyof typeof MOODS])
      .nullable()
      .default(null),
    services: z
      .array(z.enum(Object.keys(SERVICES) as [keyof typeof SERVICES]))
      .max(5)
      .default([]),
  })
  .strict();

export function parseSettings(input: unknown): RoomSettings | null {
  const r = settingsSchema.safeParse(input ?? {});
  if (!r.success) return null;
  return {
    languages: [...new Set(r.data.languages)].sort(),
    maxRuntime: r.data.maxRuntime,
    mood: r.data.mood,
    services: [...new Set(r.data.services)].sort() as RoomSettings["services"],
  };
}
