import { getOptionalSession } from "@/lib/auth/session";
import { ConflictBanner } from "@/components/offline/conflict-banner";
import { DrainController } from "./drain-controller";
import { HydrationController } from "./hydration-controller";

// Server wrapper that fetches the current session once per request and
// hands the scope down to all the client-side controllers + banners
// that need it:
//   DrainController     — L2 offline-mutation queue drain
//   ConflictBanner      — surfaces stuck L2 mutations
//   HydrationController — L3 local-first read-model bulk pull
// Mounted in the root layout. When the user isn't signed in, all
// children short-circuit.
export async function DrainControllerServer() {
  const session = await getOptionalSession();
  const userId = session?.userId ?? null;
  const workspaceId = session?.workspaceId ?? null;
  return (
    <>
      <DrainController userId={userId} workspaceId={workspaceId} />
      <HydrationController userId={userId} workspaceId={workspaceId} />
      <ConflictBanner userId={userId} workspaceId={workspaceId} />
    </>
  );
}
