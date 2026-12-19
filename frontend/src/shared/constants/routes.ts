export const ROUTES = {
  home: "/",
  login: "/login",
  register: "/students/register",
  forgotPassword: "/forgot-password",
  student: "/student",
  studentDashboard: "/student/dashboard",
  staff: "/staff",
  staffDashboard: "/staff/dashboard",
  superAdmin: "/admin",
  superAdminDashboard: "/admin/dashboard",
  unauthorized: "/unauthorized",
} as const;

export type RouteId = keyof typeof ROUTES;
export type RoutePath = (typeof ROUTES)[RouteId];

export const SECTION_IDS = { about: "about", courses: "courses", how: "how-it-works", contact: "contact" } as const;
