import "dotenv/config";
import path from "node:path";
import pc from "picocolors";
import { chromium } from "playwright";
import type { Page } from "playwright";
import { promptLine } from "./cli/prompt.js";
import {
  printDownloadResult,
  sectionHeader,
  statusBadge,
} from "./cli/ui.js";
import { downloadLessonAssets } from "./download/download-lesson.js";
import { getStrategy, listStrategies } from "./strategies/registry.js";
import type {
  CourseModuleOutline,
  DashboardCourse,
  DashboardCourseLists,
  DashboardSection,
  SiteCredentials,
  SiteStrategy,
} from "./strategies/types.js";

const DOWNLOADS_DIR = path.join(process.cwd(), "downloads");

function parseArgs(argv: string[]): { strategy: string } {
  const rest = argv.slice(2);
  const strategyFlag = rest.findIndex((a) => a === "--strategy" || a === "-s");
  let strategy = "esmafe";
  if (strategyFlag >= 0 && rest[strategyFlag + 1]) {
    strategy = rest[strategyFlag + 1];
  } else if (rest[0] && !rest[0].startsWith("-")) {
    strategy = rest[0];
  }
  return { strategy };
}

function envBool(name: string, defaultValue: boolean): boolean {
  const v = process.env[name];
  if (v === undefined || v === "") return defaultValue;
  return /^(1|true|yes|on)$/i.test(v);
}

function loadEsmafeCredentials(): SiteCredentials {
  const username = process.env.ESMAFE_USERNAME?.trim();
  const password = process.env.ESMAFE_PASSWORD ?? "";
  if (!username) {
    throw new Error(
      "Set ESMAFE_USERNAME and ESMAFE_PASSWORD in .env (see .env.example).",
    );
  }
  if (!password) {
    throw new Error("ESMAFE_PASSWORD is empty.");
  }
  return { username, password };
}

async function main(): Promise<void> {
  const { strategy: strategyId } = parseArgs(process.argv);
  if (process.argv.includes("--help") || process.argv.includes("-h")) {
    console.log(`Usage: npm run dev -- [strategy]

Strategies: ${listStrategies().join(", ")}

Options:
  -s, --strategy <id>   Site strategy (default: esmafe)

Environment:
  ESMAFE_USERNAME, ESMAFE_PASSWORD  Required for esmafe
  HEADLESS=true|false               Default false (headed browser for local dev)
`);
    process.exit(0);
  }

  const strategy = getStrategy(strategyId);
  const credentials = loadCredentialsForStrategy(strategyId);

  const headless = envBool("HEADLESS", false);

  const browser = await chromium.launch({ headless });
  const context = await browser.newContext({
    locale: "pt-BR",
    viewport: { width: 1280, height: 800 },
  });
  const page = await context.newPage();

  try {
    await strategy.login(page, credentials);
    console.log(`${pc.green("✔")} ${pc.dim(`[${strategy.id}]`)} Login completed.`);

    if (
      typeof strategy.listDashboardCourses === "function" &&
      typeof strategy.listCourseOutline === "function"
    ) {
      await runInteractiveCourseFlow(page, strategy);
    } else if (typeof strategy.listDashboardCourses === "function") {
      console.log(`${pc.dim("⏳")} ${pc.dim(`[${strategy.id}]`)} Listing courses…`);
      const lists = await strategy.listDashboardCourses(page);
      printDashboardCourses(lists);
    }

    console.log(`${pc.dim(`[${strategy.id}]`)} Session ended.`);
  } finally {
    await browser.close();
  }
}

type FlatCourseOption = {
  n: number;
  section: DashboardSection;
  label: string;
  course: DashboardCourse;
};

function buildFlatCourseOptions(lists: DashboardCourseLists): FlatCourseOption[] {
  const out: FlatCourseOption[] = [];
  let n = 1;
  for (const c of lists.cursosAtivos) {
    out.push({
      n: n++,
      section: "ativos",
      label: "Ativo",
      course: c,
    });
  }
  for (const c of lists.concluidos) {
    out.push({
      n: n++,
      section: "concluidos",
      label: "Concluído",
      course: c,
    });
  }
  return out;
}

function printNumberedCourseMenu(options: FlatCourseOption[]): void {
  console.log(sectionHeader("Cursos"));
  if (options.length === 0) {
    console.log(pc.dim("  (no courses found — check dashboard tabs)\n"));
    return;
  }
  for (const o of options) {
    const num = pc.bold(pc.white(` ${String(o.n).padStart(2)}.`));
    const badge = statusBadge(o.label);
    console.log(`${num} ${badge}  ${o.course.title}`);
    if (o.course.progressSummary) {
      console.log(pc.dim(`       ${o.course.progressSummary}`));
    }
  }
  console.log("");
}

function printModuleOutline(outline: CourseModuleOutline[]): void {
  const withLessons = outline.filter((m) => m.lessons.length > 0);
  console.log(sectionHeader("Lessons by Module"));
  if (withLessons.length === 0) {
    console.log(pc.dim("  (no lesson links found)\n"));
    return;
  }
  for (const mod of withLessons) {
    const badge = mod.statusBadge ? `  ${pc.dim(`[${mod.statusBadge}]`)}` : "";
    console.log(`\n  ${pc.bold(pc.yellow(mod.moduleTitle))}${badge}`);
    mod.lessons.forEach((l, i) => {
      const num = pc.dim(`${String(i + 1).padStart(3)}.`);
      console.log(`    ${num} ${l.title}`);
      console.log(`        ${pc.dim(pc.underline(l.href))}`);
    });
  }
  console.log("");
}

async function runInteractiveCourseFlow(page: Page, strategy: SiteStrategy): Promise<void> {
  const listDashboard = strategy.listDashboardCourses!;
  const listOutline = strategy.listCourseOutline!;

  while (true) {
    console.log(`${pc.dim("⏳")} Loading dashboard course lists…`);
    const lists = await listDashboard(page);
    const options = buildFlatCourseOptions(lists);
    printNumberedCourseMenu(options);

    const pick = await promptLine(
      `${pc.cyan("❯")} Course # ${pc.dim('("r" refresh, "q" quit)')}: `,
    );
    if (/^q$/i.test(pick)) break;
    if (/^r$/i.test(pick)) continue;

    const num = Number.parseInt(pick, 10);
    if (!Number.isFinite(num) || num < 1 || num > options.length) {
      console.log(pc.red("  ✘ Invalid number. Try again.\n"));
      continue;
    }

    const chosen = options.find((o) => o.n === num);
    if (!chosen) continue;

    const courseUrl = chosen.course.accessUrl?.trim();
    if (!courseUrl) {
      console.log(
        pc.yellow("  ⚠ No course URL found (missing ACESSE O CURSO link). Pick another or refresh.\n"),
      );
      continue;
    }

    courseSession: while (true) {
      const outline = await listOutline(page, courseUrl);
      printModuleOutline(outline);

      const lessonDl = await promptLine(
        `${pc.cyan("❯")} Lesson URL to download ${pc.dim('(empty = skip, "b" = back, "q" = quit)')}: `,
      );
      if (/^q$/i.test(lessonDl)) return;
      if (/^b$/i.test(lessonDl)) break courseSession;

      const lessonUrlRaw = lessonDl.trim();
      if (lessonUrlRaw) {
        try {
          const u = new URL(lessonUrlRaw);
          if (!u.hostname.endsWith("esmafe.com")) {
            console.log(pc.yellow("  ⚠ Only https://www.esmafe.com/… lesson URLs are supported.\n"));
          } else {
            console.log(`${pc.dim("⏳")} Fetching media…`);
            const result = await downloadLessonAssets(page, u.href, DOWNLOADS_DIR);
            printDownloadResult(result);
          }
        } catch (e) {
          console.log(
            pc.red(`  ✘ Download failed: ${e instanceof Error ? e.message : String(e)}\n`),
          );
        }
      }

      console.log(pc.dim("  Showing lesson list again…\n"));
    }
  }
}

function printDashboardCourses(lists: DashboardCourseLists): void {
  const fmt = (courses: DashboardCourse[], badge: string): void => {
    if (courses.length === 0) {
      console.log(pc.dim("  (none)"));
      return;
    }
    for (let i = 0; i < courses.length; i++) {
      const c = courses[i];
      const num = pc.bold(pc.white(` ${String(i + 1).padStart(2)}.`));
      console.log(`${num} ${statusBadge(badge)}  ${c.title}`);
      if (c.progressSummary) console.log(pc.dim(`       ${c.progressSummary}`));
    }
  };

  console.log(sectionHeader("Cursos Ativos"));
  fmt(lists.cursosAtivos, "Ativo");
  console.log(sectionHeader("Concluídos"));
  fmt(lists.concluidos, "Concluído");
  console.log("");
}

function loadCredentialsForStrategy(strategyId: string): SiteCredentials {
  if (strategyId === "esmafe") return loadEsmafeCredentials();
  throw new Error(`No credential loader for strategy "${strategyId}".`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
