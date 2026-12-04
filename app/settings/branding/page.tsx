import type { Metadata } from "next";

import { getCurrentSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { BrandingScreen } from "@/components/settings/branding-screen";

export const metadata: Metadata = { title: "Quote branding" };

export default async function BrandingPage() {
  const session = await getCurrentSession();
  const [workspace, b] = await Promise.all([
    prisma.workspace.findUnique({ where: { id: session.workspaceId }, select: { name: true } }),
    prisma.workspaceBranding.findUnique({ where: { workspaceId: session.workspaceId } }),
  ]);
  return (
    <BrandingScreen
      canEdit={session.role === "admin"}
      workspaceName={workspace?.name ?? ""}
      initial={{
        logo: b?.logo ?? "",
        legalName: b?.legalName ?? "",
        tagline: b?.tagline ?? "",
        address: b?.address ?? "",
        email: b?.email ?? "",
        phone: b?.phone ?? "",
        website: b?.website ?? "",
        regNo: b?.regNo ?? "",
        color: b?.color ?? "",
        footer: b?.footer ?? "",
        signatory: b?.signatory ?? "",
      }}
    />
  );
}
