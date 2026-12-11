import { HttpError } from "@/lib/api";
import { OpportunityError } from "@/lib/intel/opportunities";

/** Maps domain errors from the opportunity workflow to HTTP errors understood by route(). */
export async function guard<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof OpportunityError) throw new HttpError(e.status, e.message);
    throw e;
  }
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function assertUuid(id: string | undefined, what = "id"): string {
  if (!id || !UUID.test(id)) throw new HttpError(400, `Invalid ${what}`);
  return id;
}
