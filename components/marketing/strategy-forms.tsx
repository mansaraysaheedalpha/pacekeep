import type { Audience, MarketingPlan } from "@prisma/client";
import { marketingStrategyAction } from "@/app/_actions/marketing-strategy";
import { CAMPAIGN_CHANNELS } from "@/lib/marketing/logic";
import { PLAN_STATUSES } from "@/lib/marketing/strategy-schemas";
import { ContentForm } from "./content-form";
import { field, primary } from "./styles";

type Options = { members: { id: string; name: string }[]; targets: { id: string; title: string }[]; currency: string };
const day = (date?: Date) => date?.toISOString().slice(0, 10);

export function PlanForm({ plan, projectIds = [], options, userId }: {
  plan?: MarketingPlan; projectIds?: string[]; options: Options; userId: string;
}) {
  return (
    <ContentForm action={marketingStrategyAction} resetOnSuccess={!plan}>
      <input type="hidden" name="kind" value="savePlan" />
      <input type="hidden" name="id" value={plan?.id ?? ""} />
      <label className="block">Plan name<input name="name" className={field} required maxLength={160} defaultValue={plan?.name} /></label>
      <div className="grid gap-2 sm:grid-cols-2">
        <label>Start date<input name="periodStart" type="date" className={field} required defaultValue={day(plan?.periodStart)} /></label>
        <label>End date<input name="periodEnd" type="date" className={field} required defaultValue={day(plan?.periodEnd)} /></label>
        <label>Status<select name="status" className={`${field} capitalize`} defaultValue={plan?.status ?? "draft"}>
          {PLAN_STATUSES.map((status) => <option key={status}>{status}</option>)}
        </select></label>
        <label>Owner<select name="ownerId" required className={field} defaultValue={plan?.ownerId ?? userId}>
          <option value="">Select an owner</option>
          {options.members.map((member) => <option value={member.id} key={member.id}>{member.name}</option>)}
        </select></label>
        <label>Budget amount<input name="budgetAmount" className={field} type="number" min={0} max={2147483647} step={1} defaultValue={plan?.budgetAmount ?? ""} /></label>
        <label>Budget currency<input name="budgetCurrency" className={field} maxLength={3} placeholder={options.currency} defaultValue={plan?.budgetCurrency ?? ""} /></label>
      </div>
      <label className="block">Objectives<textarea name="objectives" className={field} maxLength={5000} defaultValue={plan?.objectives} /></label>
      <label className="block">Positioning<textarea name="positioning" className={field} maxLength={5000} defaultValue={plan?.positioning} /></label>
      <fieldset className="min-w-0">
        <legend>Channels</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {Object.keys(CAMPAIGN_CHANNELS).map((channel) => <label key={channel} className="capitalize">
            <input type="checkbox" name="channels" value={channel} defaultChecked={plan?.channels.includes(channel)} /> {channel}
          </label>)}
        </div>
      </fieldset>
      <fieldset className="min-w-0">
        <legend>Linked projects</legend>
        {options.targets.length === 0 && <p className="text-sm text-gray-600">No projects in this workspace.</p>}
        {options.targets.map((target) => <label key={target.id} className="block wrap-anywhere">
          <input type="checkbox" name="projectIds" value={target.id} defaultChecked={projectIds.includes(target.id)} /> {target.title}
        </label>)}
      </fieldset>
      <button className={primary}>{plan ? "Save plan" : "Create plan"}</button>
    </ContentForm>
  );
}

export function AudienceForm({ audience }: { audience?: Audience }) {
  return (
    <ContentForm action={marketingStrategyAction} resetOnSuccess={!audience}>
      <input type="hidden" name="kind" value="saveAudience" />
      <input type="hidden" name="id" value={audience?.id ?? ""} />
      <label className="block">Audience name<input name="name" className={field} maxLength={160} required defaultValue={audience?.name} /></label>
      <label className="block">Industries (comma-separated)<input name="industries" className={field} maxLength={3000} defaultValue={audience?.industries.join(", ")} /></label>
      <label className="block">Business size<input name="businessSize" className={field} maxLength={200} defaultValue={audience?.businessSize} /></label>
      <label className="block">Locations (comma-separated)<input name="locations" className={field} maxLength={3000} defaultValue={audience?.locations.join(", ")} /></label>
      <label className="block">Decision maker<input name="decisionMaker" className={field} maxLength={200} defaultValue={audience?.decisionMaker} /></label>
      <label className="block">Needs<textarea name="needs" className={field} maxLength={4000} defaultValue={audience?.needs} /></label>
      <label className="block">Notes<textarea name="notes" className={field} maxLength={4000} defaultValue={audience?.notes} /></label>
      <button className={primary}>{audience ? "Save audience" : "Create audience"}</button>
    </ContentForm>
  );
}

export function StrategyRecordActions({ id, type, archived }: { id: string; type: "plan" | "audience"; archived: boolean }) {
  const name = type === "plan" ? "Plan" : "Audience";
  return (
    <div className="space-y-2">
      {!archived && <details>
        <summary className="cursor-pointer">Archive {type}</summary>
        <ContentForm action={marketingStrategyAction}>
          <input type="hidden" name="kind" value={`archive${name}`} />
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="confirmed" value="yes" />
          <p className="text-sm">Linked campaigns will keep this {type}.</p>
          <button className={primary}>Confirm archive</button>
        </ContentForm>
      </details>}
      <details>
        <summary className="cursor-pointer text-red-700">Delete {type}</summary>
        <ContentForm action={marketingStrategyAction}>
          <input type="hidden" name="kind" value={`delete${name}`} />
          <input type="hidden" name="id" value={id} />
          <label className="block text-sm"><input type="checkbox" name="confirmed" value="yes" required /> Delete this {type} and remove its campaign links</label>
          <button className="rounded-lg bg-red-700 px-3 py-2 text-sm font-semibold text-white">Confirm delete</button>
        </ContentForm>
      </details>
    </div>
  );
}
