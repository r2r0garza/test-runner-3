import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Frame, Input as Command } from "../studio";

export function Browser({ id, children }: { id: string; children: ReactNode }) {
  const [frame, setFrame] = useState<Frame>(),
    [error, setError] = useState("");
  const free = id === "free";
  function send(input: Command) {
    void window.relay
      .browser(id, input)
      .catch(() => setError("Input not accepted. Check who has control."));
  }
  useEffect(() => {
    let cancelled = false,
      timer: number;
    async function refresh() {
      try {
        const next = await window.relay.browser(id, { op: "frame" });
        if (!cancelled) setFrame(next);
      } catch {
        if (!cancelled) setFrame(undefined);
      }
      if (!cancelled) timer = window.setTimeout(refresh, 200);
    }
    void refresh();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [id]);
  if (!frame) return children;
  return (
    <section className="box self-start">
      <div className="row bg-muted p-3 flex-wrap">
        <strong className="grow">{frame.origin}</strong>
        <Button
          variant={frame.human ? "default" : "outline"}
          onClick={() => {
            setError("");
            send({ op: free ? "stop" : frame.human ? "resume" : "take" });
          }}
        >
          {free
            ? "Stop exploration"
            : frame.human
              ? "Resume agent"
              : "Take control"}
        </Button>
      </div>
      <div className="relative overflow-hidden">
        <img
          className="w-full focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
          alt="Chromium session"
          draggable={false}
          tabIndex={frame.human ? 0 : -1}
          src={"data:image/jpeg;base64," + frame.image}
          onClick={(e) => {
            if (!frame.human) return;
            const rect = e.currentTarget.getBoundingClientRect();
            e.currentTarget.focus();
            send({
              op: "point",
              x: ((e.clientX - rect.left) * 1000) / rect.width,
              y: ((e.clientY - rect.top) * 620) / rect.height,
            });
          }}
          onWheel={(e) => {
            if (frame.human) send({ op: "wheel", y: e.deltaY });
          }}
          onPaste={(e) => {
            if (frame.human) {
              e.preventDefault();
              send({ op: "text", text: e.clipboardData.getData("text/plain") });
            }
          }}
          onKeyDown={(e) => {
            if (
              frame.human &&
              (e.metaKey || e.ctrlKey) &&
              e.key.toLowerCase() === "a"
            ) {
              e.preventDefault();
              send({ op: "key", key: "ControlOrMeta+a" });
              return;
            }
            if (
              !frame.human ||
              e.metaKey ||
              e.ctrlKey ||
              (e.altKey && e.key.length !== 1) ||
              e.key === "Shift"
            )
              return;
            if (e.key === "Escape") {
              e.currentTarget.blur();
              return;
            }
            e.preventDefault();
            send(
              e.key.length === 1
                ? { op: "text", text: e.key }
                : { op: "key", key: e.shiftKey ? "Shift+" + e.key : e.key },
            );
          }}
        />
        {frame.fields?.map(({ x, y, width, height, dots, focused }, i) => (
          <div
            key={i}
            aria-hidden
            className={`absolute pointer-events-none overflow-hidden flex items-center px-2 rounded bg-white text-foreground ${focused ? "ring-2 ring-primary" : "border"}`}
            style={{
              left: `${x / 10}%`,
              top: `${y / 6.2}%`,
              width: `${width / 10}%`,
              height: `${height / 6.2}%`,
            }}
          >
            {"•".repeat(dots)}
            {focused && <span className="h-4 border-l-2 border-primary" />}
          </div>
        ))}
      </div>
      <div className="foot" role="status">
        {frame.human
          ? `${free ? "You have control" : "Agent paused"}. Click the page to type. Fields are masked. Esc releases the keyboard.`
          : "Agent has control"}{" "}
        {frame.notice} {error}
      </div>
      {frame.actions.length > 0 && (
        <pre className="p-3">{frame.actions.join("\n")}</pre>
      )}
    </section>
  );
}
export function Freeform() {
  const [error, setError] = useState(""),
    [loading, setLoading] = useState(false);
  return (
    <div className="studio">
      <Browser id="free">
        <p className="box pad">
          Enter an address to open an isolated Chromium page.
        </p>
      </Browser>
      <form
        className="box pad stack content-start"
        onSubmit={async (e) => {
          e.preventDefault();
          const url = String(new FormData(e.currentTarget).get("url"));
          setError("");
          setLoading(true);
          try {
            await window.relay.explore(url);
          } catch {
            setError(
              "Check the address and Chromium installation. Use HTTP or HTTPS without credentials, query or fragment.",
            );
          } finally {
            setLoading(false);
          }
        }}
      >
        <label htmlFor="url">Address</label>
        <Input required type="url" id="url" name="url" placeholder="https://" />
        <Button disabled={loading}>
          {loading ? "Opening…" : "Start exploration"}
        </Button>
        <p>
          Only this origin is approved. Opening another address replaces this
          page. No ticket or agent is assigned.
        </p>
        {error && <p role="alert">{error}</p>}
      </form>
    </div>
  );
}
