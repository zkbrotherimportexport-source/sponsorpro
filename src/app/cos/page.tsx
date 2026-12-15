import { ProtectedApp } from "@/components/auth/ProtectedApp";
import { CosView } from "@/components/cos/CosView";

export default function CosPage() {
  return (
    <ProtectedApp>
      <CosView />
    </ProtectedApp>
  );
}
