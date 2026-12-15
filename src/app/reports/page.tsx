import { ProtectedApp } from "@/components/auth/ProtectedApp";
import { ReportsView } from "@/components/reports/ReportsView";

export default function ReportsPage() {
  return (
    <ProtectedApp>
      <ReportsView />
    </ProtectedApp>
  );
}
