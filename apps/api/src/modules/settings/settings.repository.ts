import { eq } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { settings } from "../../db/schema.js";

/** Kho cấu hình dạng key → JSON. */
export interface SettingsRepository {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown, at: Date): Promise<void>;
}

export class DrizzleSettingsRepository implements SettingsRepository {
  constructor(private readonly db: Database) {}

  async get(key: string) {
    const [row] = await this.db.select().from(settings).where(eq(settings.key, key)).limit(1);
    if (!row) return undefined;
    try {
      return JSON.parse(row.value) as unknown;
    } catch {
      return undefined;
    }
  }

  async set(key: string, value: unknown, at: Date) {
    const json = JSON.stringify(value);
    await this.db
      .insert(settings)
      .values({ key, value: json, updatedAt: at })
      .onConflictDoUpdate({ target: settings.key, set: { value: json, updatedAt: at } });
  }
}
