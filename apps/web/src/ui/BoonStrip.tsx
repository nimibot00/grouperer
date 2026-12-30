import type { BoonView } from "@grouperer/protocol";
import { useId, useState } from "react";
import { boonMeta, RARITY_LABEL } from "../content/boonMeta.js";

export function BoonStrip({
  boons,
  label = "Team boons",
}: {
  readonly boons: readonly BoonView[];
  readonly label?: string;
}): React.JSX.Element {
  const [openId, setOpenId] = useState<string | null>(null);
  const baseId = useId();
  if (boons.length === 0) {
    return <p className="text-xs text-slate-400">No boons yet</p>;
  }
  return (
    <fieldset className="m-0 flex min-w-0 flex-wrap items-center gap-1.5 border-0 p-0">
      <legend className="sr-only">{label}</legend>
      {boons.map((boon) => {
        const meta = boonMeta(boon.id);
        const open = openId === boon.id;
        const tooltipId = `${baseId}-${boon.id}`;
        return (
          <div key={boon.id} className="relative">
            <button
              type="button"
              aria-label={`${meta.name}, tier ${String(boon.tier)} of ${String(meta.maxTier)}`}
              aria-expanded={open}
              aria-describedby={open ? tooltipId : undefined}
              onClick={() => setOpenId(boon.id)}
              onMouseEnter={() => setOpenId(boon.id)}
              onMouseLeave={() => setOpenId((current) => (current === boon.id ? null : current))}
              onFocus={() => setOpenId(boon.id)}
              onBlur={() => setOpenId((current) => (current === boon.id ? null : current))}
              className="flex min-h-9 items-center gap-1 rounded-lg border border-night-700 bg-night-800 px-2 py-1 text-xs text-parchment-50 hover:border-lantern-400/60"
            >
              <span aria-hidden="true" className="text-sm">
                ✦
              </span>
              <span className="max-w-24 truncate">{meta.name}</span>
              <span className="flex gap-0.5" aria-hidden="true">
                {[1, 2, 3].map((slot) =>
                  slot <= meta.maxTier ? (
                    <span
                      key={`${boon.id}-tier-${String(slot)}`}
                      className={`h-1.5 w-1.5 rounded-full ${
                        slot <= boon.tier ? "bg-lantern-300" : "bg-night-700"
                      }`}
                    />
                  ) : null,
                )}
              </span>
            </button>
            {open ? (
              <div
                id={tooltipId}
                role="tooltip"
                className="absolute top-full left-0 z-30 mt-1 w-56 rounded-lg border border-night-700 bg-night-900 p-2 text-xs text-parchment-200 shadow-xl"
              >
                <p className="font-semibold text-parchment-50">
                  {meta.name}{" "}
                  <span className="font-normal text-slate-400">{RARITY_LABEL[meta.rarity]}</span>
                </p>
                <p className="mt-1">{meta.flavor}</p>
                <p className="mt-1 text-slate-400">
                  Tier {boon.tier} / {meta.maxTier}
                </p>
              </div>
            ) : null}
          </div>
        );
      })}
    </fieldset>
  );
}
