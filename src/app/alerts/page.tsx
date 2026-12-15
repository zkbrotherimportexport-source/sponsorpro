import { ProtectedApp } from "@/components/auth/ProtectedApp";
import { AlertsView } from "@/components/alerts/AlertsView";

export default function AlertsPage() {
  return (
    <ProtectedApp>
      <AlertsView />
    </ProtectedApp>
  );
}
