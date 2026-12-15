import { ProtectedApp } from "@/components/auth/ProtectedApp";
import { DashboardView } from "@/components/dashboard/DashboardView";

export default function HomePage() {
  return (
    <ProtectedApp>
      <DashboardView />
    </ProtectedApp>
  );
}
