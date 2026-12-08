import "dotenv/config";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import pc from "picocolors";
import { chromium } from "playwright";
import { downloadLessonAssets } from "./download/download-lesson.js";
import { sanitizeFolderName } from "./download/sanitize.js";
import {
  assertGogDriveReady,
  gogDriveGet,
  gogDriveMkdir,
  gogDriveUpload,
} from "./drive/gog.js";
import { esmafeStrategy } from "./strategies/esmafe.js";
import type {
  CourseLessonLink,
  CourseModuleOutline,
  DashboardCourse,
  DashboardCourseLists,
  SiteCredentials,
} from "./strategies/types.js";

const DEFAULT_DRIVE_PARENT = "18t8Axt_r9kKS13yN-AYbYlCLPCJcTh8W";
const DEFAULT_COURSE_MATCH = "Direito Previdenciário Contemporâneo";
const TMP_ROOT = path.join(process.cwd(), ".tmp-drive-upload");
const STATE_PATH = path.join(TMP_ROOT, "batch-state.json");

type BatchState = {
  courseUrl: string;
  courseTitle: string;
  driveParentId: string;
  completedLessonHrefs: string[];
  updatedAt: string;
};

type FlatLesson = {
  index: number;
  moduleTitle: string;
  lesson: CourseLessonLink;
};

type CliOptions = {
  courseMatch: string;
  driveParentId: string;
  limit: number | null;
  startIndex: number;
  dryRun: boolean;
  resetState: boolean;
};

function envBool(name: string, defaultValue: boolean): boolean {
  const v = process.env[name];
  if (v === undefined || v === "") return defaultValue;
  return /^(1|true|yes|on)$/i.test(v);
}

function parseArgs(argv: string[]): CliOptions {
  const rest = argv.slice(2);
  let courseMatch = process.env.DRIVE_BATCH_COURSE_MATCH?.trim() || DEFAULT_COURSE_MATCH;
  let driveParentId = process.env.DRIVE_BATCH_PARENT_ID?.trim() || DEFAULT_DRIVE_PARENT;
  let limit: number | null = null;
  let startIndex = 1;
  let dryRun = false;
  let resetState = false;

  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === "--help" || a === "-h") {
      console.log(`Usage: npm run batch:drive -- [options]

Batch-download Esmafe lessons and upload to Google Drive via gog.

Options:
  --course-match <text>   Substring to pick dashboard course (default: env or "${DEFAULT_COURSE_MATCH}")
  --parent <folderId>     Drive parent folder ID (default: ${DEFAULT_DRIVE_PARENT})
  --limit <n>             Process only first N lessons (smoke test)
  --from <n>              1-based lesson index to start at (default: 1)
  --dry-run               Print actions; skip download/upload/delete
  --reset-state           Ignore saved progress in .tmp-drive-upload/batch-state.json

Environment:
  ESMAFE_USERNAME, ESMAFE_PASSWORD   Required
  GOG_ACCOUNT                        Optional gog -a account email
  HEADLESS=true|false                Default false for batch
  DRIVE_BATCH_COURSE_MATCH           Course title substring
  DRIVE_BATCH_PARENT_ID              Drive folder ID
`);
      process.exit(0);
    }
    if (a === "--course-match" && rest[i + 1]) {
      courseMatch = rest[++i];
      continue;
    }
    if (a === "--parent" && rest[i + 1]) {
      driveParentId = rest[++i];
      continue;
    }
    if (a === "--limit" && rest[i + 1]) {
      limit = Number.parseInt(rest[++i], 10);
      continue;
    }
    if (a === "--from" && rest[i + 1]) {
      startIndex = Number.parseInt(rest[++i], 10);
      continue;
    }
    if (a === "--dry-run") {
      dryRun = true;
      continue;
    }
    if (a === "--reset-state") {
      resetState = true;
    }
  }

  return { courseMatch, driveParentId, limit, startIndex, dryRun, resetState };
}

function loadEsmafeCredentials(): SiteCredentials {
  const username = process.env.ESMAFE_USERNAME?.trim();
  const password = process.env.ESMAFE_PASSWORD ?? "";
  if (!username || !password) {
    throw new Error("Set ESMAFE_USERNAME and ESMAFE_PASSWORD in .env");
  }
  return { username, password };
}

function normalizeTitleForMatch(s: string): string {
  return s
    .replace(/\u00a0/g, " ")
    .replace(/[\u2013\u2014\u2212]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function titleMatches(courseTitle: string, needle: string): boolean {
  const hay = normalizeTitleForMatch(courseTitle);
  const n = normalizeTitleForMatch(needle);
  return hay.includes(n) || n.includes(hay);
}

function courseMatches(course: DashboardCourse, needle: string): boolean {
  if (titleMatches(course.title, needle)) return true;
  const href = course.accessUrl ?? "";
  const hrefWords = normalizeTitleForMatch(href)
    .replace(/^https?:\/\/[^/]+/i, "")
    .replace(/[^a-z0-9]+/gi, " ");
  const needleWords = normalizeTitleForMatch(needle)
    .replace(/[^a-z0-9]+/gi, " ")
    .split(" ")
    .filter((w) => w.length >= 5);
  return needleWords.length > 0 && needleWords.every((w) => hrefWords.includes(w));
}

function flattenLessons(outline: CourseModuleOutline[]): FlatLesson[] {
  const out: FlatLesson[] = [];
  let index = 0;
  for (const mod of outline) {
    for (const lesson of mod.lessons) {
      index++;
      out.push({ index, moduleTitle: mod.moduleTitle, lesson });
    }
  }
  return out;
}

function findCourse(
  lists: DashboardCourseLists,
  match: string,
): { course: DashboardCourse; section: string } | null {
  const all = [
    ...lists.cursosAtivos.map((c) => ({ course: c, section: "ativos" })),
    ...lists.concluidos.map((c) => ({ course: c, section: "concluidos" })),
  ];
  const hits = all.filter((x) => courseMatches(x.course, match));
  if (hits.length === 1) return hits[0];
  if (hits.length > 1) {
    const exact = hits.find((x) => normalizeTitleForMatch(x.course.title) === normalizeTitleForMatch(match));
    return exact ?? hits[0];
  }
  return null;
}

async function loadState(): Promise<BatchState | null> {
  try {
    const raw = await readFile(STATE_PATH, "utf8");
    return JSON.parse(raw) as BatchState;
  } catch {
    return null;
  }
}

async function saveState(state: BatchState): Promise<void> {
  await mkdir(TMP_ROOT, { recursive: true });
  state.updatedAt = new Date().toISOString();
  await writeFile(STATE_PATH, `${JSON.stringify(state, null, 2)}\n`, "utf8");
}

async function listLocalFiles(filePaths: string[]): Promise<string[]> {
  const existing: string[] = [];
  for (const p of filePaths) {
    try {
      const st = await stat(p);
      if (st.isFile() && st.size > 0) existing.push(p);
    } catch {
      /* missing */
    }
  }
  return existing;
}

async function rmIfExists(target: string): Promise<void> {
  try {
    await rm(target, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
}

async function verifyUploaded(
  fileId: string,
  localPath: string,
  dryRun: boolean,
  account?: string,
): Promise<void> {
  if (dryRun) return;
  const remote = await gogDriveGet(fileId, { account });
  const local = await stat(localPath);
  if (remote.size) {
    const remoteSize = Number.parseInt(remote.size, 10);
    if (Number.isFinite(remoteSize) && remoteSize > 0 && remoteSize !== local.size) {
      throw new Error(
        `size mismatch for ${path.basename(localPath)}: local=${local.size} remote=${remoteSize}`,
      );
    }
  }
}

async function uploadFilesToDrive(
  files: string[],
  parentId: string,
  dryRun: boolean,
  account?: string,
): Promise<{ localPath: string; fileId: string }[]> {
  const uploaded: { localPath: string; fileId: string }[] = [];
  for (const localPath of files) {
    const base = path.basename(localPath);
    if (dryRun) {
      console.log(pc.dim(`  [dry-run] upload ${base} → parent ${parentId}`));
      uploaded.push({ localPath, fileId: "dry-run" });
      continue;
    }
    const created = await gogDriveUpload(localPath, parentId, { account });
    await verifyUploaded(created.id, localPath, dryRun, account);
    console.log(pc.green(`  ✔ uploaded ${base}`) + pc.dim(` (${created.id})`));
    uploaded.push({ localPath, fileId: created.id });
  }
  return uploaded;
}

async function deleteLessonArtifacts(
  lessonDir: string,
  complementarPaths: string[],
  dryRun: boolean,
): Promise<void> {
  if (dryRun) {
    console.log(pc.dim(`  [dry-run] delete ${lessonDir}`));
    for (const p of complementarPaths) {
      console.log(pc.dim(`  [dry-run] delete ${p}`));
    }
    return;
  }
  await rmIfExists(lessonDir);
  for (const p of complementarPaths) {
    await rmIfExists(p);
  }
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv);
  const credentials = loadEsmafeCredentials();
  const headless = envBool("HEADLESS", false);
  const gogAccount = process.env.GOG_ACCOUNT?.trim();

  console.log(pc.bold("Esmafe → Drive batch"));
  console.log(pc.dim(`  course match: ${opts.courseMatch}`));
  console.log(pc.dim(`  drive parent: ${opts.driveParentId}`));
  if (opts.limit) console.log(pc.dim(`  limit: ${opts.limit} lesson(s)`));
  if (opts.startIndex > 1) console.log(pc.dim(`  from lesson #: ${opts.startIndex}`));
  if (opts.dryRun) console.log(pc.yellow("  dry-run: no download/upload/delete"));

  if (!opts.dryRun) {
    await assertGogDriveReady(gogAccount);
  }

  await mkdir(TMP_ROOT, { recursive: true });

  const browser = await chromium.launch({ headless });
  const context = await browser.newContext({ locale: "pt-BR", viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();

  let state: BatchState | null = opts.resetState ? null : await loadState();

  try {
    await esmafeStrategy.login(page, credentials);
    console.log(pc.green("✔ Login OK"));

    let courseUrl = state?.courseUrl;
    let courseTitle = state?.courseTitle;

    if (!courseUrl) {
      const lists = await esmafeStrategy.listDashboardCourses!(page);
      const hit = findCourse(lists, opts.courseMatch);
      if (!hit?.course.accessUrl?.trim()) {
        throw new Error(`No course matched "${opts.courseMatch}" with an access URL.`);
      }
      courseUrl = hit.course.accessUrl.trim();
      courseTitle = hit.course.title;
      console.log(pc.green(`✔ Course: ${courseTitle}`));
      state = {
        courseUrl,
        courseTitle,
        driveParentId: opts.driveParentId,
        completedLessonHrefs: [],
        updatedAt: new Date().toISOString(),
      };
      await saveState(state);
    } else {
      console.log(pc.green(`✔ Resume course: ${courseTitle}`));
    }

    const outline = await esmafeStrategy.listCourseOutline!(page, courseUrl);
    const lessons = flattenLessons(outline);
    if (lessons.length === 0) throw new Error("No lessons found in course outline.");

    const completed = new Set(state?.completedLessonHrefs ?? []);
    const pending = lessons.filter((l) => !completed.has(l.lesson.href));
    const sliceFrom = Math.max(0, opts.startIndex - 1);
    let queue = pending.slice(sliceFrom);
    if (opts.limit !== null && opts.limit > 0) {
      queue = queue.slice(0, opts.limit);
    }

    console.log(
      pc.dim(
        `  lessons total=${lessons.length} done=${completed.size} queued=${queue.length}`,
      ),
    );

    for (const item of queue) {
      const { index, moduleTitle, lesson } = item;
      const label = `[${index}/${lessons.length}] ${lesson.title}`;
      console.log(`\n${pc.bold(pc.cyan(label))}`);
      console.log(pc.dim(`  module: ${moduleTitle}`));
      console.log(pc.dim(`  ${lesson.href}`));

      if (opts.dryRun) {
        console.log(pc.dim("  [dry-run] skip download/upload"));
        continue;
      }

      const result = await downloadLessonAssets(page, lesson.href, TMP_ROOT);
      const files = await listLocalFiles([
        ...result.downloadedVideos,
        ...result.downloadedPdfs,
        ...result.downloadedComplementarPdfs,
      ]);

      if (files.length === 0) {
        const skipReasons = result.skipped.map((s) => s.reason).join("; ") || "no media";
        console.log(pc.yellow(`  skipped upload: ${skipReasons}`));
        await deleteLessonArtifacts(
          result.dir,
          result.downloadedComplementarPdfs,
          false,
        );
        state!.completedLessonHrefs.push(lesson.href);
        await saveState(state!);
        continue;
      }

      const folderName = sanitizeFolderName(path.basename(result.dir));
      console.log(pc.dim(`  ${files.length} file(s) → Drive folder "${folderName}"`));

      const lessonFolder = await gogDriveMkdir(folderName, opts.driveParentId, {
        account: gogAccount,
      });
      await uploadFilesToDrive(files, lessonFolder.id, false, gogAccount);

      await deleteLessonArtifacts(
        result.dir,
        result.downloadedComplementarPdfs,
        false,
      );
      console.log(pc.dim(`  ✔ removed local temp for lesson`));

      state!.completedLessonHrefs.push(lesson.href);
      await saveState(state!);
    }

    console.log(`\n${pc.green("✔ Batch complete")} (${state?.completedLessonHrefs.length ?? 0}/${lessons.length} lessons)`);
  } finally {
    await browser.close();
  }
}

main().catch((err: unknown) => {
  console.error(pc.red(err instanceof Error ? err.message : String(err)));
  process.exit(1);
});
