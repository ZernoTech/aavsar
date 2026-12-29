import { ArrowRight, CalendarDays, Sparkles } from "lucide-react";
import { BusinessSummary } from "./BusinessSummary";
import { VenueSummary } from "./VenueSummary";
import type { Inventory } from "../venues/model";
import { displayDate, type Owner } from "./owner";

type OverviewProps = {
  owner: Owner;
  data?: Inventory;
  error: string;
  newBooking: () => void;
  openVenues: () => void;
  openReports: () => void;
  openAccount: () => void;
};

export function Overview({
  owner, data, error, newBooking, openVenues, openReports, openAccount,
}: OverviewProps) {
  const hasVenues = !!data?.venues.length;
  const days = Math.max(
    0,
    Math.ceil((Date.parse(owner.trial_ends_at) - Date.now()) / 86400000),
  );
  const trial = !owner.subscription_status || owner.subscription_status === "Trial";
  const accessEnd = owner.subscription_status === "Grace period"
    ? owner.grace_until
    : owner.paid_until;

  return (
    <>
      <section className="hero">
        <div>
          <small>
            <Sparkles /> OWNER WORKSPACE
          </small>
          <h1>{owner.name}</h1>
          <p>
            {hasVenues
              ? "Manage your locations, spaces and guest capacity."
              : "Let’s get your venue ready for bookings."}
          </p>
          {hasVenues && (
            <button className="gold" onClick={newBooking}>
              New booking <ArrowRight />
            </button>
          )}{" "}
          <button className="gold" onClick={openVenues}>
            {hasVenues ? "Manage venues" : "Set up venue"}
            <ArrowRight />
          </button>
        </div>
      </section>
      <BusinessSummary open={openReports} />
      <div className="grid">
        {data ? (
          <VenueSummary data={data} open={openVenues} />
        ) : (
          <section className="card">
            {error || "Loading venues…"}
          </section>
        )}
        <section className="card trial">
          <div className="row">
            {!trial ? (
              <>
                <h2>Subscription</h2>
                <strong>{owner.subscription_status}</strong>
              </>
            ) : (
              <>
                <h2>Free trial</h2>
                <strong>
                  {days && owner.trial_active ? "Active" : "Ended"}
                </strong>
              </>
            )}
          </div>
          {!trial ? (
            accessEnd && <p>Access until {displayDate(accessEnd)}</p>
          ) : (
            <>
              <div
                className="ring"
                style={{
                  background:
                    "conic-gradient(#207961 " +
                    (days / 30) * 360 +
                    "deg,#e8efea 0)",
                }}
              >
                <div>
                  <b>{days}</b>
                  {days === 1 ? "day left" : "days left"}
                </div>
              </div>
              <p>
                <CalendarDays /> {days ? "Ends" : "Ended"}{" "}
                {displayDate(owner.trial_ends_at)}
              </p>
            </>
          )}
          <button onClick={openAccount}>
            View account <ArrowRight />
          </button>
        </section>
      </div>
    </>
  );
}
