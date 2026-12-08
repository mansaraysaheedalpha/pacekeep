"use client";

import { useState } from "react";
import { saveBrandKitAction } from "@/app/_actions/marketing-brand";
import { COLOUR_ROLES, LOGO_ROLES, type BrandInput } from "@/lib/marketing/brand-logic";
import { field, primary } from "./styles";

type Rows = "colours" | "fonts" | "files" | "claims";

export function BrandEditor({ initial, assets }: { initial: BrandInput; assets: { id: string; name: string }[] }) {
  const [kit, setKit] = useState(initial);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [lists, setLists] = useState({ use: kit.use.join("\n"), avoid: kit.avoid.join("\n"), dos: kit.dos.join("\n"), donts: kit.donts.join("\n") });
  function change<K extends keyof BrandInput>(key: K, value: BrandInput[K]) {
    setKit((current) => ({ ...current, [key]: value }));
  }
  function row<K extends Rows, P extends keyof BrandInput[K][number]>(key: K, index: number, property: P, value: BrandInput[K][number][P]) {
    change(key, kit[key].map((item, i) => i === index ? { ...item, [property]: value } : item) as unknown as BrandInput[K]);
  }
  function remove(key: Rows, index: number) {
    setKit((current) => ({ ...current, [key]: current[key].filter((_, i) => i !== index) }));
  }
  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setMessage("");
    const lines = (value: string) => value.split("\n").map((line) => line.trim()).filter(Boolean);
    try {
      const result = await saveBrandKitAction({ ...kit, use: lines(lists.use), avoid: lines(lists.avoid), dos: lines(lists.dos), donts: lines(lists.donts) });
      setMessage(result.ok ? "Brand kit saved." : result.error);
    } catch {
      setMessage("Could not save the brand kit. Refresh and try again.");
    } finally {
      setSaving(false);
    }
  }
  const deleteRow = (key: Rows, index: number, label: string) => <button type="button" className="underline" onClick={() => remove(key, index)}>Remove {label}</button>;
  return (
    <form onSubmit={save}>
      <fieldset disabled={saving} className="space-y-5">
        <section className="space-y-2">
          <h2 className="font-semibold">Logos and brand files</h2>
          {kit.files.map((item, index) => <fieldset className="rounded border p-2" key={index}>
            <label className="block">Asset<select className={field} value={item.assetId} required onChange={(e) => row("files", index, "assetId", e.target.value)}>
              <option value="">Choose an asset</option>{assets.map((asset) => <option key={asset.id} value={asset.id}>{asset.name}</option>)}
            </select></label>
            {item.assetId && <a className="underline" href={`/api/marketing/assets/${item.assetId}`}>Download selected file</a>}
            <label className="block">File role<select className={field} value={item.role} onChange={(e) => row("files", index, "role", LOGO_ROLES[e.target.selectedIndex])}>
              {LOGO_ROLES.map((role) => <option key={role}>{role}</option>)}
            </select></label>
            <label className="block">Usage notes<input className={field} value={item.usage} onChange={(e) => row("files", index, "usage", e.target.value)} /></label>
            {deleteRow("files", index, "brand file")}
          </fieldset>)}
          <button type="button" className="underline" onClick={() => change("files", [...kit.files, { assetId: "", role: "other", usage: "" }])}>Add brand file</button>
        </section>
        <section className="space-y-2">
          <h2 className="font-semibold">Colours</h2>
          {kit.colours.map((item, index) => <fieldset className="rounded border p-2" key={index}>
            <label className="block">Colour name<input className={field} required value={item.name} onChange={(e) => row("colours", index, "name", e.target.value)} /></label>
            <label className="block">Hex colour<input className={field} required pattern="#[a-fA-F0-9]{6}" value={item.hex} onChange={(e) => row("colours", index, "hex", e.target.value)} /></label>
            <label className="block">Colour role<select className={field} value={item.role} onChange={(e) => row("colours", index, "role", COLOUR_ROLES[e.target.selectedIndex])}>
              {COLOUR_ROLES.map((role) => <option key={role}>{role}</option>)}
            </select></label>
            {deleteRow("colours", index, "colour")}
          </fieldset>)}
          <button type="button" className="underline" onClick={() => change("colours", [...kit.colours, { name: "", hex: "#000000", role: "primary" }])}>Add colour</button>
        </section>
        <section className="space-y-2">
          <h2 className="font-semibold">Fonts</h2>
          {kit.fonts.map((item, index) => <fieldset className="rounded border p-2" key={index}>
            <label className="block">Font name<input className={field} required value={item.name} onChange={(e) => row("fonts", index, "name", e.target.value)} /></label>
            <label className="block">Font role<input className={field} required value={item.role} onChange={(e) => row("fonts", index, "role", e.target.value)} /></label>
            <label className="block">Font usage<input className={field} value={item.usage} onChange={(e) => row("fonts", index, "usage", e.target.value)} /></label>
            {deleteRow("fonts", index, "font")}
          </fieldset>)}
          <button type="button" className="underline" onClick={() => change("fonts", [...kit.fonts, { name: "", role: "", usage: "" }])}>Add font</button>
        </section>
        <section className="space-y-2">
          <h2 className="font-semibold">Writing rules</h2>
          <label className="block">Tone of voice<textarea className={field} value={kit.tone} onChange={(e) => change("tone", e.target.value)} /></label>
          {Object.entries({ use: "Words to use", avoid: "Words to avoid", dos: "Dos", donts: "Don’ts" } as const).map(([key, label]) => (
            <label key={key} className="block">{label} (one per line)
              <textarea className={field} value={lists[key as keyof typeof lists]} onChange={(e) => setLists({ ...lists, [key]: e.target.value })} />
            </label>
          ))}
        </section>
        <section className="space-y-2">
          <h2 className="font-semibold">Approved claims</h2>
          {kit.claims.map((item, index) => <fieldset className="rounded border p-2" key={index}>
            <label className="block">Claim text<textarea required className={field} value={item.text} onChange={(e) => row("claims", index, "text", e.target.value)} /></label>
            <label className="block">Proof source<input required className={field} value={item.source} onChange={(e) => row("claims", index, "source", e.target.value)} /></label>
            {deleteRow("claims", index, "claim")}
          </fieldset>)}
          <button type="button" className="underline" onClick={() => change("claims", [...kit.claims, { text: "", source: "" }])}>Add approved claim</button>
        </section>
        <button className={primary}>{saving ? "Saving…" : "Save brand kit"}</button>
        <p role="status">{message}</p>
      </fieldset>
    </form>
  );
}
