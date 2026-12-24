import "server-only";

import { getSession } from "@/lib/auth";
import type { RevisionContext } from "@/modules/revisions";

/** 寫入變更紀錄用的操作者。 */
export async function revisionContext(kind?: RevisionContext["kind"]): Promise<RevisionContext> {
  return { actorId: (await getSession())?.user?.id ?? null, kind };
}
