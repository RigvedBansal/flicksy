import postgres from "postgres";

export type Sql = postgres.Sql<Record<string, never>>;
export type Tx = postgres.TransactionSql<Record<string, never>>;

export function connect(url: string, max = 5): Sql {
  return postgres(url, {
    max,
    prepare: false, // required by Supabase's transaction pooler
    idle_timeout: 20,
    onnotice: () => {},
    types: {
      // bigint columns hold millisecond timestamps; they fit safely in a JS number.
      bigint: { to: 20, from: [20], serialize: (x: number) => String(x), parse: (x: string) => Number(x) },
    } as never,
  }) as unknown as Sql;
}

const g = globalThis as unknown as { __flicksySql?: Sql };

/** Process-wide pool (survives Next.js dev hot reloads). */
export function getSql(): Sql {
  if (!g.__flicksySql) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set. Copy .env.example to .env.local.");
    g.__flicksySql = connect(url);
  }
  return g.__flicksySql;
}
