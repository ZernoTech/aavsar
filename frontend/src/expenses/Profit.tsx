type Statement = {
  currency: string;
  sales: number;
  direct: number;
  missing: number;
  overhead: number;
  contribution: number | null;
  profit: number | null;
};
export type ProfitData = {
  statements: Statement[];
  categories: Record<string, Record<string, number>>;
};

export const amount = (n: number) =>
  n.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

export function Profit({ data }: { data: ProfitData }) {
  return (
    <section className="profit">
      <h2>Profit & loss</h2>
      <p>
        Closed sales by event start date, less direct costs and operating
        expenses. Includes scheduled costs in this period. This is an operating
        result before tax and financing.
      </p>
      {!data.statements.length && (
        <p>No closed sales or operating expenses for these dates.</p>
      )}
      {data.statements.map((s) => (
        <article className="card record" key={s.currency}>
          <h3>{s.currency} · Operating result</h3>
          {s.missing > 0 && (
            <p role="alert">
              Direct costs missing for {s.missing} closed event(s). Enter costs
              under Event contribution before using the result.
            </p>
          )}
          {Object.entries({
            "Closed sales": s.sales,
            "Recorded direct costs": s.direct,
            "Event contribution before overhead": s.contribution,
            "Operating expenses": s.overhead,
          }).map(([key, value]) => (
            <div className="reportLine" key={key}>
              <span>{key}</span>
              <strong>{value === null ? "Pending" : amount(value)}</strong>
            </div>
          ))}
          {Object.entries(data.categories[s.currency] ?? {}).map(
            ([key, value]) => (
              <div className="reportLine" key={key}>
                <small>↳ {key}</small>
                <span>{amount(value)}</span>
              </div>
            ),
          )}
          <div className="reportLine result">
            <strong>
              {s.profit === null
                ? "Operating result"
                : s.profit < 0
                  ? "Operating loss"
                  : s.profit === 0
                    ? "Break-even"
                    : "Operating profit"}
            </strong>
            <strong>
              {s.profit === null
                ? "Pending"
                : s.currency + " " + amount(Math.abs(s.profit))}
            </strong>
          </div>
          {s.profit !== null && s.sales > 0 && (
            <p>Operating margin · {((s.profit * 100) / s.sales).toFixed(2)}%</p>
          )}
        </article>
      ))}
    </section>
  );
}
