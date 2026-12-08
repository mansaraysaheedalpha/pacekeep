"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { creativeBriefAction } from "@/app/_actions/creative-briefs";
import { BRIEF_STATES, briefNext, type BriefStatus } from "@/lib/marketing/brief-logic";
import { AssetUpload } from "./asset-controls";
import { field, primary } from "./styles";

export function BriefControls({ id, status, workspaceId, canAttach, ready, deliveries }: {
  id: string; status: BriefStatus; workspaceId: string; canAttach: boolean; ready: { id: string; name: string }[];
  deliveries: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [assetId, setAssetId] = useState("");
  const [delivery, setDelivery] = useState("");
  const [attach, setAttach] = useState(false);
  async function run(input: unknown, deleting = false) {
    setMessage("");
    setBusy(true);
    try {
      const result = await creativeBriefAction(input);
      if (!result.ok) { setMessage(result.error); return result.error; }
      if (deleting) router.push("/marketing/content/briefs");
      else router.refresh();
      return null;
    } catch {
      const error = "Could not save this change. Try again.";
      setMessage(error);
      return error;
    } finally {
      setBusy(false);
    }
  }
  return <section className="space-y-3 print:hidden">
    {status === "in_progress" && <>
      <h2 className="font-semibold">Add a deliverable</h2>
      <AssetUpload workspaceId={workspaceId} onUploaded={(assetId) => run({ kind: "deliverable", id, assetId })} />
      <label className="block">Or choose an existing asset<select className={field} value={assetId} onChange={(e) => setAssetId(e.target.value)}>
        <option value="">Choose an asset</option>{ready.map((asset) => <option key={asset.id} value={asset.id}>{asset.name}</option>)}
      </select></label>
      <button className={primary} disabled={!assetId || busy} onClick={() => run({ kind: "deliverable", id, assetId })}>Add selected asset</button>
    </>}
    {status === "delivered" && <>
      <label className="block">Deliverable to accept<select className={field} value={delivery} onChange={(e) => setDelivery(e.target.value)}>
      <option value="">Choose a deliverable</option>{deliveries.map((delivery) => <option key={delivery.id} value={delivery.id}>{delivery.name}</option>)}
    </select></label>
      {canAttach && <label className="flex gap-2"><input type="checkbox" checked={attach} onChange={(e) => setAttach(e.target.checked)} /> Attach to a new content version</label>}
    </>}
    <div className="flex flex-wrap gap-2">
      {briefNext(status).map((next) => <button key={next} className={primary} disabled={busy || (next === "accepted" && !delivery)}
        onClick={() => run({ kind: "status", id, previous: status, status: next, deliverableId: next === "accepted" ? delivery || null : null, attach: next === "accepted" && canAttach && attach })}>
        {next === "accepted" ? "Accept deliverable" : next === "changes_requested" ? "Request changes" : `Mark ${BRIEF_STATES[next]}`}
      </button>)}
    </div>
    <button className="text-red-700 underline" disabled={busy} onClick={() => {
      if (window.confirm("Delete this creative brief?")) void run({ kind: "delete", id, confirm: true }, true);
    }}>Delete brief</button>
    <p role="status">{message}</p>
  </section>;
}
