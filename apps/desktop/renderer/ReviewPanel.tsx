import { useEffect, useState } from "react";
import type { Review, ReviewRequest } from "../delivery";
import { Button } from "@/components/ui/button";

export function ReviewPanel({
  id,
  rerun,
}: {
  id: string;
  rerun: (spec: string, project: string) => Promise<void>;
}) {
  const [view, setView] = useState<Review>(),
    [files, select] = useState<string[]>([]),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  async function load(input: ReviewRequest) {
    setBusy(true);
    setMessage("");
    try {
      const next = await window.relay.review(id, input);
      setView(next);
      select(next.progress.files);
    } catch (e) {
      setMessage(String(e));
      select([]);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void load({ op: "review" });
  }, [id]);
  if (!view) return <p role="status">{message || "Reading changes…"}</p>;
  const { runs, progress } = view;
  const current = runs.find((r) => r.tree === view.tree);
  const criteria = view.criteria
    .split(/\n|<br\s*\/?>|<\/li>|<\/p>/i)
    .map((s) => s.replace(/<[^>]*>/g, "").trim())
    .filter(Boolean);
  return (
    <fieldset className="stack min-w-0 break-words" disabled={busy}>
      <h3>Latest run for this draft: {current?.status ?? "untested"}</h3>
      {!criteria.length && <p>No acceptance criteria supplied.</p>}
      {criteria.map((text, i) => {
        const results = current?.results.filter((r) =>
          r.criteria.includes(i + 1),
        );
        return (
          <p key={i}>
            <strong>
              AC{i + 1} ·{" "}
              {results?.length && results.every((r) => r.status === "passed")
                ? "Passed"
                : "Incomplete"}
            </strong>{" "}
            {text}
          </p>
        );
      })}
      <p>Use AC1, AC2, etc. in test titles to link results to criteria.</p>
      {runs.map((r) => (
        <details key={r.id} className="border-b py-2">
          <summary className="cursor-pointer">
            {r.status} · {r.spec} · {r.duration} ms
          </summary>
          <div className="stack break-all">
            <p>
              #{r.ticket} · {r.environment} · {r.target} ·{" "}
              {r.project || "Default project"}
            </p>
            <code>
              {r.branch} @ {r.head} · tree {r.tree || "not tested"}
            </code>
            <p>
              {new Date(r.started).toLocaleString()} · {r.id}
            </p>
            {r.results.map((result, i) => (
              <p key={i}>
                {result.file} · {result.status}{" "}
                {result.criteria.map((n) => `AC${n}`).join(", ")}
              </p>
            ))}
            {r.traces.map((path) => (
              <code key={path}>Trace: {path}</code>
            ))}
            {[
              ...new Set(
                r.results
                  .filter((t) => ["failed", "timedOut"].includes(t.status))
                  .map((t) => t.file),
              ),
            ].map((file) => (
              <Button
                key={file}
                variant="outline"
                onClick={() =>
                  rerun(file, r.project).catch((e) => setMessage(String(e)))
                }
              >
                Rerun {file}
              </Button>
            ))}
          </div>
        </details>
      ))}
      <h3>Git changes ({view.files.length})</h3>
      {view.diff && (
        <pre className="max-h-96 overflow-auto">
          {view.diff.split("\n").map((line, i) => (
            <span
              key={i}
              className={
                line.startsWith("+")
                  ? "text-emerald-700"
                  : line.startsWith("-")
                    ? "text-destructive"
                    : ""
              }
            >
              {line}
              {"\n"}
            </span>
          ))}
        </pre>
      )}
      {progress.commit && (
        <p>
          Commit {progress.commit} {progress.pushed ? "pushed" : "local"}{" "}
          {progress.pr && `· PR #${progress.pr}`}{" "}
          {progress.comment && `· ADO comment #${progress.comment}`}
        </p>
      )}
      {!!view.files.length && !progress.comment && (
        <>
          {view.files.map((file) => (
            <label key={file} className="row">
              <input
                type="checkbox"
                checked={files.includes(file)}
                onChange={(e) =>
                  select(
                    e.target.checked
                      ? [...files, file]
                      : files.filter((f) => f !== file),
                  )
                }
              />
              {file}
            </label>
          ))}
          <p>
            Commit and push selected files to {view.repo} on {view.branch}, open
            a draft PR into {view.target}, and post its link to {view.ado} #
            {view.ticket}.
          </p>
          {files.length !== view.files.length && (
            <p>Run evidence covers the full checkout, not this subset.</p>
          )}
          <div className="row flex-wrap">
            <Button
              variant="outline"
              onClick={() => {
                select([]);
                setMessage("Draft kept locally. No further changes sent.");
              }}
            >
              Keep draft
            </Button>
            <Button
              disabled={!files.length}
              onClick={() =>
                load({ op: "publish", files, approval: view.approval })
              }
            >
              {progress.commit ? "Approve retry" : "Approve and publish"}
            </Button>
          </div>
        </>
      )}
      <p role="status">{busy ? "Checking delivery…" : message}</p>
    </fieldset>
  );
}
