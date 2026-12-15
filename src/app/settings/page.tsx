import { ProtectedApp } from "@/components/auth/ProtectedApp";
import { SettingsView } from "@/components/settings/SettingsView";

export default function SettingsPage() {
  return (
    <ProtectedApp>
      <SettingsView />
    </ProtectedApp>
  );
}
