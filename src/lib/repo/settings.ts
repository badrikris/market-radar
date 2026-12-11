import type { Db } from "@/lib/db/types";
import { DEFAULT_SETTINGS, SETTING_SCHEMAS, type SettingKey, type SettingValue } from "@/lib/config/defaults";

export async function getSetting<K extends SettingKey>(db: Db, key: K): Promise<SettingValue<K>> {
  const r = await db.query<{ value: unknown }>("select value from app_settings where key = $1", [key]);
  const def = DEFAULT_SETTINGS[key] as unknown;
  if (!r.rows[0]) return def as SettingValue<K>;
  const merged = typeof def === "object" && !Array.isArray(def) ? { ...(def as object), ...(r.rows[0].value as object) } : r.rows[0].value;
  const parsed = SETTING_SCHEMAS[key].safeParse(merged);
  return (parsed.success ? parsed.data : def) as SettingValue<K>;
}

export async function setSetting<K extends SettingKey>(db: Db, key: K, value: unknown, userId?: string | null): Promise<SettingValue<K>> {
  const parsed = SETTING_SCHEMAS[key].parse(value) as SettingValue<K>;
  await db.query(
    `insert into app_settings(key, value, updated_at, updated_by) values ($1, $2, now(), $3)
     on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = excluded.updated_by`,
    [key, JSON.stringify(parsed), userId ?? null],
  );
  return parsed;
}

export async function getAllSettings(db: Db) {
  const keys = Object.keys(SETTING_SCHEMAS) as SettingKey[];
  const entries = await Promise.all(keys.map(async (k) => [k, await getSetting(db, k)] as const));
  return Object.fromEntries(entries) as { [K in SettingKey]: SettingValue<K> };
}

export type AllSettings = Awaited<ReturnType<typeof getAllSettings>>;
