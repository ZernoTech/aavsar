export type Plan = {
  spaces?: number;
  staff?: number;
  id: string;
  name: string;
  months: number;
  inr: number;
};

export type Owner = {
  plans?: Plan[];
  space_count?: number;
  staff_count?: number;
  renewals?: { at: string; until: string; number: string; plan?: Plan }[];
  current_plan?: Plan;
  requested_plan?: Plan;
  id: string;
  email: string;
  name: string;
  role_code: "OWNER";
  subscription_status: string;
  paid_until?: string;
  grace_until?: string;
  renewal_requested_at?: string;
  trial_active: boolean;
  trial_ends_at: string;
  trial_started_at: string;
};

export const displayDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

export type OwnerWorkspaceProps = {
  owner: Owner;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
};
