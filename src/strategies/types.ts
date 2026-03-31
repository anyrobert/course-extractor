import type { Page } from "playwright";

export type SiteCredentials = {
  username: string;
  password: string;
};

/** One course row from the dashboard tabs (Cursos Ativos / Concluídos). */
export type DashboardCourse = {
  title: string;
  /** e.g. lesson counts from the card */
  progressSummary?: string;
  accessUrl?: string;
};

export type DashboardCourseLists = {
  cursosAtivos: DashboardCourse[];
  concluidos: DashboardCourse[];
};

/** Which dashboard tab a course row came from (for the combined menu). */
export type DashboardSection = "ativos" | "concluidos";

/** One lesson link on the course page, usually under a module heading. */
export type CourseLessonLink = {
  title: string;
  href: string;
};

/** Grouped outline for one course (modules → lessons). */
export type CourseModuleOutline = {
  moduleTitle: string;
  statusBadge?: string;
  lessons: CourseLessonLink[];
};

/** One automation strategy per external site (login + future extraction). */
export interface SiteStrategy {
  readonly id: string;
  login(page: Page, credentials: SiteCredentials): Promise<void>;
  /** Optional: list courses from dashboard tabs after login. */
  listDashboardCourses?(page: Page): Promise<DashboardCourseLists>;
  /** Optional: open a course URL and return modules + lesson links (for scraping). */
  listCourseOutline?(page: Page, courseUrl: string): Promise<CourseModuleOutline[]>;
}
