import { useEffect, useState } from "react";
import type { Account, AccountInput, QARequest, QAView } from "../runtime";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Choice } from "./shared";
import { ReviewPanel } from "./ReviewPanel";

export function TestAccounts({ id }: { id: string }) {
  const [env, setEnv] = useState(0),
    [accounts, setAccounts] = useState<Account[]>([]),
    [status, setStatus] = useState(""),
    [busy, setBusy] = useState(true);
  async function load(environment: number, input?: AccountInput) {
    setBusy(true);
    setStatus("");
    try {
      setAccounts(await window.relay.testAccounts(id, environment, input));
      setEnv(environment);
      if (input) setStatus(`${input.role} saved.`);
    } catch (e) {
      setStatus(String(e));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void load(0);
  }, [id]);
  const environments = ["Dev", "Test"];
  return (
    <fieldset className="stack" disabled={busy}>
      <Choice
        label="Show accounts for"
        items={environments}
        value={env}
        disabled={busy}
        onChange={(i) => load(i)}
      />
      <p role="status">{status}</p>
      {accounts.map((a) => (
        <div key={JSON.stringify([env, a])} className="border-b py-2">
          <h3>
            {a.role} · {a.shared ? "Shared" : environments[env]} ·{" "}
            {a.file ? "Existing .env" : "Encrypted"}
          </h3>
          <AccountForm
            account={a}
            environment={environments[env]}
            save={(input) => load(env, input)}
          />
        </div>
      ))}
      <AccountForm
        key={env + ":" + accounts.length}
        environment={environments[env]}
        save={(input) => load(env, input)}
      />
    </fieldset>
  );
}

function AccountForm({
  account,
  environment,
  save,
}: {
  account?: Account;
  environment: string;
  save: (value: AccountInput) => void;
}) {
  const [useFile, setUseFile] = useState(!!account?.file);
  return (
    <details open={!account}>
      <summary className="cursor-pointer">
        {account ? "Edit or add account" : "Configure test account"}
      </summary>
      <form
        autoComplete="off"
        className="stack py-2"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget,
            data = new FormData(form);
          const value = (name: string) => String(data.get(name) ?? "");
          save({
            role: value("role"),
            username: value("username"),
            password: value("password"),
            shared: data.has("shared"),
            ...(useFile
              ? { file: value("file") }
              : { login: value("login"), secret: value("secret") }),
          });
          for (const field of form.querySelectorAll<HTMLInputElement>(
            "[name=login],[name=secret]",
          ))
            field.value = "";
        }}
      >
        <label>
          Role
          <Input
            name="role"
            required
            defaultValue={account?.role}
            placeholder="Producer"
          />
        </label>
        <label className="row">
          <input
            type="checkbox"
            name="shared"
            defaultChecked={account?.shared ?? true}
          />
          Use as the default for Dev and Test
        </label>
        <p>
          Uncheck to save for {environment} only. The other environment’s
          overrides stay unchanged.
        </p>
        <label>
          Username variable
          <Input
            name="username"
            required
            defaultValue={account?.username}
            placeholder="QA_USER"
          />
        </label>
        <label>
          Password variable
          <Input
            name="password"
            required
            defaultValue={account?.password}
            placeholder="QA_PASS"
          />
        </label>
        <Choice
          label="Login source"
          items={["Encrypt in Relay", "Use existing .env"]}
          value={Number(useFile)}
          onChange={(i) => setUseFile(i === 1)}
        />
        {useFile ? (
          <label>
            Absolute .env path
            <Input name="file" required defaultValue={account?.file} />
          </label>
        ) : (
          <>
            <label>
              Username
              <Input name="login" required autoComplete="off" />
            </label>
            <label>
              Password
              <Input
                name="secret"
                type="password"
                autoComplete="new-password"
                required
              />
            </label>
            <p>
              Relay encrypts both values on this device. Saved values are never
              shown again.
            </p>
          </>
        )}
        <Button variant="outline">Save account</Button>
      </form>
    </details>
  );
}

export function DraftRun({
  id,
  url,
  environment,
}: {
  id: string;
  url: string;
  environment: string;
}) {
  const [view, setView] = useState<QAView>(),
    [role, setRole] = useState(""),
    [busy, setBusy] = useState("Checking draft…"),
    [error, setError] = useState("");
  const [revision, refresh] = useState(0);
  async function send(input: QARequest) {
    setBusy(
      {
        suite: "Running the selected suite…",
        inspect: "Checking draft…",
        approve: "Installing dependencies and discovering tests…",
        discover: "Discovering tests…",
        run: view?.ready
          ? "Checking ticket and running draft…"
          : "Preparing dependencies, discovering and running tests…",
      }[input.op],
    );
    setError("");
    try {
      const next = await window.relay.qa(id, input);
      setView(next);
      setRole(
        next.accounts.find((a) => a.role === role)?.role ??
          next.accounts[0]?.role ??
          "",
      );
    } catch (e) {
      setError(String(e).replace(/^.*Error: /, ""));
      if (input.op === "inspect") setView(undefined);
    } finally {
      setBusy("");
      refresh((n) => n + 1);
    }
  }
  useEffect(() => {
    void send({ op: "inspect" });
  }, [id]);
  const account = view?.accounts.find((a) => a.role === role);
  const selection = {
    spec: view?.spec,
    approval: view?.approval,
    project: view?.project,
    role,
  };
  return (
    <>
      <fieldset
        disabled={!!busy}
        className="stack min-w-0 break-words border-b pb-4"
      >
        <div className="row flex-wrap">
          <h3>Draft in {environment}</h3>
          <Button variant="outline" onClick={() => send({ op: "inspect" })}>
            Refresh drafts
          </Button>
        </div>
        <p className="break-all">{url}</p>
        {view && (
          <>
            <Choice
              label="Spec or suite entry point"
              items={view.specs}
              value={view.specs.indexOf(view.spec)}
              onChange={(i) => send({ op: "inspect", spec: view.specs[i] })}
            />
            {view.config && (
              <>
                <p>
                  Playwright {view.version} ·{" "}
                  {view.project || "Default project"} ·{" "}
                  {view.ready ? "Ready" : "Automatic setup"}
                </p>
                <details key={view.approval + view.ready}>
                  <summary className="cursor-pointer">Runtime details</summary>
                  <code className="break-all">{view.cwd}</code>
                  <div className="stack py-2 break-all">
                    <p>Config: {view.config}</p>
                    <p>
                      {view.lock ||
                        "No manifest. Use the pinned Relay runtime outside the checkout."}
                    </p>
                    <p>Install in {view.installDir}</p>
                    {view.commands.map((line) => (
                      <code key={line}>{line}</code>
                    ))}
                    <form
                      className="stack"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void send({
                          op: "inspect",
                          spec: view.spec,
                          project: String(
                            new FormData(e.currentTarget).get("project"),
                          ),
                        });
                      }}
                    >
                      <label>
                        Exact project name
                        <Input
                          list="qa-projects"
                          name="project"
                          defaultValue={view.project}
                        />
                      </label>
                      <datalist id="qa-projects">
                        {view.projects.map((name, i) => (
                          <option key={i} value={name} />
                        ))}
                      </datalist>
                      <Button variant="outline">Update preview</Button>
                    </form>
                    <p>
                      Only approve trusted code. Discovery loads your config and
                      draft. Running gives that code access to the selected
                      account and can create data.
                    </p>
                    {view.ready && (
                      <Button
                        onClick={() => send({ ...selection, op: "approve" })}
                      >
                        Reinstall and discover
                      </Button>
                    )}
                  </div>
                </details>
                {account && (
                  <Choice
                    label="Test account"
                    items={view.accounts.map((a) => a.role)}
                    value={view.accounts.indexOf(account)}
                    onChange={(i) => setRole(view.accounts[i].role)}
                  />
                )}
                {account && (
                  <p>
                    {account.file ? "Existing .env" : "Encrypted in Relay"} ·{" "}
                    {account.shared
                      ? "Shared default for Dev and Test"
                      : `${environment} only`}
                  </p>
                )}
                {!account && (
                  <p>
                    Running without a login. Add one in Applications → Test
                    accounts if needed.
                  </p>
                )}
                <div className="row flex-wrap">
                  <Button
                    variant="outline"
                    onClick={() => send({ ...selection, op: "discover" })}
                  >
                    Discover tests
                  </Button>
                  <Button onClick={() => send({ ...selection, op: "run" })}>
                    Run spec in {environment}
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => send({ ...selection, op: "suite" })}
                  >
                    Run full project in {environment}
                  </Button>
                </div>
              </>
            )}
          </>
        )}
        <p
          role="status"
          className={error ? "text-destructive" : "bg-accent p-2"}
        >
          {busy || error || view?.message}
        </p>
      </fieldset>
      {busy && (
        <Button
          variant="outline"
          onClick={() =>
            window.relay
              .review(id, { op: "cancel" })
              .catch((e) => setError(String(e)))
          }
        >
          Cancel check
        </Button>
      )}
      {!busy && (
        <ReviewPanel
          key={revision}
          id={id}
          rerun={async (spec, project) => {
            const preview = await window.relay.qa(id, {
              op: "inspect",
              spec,
              project,
            });
            if (!preview.config) throw Error(preview.message);
            await send({
              op: "run",
              spec,
              project,
              role,
              approval: preview.approval,
            });
          }}
        />
      )}
    </>
  );
}
