import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export type GogDriveFile = {
  id: string;
  name?: string;
  mimeType?: string;
  size?: string;
};

export type GogExecOptions = {
  account?: string;
  dryRun?: boolean;
};

function accountArgs(account?: string): string[] {
  const a = account?.trim() || process.env.GOG_ACCOUNT?.trim();
  return a ? ["-a", a] : [];
}

async function runGogJson(
  args: string[],
  opts: GogExecOptions = {},
): Promise<Record<string, unknown>> {
  const full = [
    ...accountArgs(opts.account),
    ...(opts.dryRun ? ["-n"] : []),
    "--json",
    "--no-input",
    ...args,
  ];
  try {
    const { stdout } = await execFileAsync("gog", full, {
      maxBuffer: 32 * 1024 * 1024,
      env: process.env,
    });
    const text = stdout.trim();
    if (!text) return {};
    return JSON.parse(text) as Record<string, unknown>;
  } catch (e: unknown) {
    const err = e as { stderr?: string; stdout?: string; message?: string };
    const detail = [err.stderr, err.stdout, err.message].filter(Boolean).join("\n");
    throw new Error(detail || "gog command failed");
  }
}

function pickDriveFile(payload: Record<string, unknown>): GogDriveFile {
  const file =
    (payload.file as Record<string, unknown> | undefined) ??
    (payload.folder as Record<string, unknown> | undefined) ??
    (payload as Record<string, unknown>);
  const id = typeof file.id === "string" ? file.id : undefined;
  if (!id) {
    throw new Error(`gog response missing file id: ${JSON.stringify(payload).slice(0, 500)}`);
  }
  return {
    id,
    name: typeof file.name === "string" ? file.name : undefined,
    mimeType: typeof file.mimeType === "string" ? file.mimeType : undefined,
    size: typeof file.size === "string" ? file.size : undefined,
  };
}

export async function gogDriveMkdir(
  name: string,
  parentId: string,
  opts: GogExecOptions = {},
): Promise<GogDriveFile> {
  const payload = await runGogJson(["drive", "mkdir", name, "--parent", parentId], opts);
  return pickDriveFile(payload);
}

export async function gogDriveUpload(
  localPath: string,
  parentId: string,
  opts: GogExecOptions = {},
): Promise<GogDriveFile> {
  const payload = await runGogJson(
    ["drive", "upload", localPath, "--parent", parentId],
    opts,
  );
  return pickDriveFile(payload);
}

export async function gogDriveGet(
  fileId: string,
  opts: GogExecOptions = {},
): Promise<GogDriveFile> {
  const payload = await runGogJson(["drive", "get", fileId], opts);
  return pickDriveFile(payload);
}

export async function assertGogDriveReady(account?: string): Promise<void> {
  const args = ["auth", "status", ...accountArgs(account)];
  try {
    await execFileAsync("gog", args, { env: process.env });
  } catch (e: unknown) {
    const err = e as { stderr?: string; message?: string };
    throw new Error(err.stderr?.trim() || err.message || "gog auth status failed");
  }
}
