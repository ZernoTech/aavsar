import { useState } from "react";
import {
  Boxes, Building2, CalendarDays, ChartColumn, CircleUserRound, ClipboardList,
  ContactRound, LayoutDashboard, LogOut, ReceiptText, ShieldCheck, UsersRound,
} from "lucide-react";
import { Brand } from "../Brand";
import { useInventory } from "./VenueSummary";
import { lazyScreen, Screen } from "./Screen";
import { Overview } from "./Overview";
import type { OwnerWorkspaceProps } from "./owner";

const Venues = lazyScreen(() => import("../venues").then(m => m.Venues));
const Contacts = lazyScreen(() => import("../contacts").then(m => m.Contacts));
const Calendar = lazyScreen(() => import("../calendar").then(m => m.Calendar));
const Bookings = lazyScreen(() => import("../bookings").then(m => m.Bookings));
const Inventory = lazyScreen(() => import("../inventoryPanel").then(m => m.Inventory));
const Staff = lazyScreen(() => import("../staff").then(m => m.Staff));
const Reports = lazyScreen(() => import("../reports").then(m => m.Reports));
const Expenses = lazyScreen(() => import("../expenses").then(m => m.Expenses));
const Security = lazyScreen(() => import("../security").then(m => m.Security));
const Account = lazyScreen(() => import("./Account").then(m => m.Account));

const pages = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "venues", label: "Venues & spaces", icon: Building2 },
  { id: "customers", label: "Customers", icon: UsersRound },
  { id: "calendar", label: "Calendar", icon: CalendarDays },
  { id: "bookings", label: "Bookings", icon: ClipboardList },
  { id: "inventory", label: "Inventory", icon: Boxes },
  { id: "staff", label: "Staff", icon: ContactRound },
  { id: "reports", label: "Reports", icon: ChartColumn },
  { id: "expenses", label: "Expenses", icon: ReceiptText },
  { id: "security", label: "Users & security", icon: ShieldCheck },
  { id: "account", label: "Account", icon: CircleUserRound },
] as const;

type Page = (typeof pages)[number]["id"];
type Destination =
  | { page: "customers"; starting?: boolean }
  | { page: "calendar"; enquiryId?: string }
  | { page: "bookings"; bookingId?: string }
  | { page: Exclude<Page, "customers" | "calendar" | "bookings"> };

export function Dashboard({ owner, logout, refresh }: OwnerWorkspaceProps) {
  const { data, error, reload } = useInventory();
  const [route, setRoute] = useState<Destination>({ page: "overview" });
  const [message, setMessage] = useState("");
  const { page } = route;

  function navigate(next: Destination) {
    setRoute(next);
    setMessage("");
    window.scrollTo(0, 0);
  }

  const newBooking = () => navigate({ page: "customers", starting: true });
  const viewBooking = (bookingId: string) => navigate({ page: "bookings", bookingId });
  const openReports = () => navigate({ page: "reports" });
  const openAccount = () => navigate({ page: "account" });
  const openStaff = () => navigate({ page: "staff" });
  const signOut = () => logout().catch(() => setMessage("Sign out failed. Please retry."));

  const initials = owner.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((x) => x[0])
    .join("")
    .toUpperCase();
  return (
    <div className="shell">
      <aside>
        <Brand />
        <small>WORKSPACE</small>
        <nav>
          {pages.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              aria-current={page === id ? "page" : undefined}
              onClick={() => navigate({ page: id })}
            >
              <Icon />
              {label}
            </button>
          ))}
        </nav>
        <button className="out" onClick={signOut}>
          <LogOut /> Sign out
        </button>
      </aside>
      <main className="content">
        <header>
          <h2>{pages.find(item => item.id === page)?.label}</h2>
          <button onClick={openAccount} className="profile">
            <span>{initials}</span>Owner
          </button>
        </header>
        <div className="body">
          {error && (
            <div role="status">
              {error}
              <button onClick={reload}>Retry</button>
            </div>
          )}
          {message && <p role="status">{message}</p>}
          <Screen key={page}>
            {page === "overview" && (
              <Overview
                owner={owner}
                data={data}
                error={error}
                newBooking={newBooking}
                openVenues={() => navigate({ page: "venues" })}
                openReports={openReports}
                openAccount={openAccount}
              />
            )}
            {page === "venues" &&
              (data ? (
                <Venues data={data} owner={owner} refresh={reload} />
              ) : (
                !error && <p>Loading venues…</p>
              ))}
            {page === "customers" && (
              <Contacts
                starting={route.starting}
                inventory={data}
                schedule={enquiryId => navigate({ page: "calendar", enquiryId })}
              />
            )}
            {page === "calendar" && data && (
              <Calendar
                inventory={data}
                initial={route.enquiryId ?? ""}
                view={viewBooking}
                newBooking={newBooking}
              />
            )}
            {page === "bookings" && (
              <Bookings
                newBooking={newBooking}
                staffPage={openStaff}
                initialId={route.bookingId ?? ""}
                calendar={() => navigate({ page: "calendar" })}
              />
            )}
            {page === "inventory" && <Inventory business={owner.name} view={viewBooking} />}
            {page === "staff" && (
              <Staff security={() => navigate({ page: "security" })} view={viewBooking} />
            )}
            {page === "reports" && <Reports business={owner.name} view={viewBooking} />}
            {page === "expenses" && <Expenses reports={openReports} />}
            {page === "security" && <Security email={owner.email} staff={openStaff} />}
            {page === "account" && <Account owner={owner} refresh={refresh} logout={signOut} />}
          </Screen>
        </div>
      </main>
    </div>
  );
}
