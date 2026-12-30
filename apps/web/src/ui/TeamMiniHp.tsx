import type { RoomSnapshot } from "@grouperer/protocol";
import { COLOR_TEXT_CLASS, SymbolMark } from "./SymbolMark.js";

/** Compact team HP list for map/reward screens (C9 section 1). */
export function TeamMiniHp({ snapshot }: { readonly snapshot: RoomSnapshot }): React.JSX.Element {
  return (
    <ul className="flex flex-wrap items-center gap-2" aria-label="Team health">
      {snapshot.players.map((player) => {
        const hp = player.hp ?? 0;
        const maxHp = Math.max(1, player.maxHp ?? 1);
        const pct = Math.max(0, Math.min(100, (hp / maxHp) * 100));
        const down = player.status === "down";
        const out = player.status === "out";
        return (
          <li
            key={player.id}
            className="flex min-w-24 items-center gap-1.5 rounded-lg border border-night-700 bg-night-900/80 px-2 py-1 text-xs"
          >
            <SymbolMark symbol={player.symbol} color={player.color} size="sm" />
            <span className={`max-w-20 truncate font-medium ${COLOR_TEXT_CLASS[player.color]}`}>
              {player.name}
            </span>
            <span className="w-14">
              <span
                role="progressbar"
                aria-label={`${player.name} health`}
                aria-valuemin={0}
                aria-valuemax={maxHp}
                aria-valuenow={hp}
                className="block h-1.5 overflow-hidden rounded-full bg-night-700"
              >
                <span
                  className={`block h-full ${out ? "bg-slate-500" : down ? "bg-danger-400" : "bg-teal-400"}`}
                  style={{ width: `${String(pct)}%` }}
                />
              </span>
            </span>
            {down ? <span className="text-[10px] text-danger-400">DOWN</span> : null}
            {out ? <span className="text-[10px] text-slate-400">OUT</span> : null}
          </li>
        );
      })}
    </ul>
  );
}
