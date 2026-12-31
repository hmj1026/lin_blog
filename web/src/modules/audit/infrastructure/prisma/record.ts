import type { Prisma } from "@prisma/client";
import type { CreateAuditEvent } from "../../application/ports";
import { createAuditUseCases } from "../../application/use-cases";
import { createAuditRepository } from "./audit.repository.prisma";

/** 與一般寫入相同的摘要白名單，只是改用呼叫端的交易。 */
export async function recordAuditEventInTransaction(
  tx: Prisma.TransactionClient,
  input: Omit<CreateAuditEvent, "summary"> & { summary?: unknown }
): Promise<void> {
  await createAuditUseCases({ repo: createAuditRepository(tx) }).recordAuditEvent(input);
}
