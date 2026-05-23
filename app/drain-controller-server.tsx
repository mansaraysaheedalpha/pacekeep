import { getOptionalSession } from "@/lib/auth/session";
import { ConflictBanner } from "@/components/offline/conflict-banner";
import { DrainController } from "./drain-controller";

// Server wrapper that fetches the current session once per request and
// hands the scope down to the client DrainController + ConflictBanner.
// Mounted in the root layout. When the user isn't signed in, both
// props are null and the children short-circuit.
export async function DrainControllerServer() {
  const session = await getOptionalSession();
  const userId = session?.userId ?? null;
  const workspaceId = session?.workspaceId ?? null;
  return (
    <>
      <DrainController userId={userId} workspaceId={workspaceId} />
      <ConflictBanner userId={userId} workspaceId={workspaceId} />
    </>
  );
}
