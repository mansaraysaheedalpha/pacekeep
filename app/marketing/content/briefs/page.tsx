import Link from "next/link";
import { getCurrentSession } from "@/lib/auth/session";
import { briefChoices, listBriefs } from "@/lib/marketing/brief-service";
import { BRIEF_STATES } from "@/lib/marketing/brief-logic";
import { BriefEditor } from "@/components/marketing/brief-editor";
import { card, textLink } from "@/components/marketing/styles";

export default async function BriefsPage() {
  const session = await getCurrentSession();
  const [briefs, choices] = await Promise.all([listBriefs(session), session.role === "admin" ? briefChoices(session) : null]);
  return <main id="main" className="mx-auto w-full min-w-0 max-w-screen-md space-y-4 p-5">
    <Link href="/marketing/content" className={textLink}>Content</Link>
    <h1 className="text-2xl font-semibold">Creative briefs</h1>
    {choices && <details className={card}><summary className="cursor-pointer font-semibold">New creative brief</summary>
      <BriefEditor choices={choices} owner={session.userId} />
    </details>}
    {briefs.length === 0 && <p>No creative briefs yet.</p>}
    <ul className="space-y-2">{briefs.map((brief) => <li key={brief.id} className={`${card} wrap-anywhere`}>
      <Link className={textLink} href={`/marketing/content/briefs/${brief.id}`}>{brief.title}</Link>
      <p>{BRIEF_STATES[brief.status]} · {brief.deadline.toISOString().slice(0, 10)}</p>
    </li>)}</ul>
  </main>;
}
