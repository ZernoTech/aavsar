type RoleInfo = { name: string; description: string; flags: Partial<Flags> };

export const roles: Record<string, RoleInfo> = {
  STAFF: { name: "Staff", description: "View and complete assigned tasks.", flags: {} },
  EVENT_MANAGER: {
    flags: { team: true },
    name: "Event manager",
    description:
      "View and complete team tasks for confirmed and preparing events.",
  },
  STOCK_VIEWER: {
    flags: { stock: true },
    name: "Stock viewer",
    description:
      "Complete assigned tasks and view stock counts without prices or suppliers.",
  },
  ACCOUNTS_VIEWER: {
    flags: { collections: true },
    name: "Accounts viewer",
    description:
      "Complete assigned tasks and view month-to-date collections by method and currency.",
  },
};
export type Role = keyof typeof roles;
export type Member = {
  id: string;
  name: string;
  job: string;
  login_id: string | null;
  active: boolean;
  role: Role;
  access_state: string | null;
};
export type RecordSet = {
  members: Member[];
  edits?: {
    code: string;
    actor: string;
    before_flags: string;
    after_flags: string;
    happened_at: string;
  }[];
  custom?: {
    revision: number;
    archived: boolean;
    code: string;
    name: string;
    team: boolean;
    stock: boolean;
    collections: boolean;
    bookings: boolean;
    manageStages: boolean;
    quotations: boolean;
  }[];
  activity: {
    staff_id: string;
    name: string;
    actor: string | null;
    happened_at: string;
  }[];
  history: {
    staff_id: string;
    actor: string;
    name: string;
    old_role: Role;
    new_role: Role;
    changed_at: string;
  }[];
};

export type CustomRole = NonNullable<RecordSet["custom"]>[number];

export const permissions = {
  team: "View and complete team tasks",
  stock: "View stock counts",
  collections: "View monthly collection totals",
  bookings: "View active bookings and spaces",
  quotations: "View quotation totals and acceptance status",
  manageStages: "Manage booking stages (includes viewing all active bookings)",
};

type Permission = keyof typeof permissions;
type Flags = Pick<CustomRole, Permission>;

export const columns: Record<Permission, string> = {
  team: "Team tasks",
  stock: "Stock counts",
  collections: "Monthly collections",
  bookings: "Active bookings",
  quotations: "Quotation totals",
  manageStages: "Manage stages",
};
export const permissionKeys = Object.keys(permissions) as Permission[];

export function readPermissions(fields: FormData): Flags {
  return {
    team: fields.has("team"),
    stock: fields.has("stock"),
    collections: fields.has("collections"),
    bookings: fields.has("bookings") || fields.has("manageStages"),
    manageStages: fields.has("manageStages"),
    quotations: fields.has("quotations"),
  };
}

export function roleCatalogue(data?: RecordSet) {
  const catalogue = { ...roles };
  for (const c of data?.custom ?? []) {
    catalogue[c.code] = {
      name: c.name,
      flags: c,
      description: [
        c.team
          ? "View and complete team tasks."
          : "View and complete assigned tasks.",
        c.stock && "View stock counts.",
        c.collections && "View month-to-date collections.",
        c.bookings && "View active bookings.",
        c.manageStages && "Start preparation, start and complete events.",
        c.quotations && "View quotation totals.",
      ]
        .filter(Boolean)
        .join(" "),
    };
  }
  const activeRoles = Object.entries(catalogue).filter(
    ([key]) => !data?.custom?.some((c) => c.code === key && c.archived),
  );
  return { catalogue, activeRoles };
}

export function permissionSummary(flags: Flags) {
  return [
    flags.team ? "Team tasks" : "Own tasks",
    flags.stock ? "Stock visible" : "Stock hidden",
    flags.collections ? "Collections visible" : "Collections hidden",
    flags.bookings ? "Bookings visible" : "Bookings hidden",
    flags.manageStages
      ? "Can start preparation, start and complete events"
      : "No booking changes",
    flags.quotations ? "Quotation totals visible" : "Quotation totals hidden",
  ].join(" · ");
}
