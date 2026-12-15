import { ProtectedApp } from "@/components/auth/ProtectedApp";
import { WorkersView } from "@/components/workers/WorkersView";

export default function WorkersPage() {
  return (
    <ProtectedApp>
      <WorkersView />
    </ProtectedApp>
  );
}
