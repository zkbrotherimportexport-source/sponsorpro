import { ProtectedApp } from "@/components/auth/ProtectedApp";
import { ApplicationsView } from "@/components/applications/ApplicationsView";

export default function ApplicationsPage() {
  return (
    <ProtectedApp>
      <ApplicationsView />
    </ProtectedApp>
  );
}
