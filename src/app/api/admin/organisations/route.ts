import { body, route } from "@/lib/api";
import { createOrganisation, listOrganisations } from "@/lib/admin/service";
import { OrganisationInput } from "@/lib/admin/validation";

export const dynamic = "force-dynamic";

export const GET = route(async ({ db }) => ({ organisations: await listOrganisations(db) }), { admin: true });
export const POST = route(async ({ req, db }) => createOrganisation(db, await body(req, OrganisationInput)), { admin: true });
