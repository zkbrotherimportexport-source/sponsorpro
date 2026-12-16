import { type ActorMeta, ensureCoreExpansionRecords } from "./firestore-service";

export async function seedComplianceData(actor: ActorMeta): Promise<void> {
  await ensureCoreExpansionRecords(actor, { writeAudit: true });
}
