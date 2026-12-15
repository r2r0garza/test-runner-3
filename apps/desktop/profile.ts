import { DatabaseSync } from "node:sqlite";
export type Profile = "Demo" | "Live";
export interface ProfileAPI {
  getProfile(): Promise<Profile>;
  setProfile(value: Profile): Promise<Profile>;
}
function profile(value: unknown): Profile {
  if (value !== "Demo" && value !== "Live") throw Error("Invalid profile");
  return value;
}
export function openProfiles(path: string) {
  const db = new DatabaseSync(path);
  try {
    const version = db.prepare("PRAGMA user_version").get()?.user_version;
    if (version === 0)
      db.exec(`BEGIN IMMEDIATE;
 CREATE TABLE preferences(id INTEGER PRIMARY KEY CHECK(id=1), profile TEXT NOT NULL CHECK(profile IN ('Demo','Live')));
 INSERT INTO preferences VALUES(1,'Demo'); PRAGMA user_version=1; COMMIT;`);
    else if (version !== 1) throw Error("Unsupported Relay database version");
    const read = db.prepare("SELECT profile FROM preferences WHERE id=1");
    const save = db.prepare("UPDATE preferences SET profile=? WHERE id=1");
    return {
      close: () => db.close(),
      request(trusted: boolean, action: string, args: unknown[]) {
        if (!trusted) throw Error("Untrusted sender");
        if (action === "get" && !args.length)
          return profile(read.get()?.profile);
        if (action !== "set" || args.length !== 1)
          throw Error("Invalid profile request");
        const value = profile(args[0]);
        if (save.run(value).changes !== 1) throw Error("Missing profile");
        return value;
      },
    };
  } catch (error) {
    db.close();
    throw error;
  }
}
