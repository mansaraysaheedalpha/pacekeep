import { getOptionalSession } from "@/lib/auth/session";
import { DrainController } from "./drain-controller";

// Server wrapper that fetches the current session once per request and
// hands the scope down to the client DrainController. Mounted in the
// root layout. When the user isn't signed in, both props are null and
// the controller's effect short-circuits.
export async function DrainControllerServer() {
  const session = await getOptionalSession();
  return (
    <DrainController
      userId={session?.userId ?? null}
      workspaceId={session?.workspaceId ?? null}
    />
  );
}
