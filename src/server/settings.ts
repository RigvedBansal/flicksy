import { z } from "zod";
import { ERAS, GENRES, MOODS, RUNTIME_OPTIONS, SERVICES, type RoomSettings } from "@/lib/types";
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
    genres: z.array(z.enum(GENRES)).max(GENRES.length).default([]),
    avoidGenres: z.array(z.enum(GENRES)).max(GENRES.length).default([]),
    eras: z
      .array(z.enum(Object.keys(ERAS) as [keyof typeof ERAS]))
      .max(3)
      .default([]),
    skipObvious: z.boolean().default(false),
  })
  .strict()
  .refine(
    (s) => !s.genres.some((g) => s.avoidGenres.includes(g)),
    "A genre can't be both wanted and avoided",
  );

export function parseSettings(input: unknown): RoomSettings | null {
  const r = settingsSchema.safeParse(input ?? {});
  if (!r.success) return null;
  return {
    languages: [...new Set(r.data.languages)].sort(),
    maxRuntime: r.data.maxRuntime,
    mood: r.data.mood,
    services: [...new Set(r.data.services)].sort() as RoomSettings["services"],
    genres: [...new Set(r.data.genres)].sort(),
    avoidGenres: [...new Set(r.data.avoidGenres)].sort(),
    eras: [...new Set(r.data.eras)].sort(),
    skipObvious: r.data.skipObvious,
  };
}
