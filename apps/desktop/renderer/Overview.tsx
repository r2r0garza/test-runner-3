import { useState } from "react";
import { createPortal } from "react-dom";
import { BookOpen, Bug, Play, Search, Settings } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TableRow, TableCell as Cell } from "@/components/ui/table";
import { Art, Choice, Grid, Label } from "./shared";
import { envs, priorities, type Application, type Ticket } from "./demo";
export const initialFilters = { app: -1, env: -1, query: "", offset: 0 };
type Filters = typeof initialFilters;
function TicketTitle({ title }: { title: string }) {
  const [tooltip, setTooltip] = useState<{ x: number; y: number }>();
  function show(element: HTMLSpanElement) {
    const rect = element.getBoundingClientRect();
    setTooltip({ x: Math.max(8, Math.min(rect.left, window.innerWidth - 428)), y: rect.bottom + 6 });
  }
  return (
    <span
      className="ticket-title-tooltip"
      tabIndex={0}
      onMouseEnter={(event) => show(event.currentTarget)}
      onMouseLeave={() => setTooltip(undefined)}
      onFocus={(event) => show(event.currentTarget)}
      onBlur={() => setTooltip(undefined)}
    >
      <span className="min-w-0 truncate">{title}</span>
      {tooltip && createPortal(
        <span role="tooltip" className="ticket-title-popover" style={{ left: tooltip.x, top: tooltip.y }}>{title}</span>,
        document.body,
      )}
    </span>
  );
}
export function Overview({ 
  apps,
  tickets,
  filters,
  setFilters,
  configure,
  detail,
  run,
}: {
  apps: Application[];
  tickets: Ticket[];
  filters: Filters;
  setFilters: (filters: Filters) => void;
  configure: (index: number) => void;
  detail: (t: Ticket) => void;
  run: (t: Ticket) => void;
}) {
  const { app, env, query, offset } = filters;
  const filter = (patch: Partial<Filters>) =>
    setFilters({ ...filters, offset: 0, ...patch });
  const list = tickets.filter(
    (t) =>
      (app < 0 || app === t.app) &&
      (env < 0 || env === t.env) &&
      `#${t.id} ${t.title}`.toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <>
      <section className="cards">
        {apps.map((a, i) => (
          <article key={i} className={`box summary color${i % 3}`}>
            <Button
              variant="ghost"
              className="summaryButton"
              aria-pressed={app === i}
              onClick={() => filter({ app: app === i ? -1 : i })}
            >
              <Art index={i} large />
              <span className="appname">{a.name}</span>
              <span className="row counts">
                {envs.map((name, j) => (
                  <span key={name} className={j ? "test" : ""}>
                    <strong>
                      {tickets.filter((t) => t.app === i && t.env === j).length}
                    </strong>
                    <i className="dot" />
                    {name} ready
                  </span>
                ))}
              </span>
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="gear"
              aria-label={`Configure ${a.name}`}
              onClick={() => configure(i)}
            >
              <Settings />
            </Button>
          </article>
        ))}
      </section>
      <section className="box queue">
        <div className="row spread toolbar">
          <h2 className="row">
            Test queue{" "}
            <span className="num" aria-live="polite">
              {list.length}
            </span>
          </h2>
          <div className="row flex-wrap">
            <label className="relative">
              <Search className="absolute top-2.5 left-3 size-4 text-muted-foreground" />
              <Input
                type="search"
                aria-label="Search work items"
                placeholder="Search work items..."
                className="w-[210px] pl-9"
                value={query}
                onChange={(e) => filter({ query: e.target.value })}
              />
            </label>
            <Choice
              label="Application"
              items={["All applications", ...apps.map((a) => a.name)]}
              value={app + 1}
              onChange={(i) => filter({ app: i - 1 })}
            />
            <Choice
              label="Environment"
              items={["All environments", ...envs]}
              value={env + 1}
              onChange={(i) => filter({ env: i - 1 })}
            />
          </div>
        </div>
        {list.length ? (
          <>
            <Grid
              columns={[
                "Work item",
                "Application",
                "Status",
                "Environment",
                "Priority",
                "Updated",
                "",
              ]}
            >
              {list.slice(offset, offset + 8).map((t) => (
                <TableRow key={t.id} onClick={() => detail(t)}>
                  <Cell>
                    <Button
                      variant="ghost"
                      className="ticket max-w-full min-w-0 overflow-hidden text-ellipsis whitespace-normal text-left"
                      onClick={(e) => {
                        e.stopPropagation();
                        detail(t);
                      }}
                    >
                      {t.bug ? (
                        <Bug color="#ed545e" />
                      ) : (
                        <BookOpen color="#3685e5" />
                      )}
                      <small className="shrink-0">#{t.id}</small>
                      <TicketTitle title={t.title} />
                    </Button>
                  </Cell>
                  <Cell>
                    <Label index={t.app} name={apps[t.app].name} />
                  </Cell>
                  <Cell>
                    <span className={"pill " + (t.env ? "test" : "")}>
                      <i className="dot" />
                      {apps[t.app].states[t.env]}
                    </span>
                  </Cell>
                  <Cell>{envs[t.env]}</Cell>
                  <Cell>
                    <span className="row">
                      <svg
                        width="15"
                        height="15"
                        fill={["#e95954", "#f2a52a", "#58ae94"][t.priority]}
                      >
                        {[0, 1, 2].map((k) => (
                          <rect
                            key={k}
                            x={k * 5}
                            y={9 - k * 4}
                            width="3.5"
                            height={5 + k * 4}
                            rx="1"
                            opacity={k > 2 - t.priority ? 0.22 : 1}
                          />
                        ))}
                      </svg>
                      {priorities[t.priority]}
                    </span>
                  </Cell>
                  <Cell className="text-muted-foreground">
                    {["5m", "12m", "24m", "38m", "52m"][t.index] ||
                      Math.floor(t.index / 3) + "h"}{" "}
                    ago
                  </Cell>
                  <Cell>
                    <Button
                      variant="outline"
                      className="text-primary"
                      size="sm"
                      aria-label={"Run #" + t.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        run(t);
                      }}
                    >
                      <Play />
                      Run
                    </Button>
                  </Cell>
                </TableRow>
              ))}
            </Grid>
            <div className="row spread foot">
              {offset + 1}–{Math.min(offset + 8, list.length)} of {list.length}{" "}
              work items
              <div className="row">
                <Button
                  variant="outline"
                  disabled={!offset}
                  onClick={() => filter({ offset: offset - 8 })}
                >
                  Previous
                </Button>
                <Button
                  variant="outline"
                  disabled={offset + 8 >= list.length}
                  onClick={() => filter({ offset: offset + 8 })}
                >
                  Next
                </Button>
              </div>
            </div>
          </>
        ) : (
          <div className="p-12 text-center">
            No matching work items.{" "}
            <Button
              variant="outline"
              onClick={() => setFilters(initialFilters)}
            >
              Clear filters
            </Button>
          </div>
        )}
      </section>
    </>
  );
}
