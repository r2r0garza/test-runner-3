import { access, constants, stat } from "node:fs/promises";
import { delimiter, join, isAbsolute } from "node:path";
export async function executable(name: string, path = process.env.PATH ?? "") {
  const dirs = path.split(delimiter).filter(isAbsolute);
  const extensions =
    process.platform === "win32" ? [".exe", ".cmd", ".bat"] : [""];

  for (const dir of dirs)
    for (const ext of extensions) {
      const file = join(dir, name + ext);
      try {
        await access(file, constants.X_OK);
        if ((await stat(file)).isFile()) return file;
      } catch {
        continue;
      }
    }
}
export async function detectTools(path = process.env.PATH ?? "") {
  return Object.fromEntries(
    await Promise.all(
      ["az", "gh", "claude", "copilot", "codex"].map(
        async (name) => [name, !!(await executable(name, path))] as const,
      ),
    ),
  );
}
