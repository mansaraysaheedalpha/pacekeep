import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { getCurrentSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { briefChoices, getBrief } from "@/lib/marketing/brief-service";
import { brandRules } from "@/lib/marketing/brand-logic";
import { BRIEF_STATES } from "@/lib/marketing/brief-logic";
import { BriefEditor } from "@/components/marketing/brief-editor";
import { BriefControls } from "@/components/marketing/brief-controls";
import { BriefPrint } from "@/components/marketing/brief-print";
import { BrandSummary } from "@/components/marketing/brand-summary";
import { card, textLink } from "@/components/marketing/styles";

const specsShape = z.object({ size: z.string(), ratio: z.string(), length: z.string() });
const snapshotShape = z.object({ rules: brandRules, files: z.array(z.object({ role: z.string(), usage: z.string(), asset: z.object({ name: z.string() }) })) });

export default async function BriefPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getCurrentSession();
  const { id } = await params;
  const brief = await getBrief(session, id);
  if (!brief) notFound();
  const choices = session.role === "admin" ? await briefChoices(session) : null;
  const people = choices?.members ?? (await prisma.workspaceMember.findMany({
    where: { workspaceId: session.workspaceId, userId: { in: [brief.ownerId, ...(brief.assigneeId ? [brief.assigneeId] : [])] } },
    select: { userId: true, user: { select: { name: true } } },
  })).map(({ userId, user }) => ({ id: userId, name: user.name }));
  const person = (id: string) => people.find((member) => member.id === id)?.name ?? "Former member";
  const specs = specsShape.parse(brief.specs);
  const snapshot = snapshotShape.safeParse(brief.brandSnapshot);
  const refs = brief.assets.filter(({ kind }) => kind === "reference");
  const deliveries = brief.assets.filter(({ kind, round }) => kind === "deliverable" && round === brief.deliveryRound);
  const deadline = brief.deadline.toISOString().slice(0, 10);
  return <main id="main" className="mx-auto w-full min-w-0 max-w-screen-md space-y-4 p-5">
    <nav className="flex flex-wrap gap-4 print:hidden"><Link href="/marketing/content/briefs" className={textLink}>Creative briefs</Link><BriefPrint /></nav>
    <article id="brief-print" className={`${card} space-y-3 wrap-anywhere print:border-0`}>
      <h1 className="text-2xl font-semibold">{brief.title}</h1>
      <p>{BRIEF_STATES[brief.status]} · Deadline {deadline} · Owner {person(brief.ownerId)} · Assignee {brief.assigneeId ? person(brief.assigneeId) : "External"}</p>
      <p><strong>Campaign</strong> {brief.campaign?.name ?? "Removed"}</p>
      <p><strong>Audience</strong> {brief.audience?.name ?? "Removed"}</p>
      <h2 className="font-semibold">Objective</h2><p className="whitespace-pre-wrap">{brief.objective}</p>
      <h2 className="font-semibold">Key message</h2><p className="whitespace-pre-wrap">{brief.keyMessage}</p>
      <h2 className="font-semibold">Deliverable specs</h2><p>{brief.platform} · {brief.format} · {specs.size} · {specs.length} · {specs.ratio}</p>
      <h2 className="font-semibold">Mandatory elements</h2>
      <p>Logo {brief.logoRequired ? "required" : "optional"}</p>
      {brief.callToAction && <p>Call to action {brief.callToAction}</p>}
      {brief.link && <p>Link <a className={textLink} href={brief.link}>{brief.link}</a></p>}
      <h2 className="font-semibold">References</h2>
      <ul>{brief.referenceUrls.map((url, i) => <li key={i}><a className={textLink} href={url}>{url}</a></li>)}
        {refs.map(({ assetId, asset }) => <li key={assetId}>
          <a className={`${textLink} print:hidden`} href={`/api/marketing/assets/${assetId}`}>{asset.name}</a><span className="hidden print:inline">{asset.name}</span>
        </li>)}
      </ul>
      {snapshot.success && <><h2 className="font-semibold">Brand kit rules applied</h2>
        <BrandSummary kit={{ ...snapshot.data.rules, files: [] }} />
        <ul>{snapshot.data.files.map((file, index) => <li key={index}>{file.asset.name} · {file.role} · {file.usage}</li>)}</ul>
      </>}
    </article>
    {brief.contentId && <Link className={`${textLink} print:hidden`} href="/marketing/content">Open linked Content workspace</Link>}
    {brief.assets.some(({ kind }) => kind === "deliverable") && <section className={`${card} print:hidden`}>
      <h2 className="font-semibold">Deliverables</h2><ul>{brief.assets.filter(({ kind }) => kind === "deliverable").map(({ assetId, asset, round }) => (
        <li key={`${assetId}-${round}`} className="wrap-anywhere"><a className={textLink} href={`/api/marketing/assets/${assetId}`}>{asset.name}</a> · Round {round}{brief.acceptedAssetId === assetId && round === brief.deliveryRound ? " · Accepted" : ""}</li>
      ))}</ul>
    </section>}
    {choices && brief.status === "draft" && <details className={`${card} print:hidden`}>
      <summary className="cursor-pointer font-semibold">Edit brief</summary>
      <BriefEditor choices={choices} owner={session.userId} initial={{
        ...brief, deadline, referenceIds: refs.map(({ assetId }) => assetId), applyBrand: snapshot.success,
      }} />
    </details>}
    {choices && <BriefControls id={id} status={brief.status} workspaceId={session.workspaceId}
      canAttach={Boolean(brief.contentId)} ready={choices.assets} deliveries={deliveries.map(({ assetId, asset }) => ({ id: assetId, name: asset.name }))} />}
  </main>;
}
