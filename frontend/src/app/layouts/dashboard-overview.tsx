import { useOutletContext } from "react-router";
import type { AuthUser } from "@/features/auth/schemas/auth-user-schema";
import type { DashboardNavigation } from "./dashboard-navigation";

const verificationLabels = {
  INCOMPLETE: "Incomplete",
  PENDING: "Pending",
  UNDER_REVIEW: "Under review",
  APPROVED: "Approved",
  REJECTED: "Rejected",
} as const satisfies Record<AuthUser["verificationStatus"], string>;

export function DashboardOverview({ navigation }: { navigation: DashboardNavigation }) {
  const user = useOutletContext<AuthUser>();
  return (
    <div className="space-y-8">
      <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{navigation.title}</h1>
      <section aria-labelledby="account-overview-title" className="max-w-2xl rounded-lg border bg-card p-5 sm:p-6">
        <h2 id="account-overview-title" className="text-lg font-semibold">Account overview</h2>
        <dl className="mt-5 divide-y divide-border text-sm">
          <div className="grid gap-1 py-3 sm:grid-cols-2">
            <dt className="text-muted-foreground">Role</dt>
            <dd className="font-medium">{navigation.roleLabel}</dd>
          </div>
          <div className="grid gap-1 py-3 sm:grid-cols-2">
            <dt className="text-muted-foreground">Account status</dt>
            <dd className="font-medium">{user.accountStatus === "ACTIVE" ? "Active" : "Blocked"}</dd>
          </div>
          <div className="grid gap-1 py-3 sm:grid-cols-2">
            <dt className="text-muted-foreground">Verification status</dt>
            <dd className="font-medium">{verificationLabels[user.verificationStatus]}</dd>
          </div>
        </dl>
      </section>
    </div>
  );
}
