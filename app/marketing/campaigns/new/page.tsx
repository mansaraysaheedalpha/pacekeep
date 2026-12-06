import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentSession } from "@/lib/auth/session";
import { campaignFormOptions } from "@/lib/marketing/service";
import { CampaignForm } from "@/components/marketing/campaign-forms";
import { textLink } from "@/components/marketing/styles";

export const metadata: Metadata = { title: "Create campaign" };

export default async function NewCampaignPage() {
  const session = await getCurrentSession();
  if (session.role !== "admin") redirect("/marketing");
  const options = await campaignFormOptions(session.workspaceId);
  return (
    <main id="main" className="mx-auto min-h-screen max-w-screen-sm space-y-4 bg-gray-50 px-5 py-6">
      <Link className={textLink} href="/marketing">← Marketing</Link>
      <h1 className="text-2xl font-semibold">Create campaign</h1>
      <CampaignForm values={{ status: "draft", ownerId: session.userId }} {...options} />
    </main>
  );
}
