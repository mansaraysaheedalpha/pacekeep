"use client";
export function BriefPrint() {
  return <>
    <style>{`@media print {
      body:has(#brief-print) *:not(:has(#brief-print)):not(#brief-print):not(#brief-print *) { display: none !important; }
      body:has(#brief-print) { background: white; }
      #brief-print { color: black; box-shadow: none; }
      #brief-print h2 { break-after: avoid; }
    }`}</style>
    <button className="underline" onClick={() => window.print()}>Print / Save PDF</button>
  </>;
}
