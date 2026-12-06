import { useMemo, useState } from "react";
import { useRoom } from "./ctx";
import { Panel, PlayerAvatar, RoleChip, Emblem } from "@/components/game";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Search, ArrowLeftRight, Trophy } from "lucide-react";

export default function DraftStage() {
  const { st, act, myTeam, look } = useRoom();
  const [query, setQuery] = useState("");
  const order: string[] = st.draftOrder || [];
  const turn = Number(st.draftTurn || 0);
  const currentId = order[turn];
  const currentTeam = st.teams.find((t: any) => t.id === currentId);
  const myTurn = !!myTeam && myTeam.id === currentId;
  const pending = useMemo(() => (st.pool || [])
    .filter((x: any) => x.status === "pending")
    .map((x: any) => ({ pool: x, player: look(x.pid) }))
    .filter((x: any) => x.player)
    .filter((x: any) => !query || x.player.name.toLowerCase().includes(query.toLowerCase()))
    .sort((a: any, b: any) => b.player.ratings.overall - a.player.ratings.overall),
  [st.pool, look, query]);
  const round = Math.floor(turn / Math.max(1, st.teams.length)) + 1;
  const pickNo = turn + 1;
  return (
    <div className="space-y-4">
      <div className="grid md:grid-cols-[1fr_auto] gap-4">
        <Panel title={st.mode === "snake_reverse" ? "Reverse Snake Draft" : st.mode === "random_draft" ? "Random Order Draft" : "Snake Draft"} kind="live" right={<span className="text-xs text-muted-foreground">Round {round} · Pick {pickNo}</span>}>
          {st.status === "post" ? (
            <div className="flex items-center gap-3 text-emerald-300"><Trophy className="h-6 w-6" /><div><div className="font-semibold">Draft complete</div><div className="text-xs text-muted-foreground">All picks are saved. Your squads are ready.</div></div></div>
          ) : (
            <div className="flex items-center gap-3">
              {currentTeam && <Emblem id={currentTeam.id} room={st} size={42} />}
              <div className="min-w-0 flex-1">
                <div className="text-xs uppercase tracking-widest text-muted-foreground">Now picking</div>
                <div className="font-display text-xl font-semibold">{currentTeam?.name || "Draft complete"}</div>
                <div className="text-xs text-muted-foreground">{myTurn ? "It's your turn — choose one available player." : currentTeam?.ownerName ? `Waiting for ${currentTeam.ownerName} to pick` : "Automatic selection in progress"}</div>
              </div>
              <div className="hidden sm:flex items-center gap-1 text-xs text-violet-200"><ArrowLeftRight className="h-4 w-4" /> Order reverses each round</div>
            </div>
          )}
        </Panel>
        <Panel title="Draft progress">
          <div className="text-3xl font-display font-bold tnum">{turn}<span className="text-base text-muted-foreground"> / {order.length}</span></div>
          <div className="text-xs text-muted-foreground">{pending.length} players still available</div>
        </Panel>
      </div>

      <Panel title="Pick order" kind="live">
        <div className="flex gap-2 overflow-x-auto pb-1">
          {st.teams.map((t: any) => (
            <div key={t.id} className={`shrink-0 rounded-lg border px-3 py-2 min-w-[100px] ${t.id === currentId ? "border-violet-300 bg-violet-400/10" : "border-white/5 bg-white/[0.02]"}`}>
              <div className="flex items-center gap-2"><Emblem id={t.id} room={st} size={22} /><span className="text-xs font-semibold">{t.short}</span></div>
              <div className="text-[11px] text-muted-foreground mt-1">{t.squad.length} picks</div>
            </div>
          ))}
        </div>
      </Panel>

      <Panel title="Available players" right={<div className="relative w-48"><Search className="absolute left-2 top-2 h-4 w-4 text-muted-foreground" /><Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search players" className="h-8 pl-8 text-xs" /></div>}>
        {pending.length === 0 ? <div className="text-sm text-muted-foreground">No players match this search.</div> : (
          <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-2">
            {pending.slice(0, 90).map(({ pool, player }: any) => (
              <div key={player.id} className="rounded-xl border border-white/5 bg-white/[0.025] p-3 flex items-center gap-2">
                <PlayerAvatar p={player} size={36} room={st} rounded="rounded-lg" />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold truncate">{player.name}</div>
                  <div className="flex items-center gap-2 text-[11px] text-muted-foreground"><RoleChip p={player} /><span>{player.country}</span></div>
                </div>
                <div className="text-right">
                  <div className="font-mono text-sm font-bold">{player.ratings.overall}</div>
                  {myTurn && <Button size="sm" className="mt-1 h-7 px-2" onClick={() => act("pickPlayer", { pid: pool.pid })} data-testid={`button-draft-pick-${player.id}`}>Pick</Button>}
                </div>
              </div>
            ))}
          </div>
        )}
        {pending.length > 90 && <div className="text-xs text-muted-foreground mt-3">Showing the top 90 matches by rating. Search to find a specific player.</div>}
      </Panel>
      {!myTeam && <div className="text-xs text-muted-foreground">You're spectating. You can follow the picks live, but only the team currently on the clock can select a player.</div>}
      {myTeam && !myTurn && st.status === "draft" && <div className="text-xs text-muted-foreground">Your team has {myTeam.squad.length} players. Wait for your turn to make the next pick.</div>}
    </div>
  );
}
