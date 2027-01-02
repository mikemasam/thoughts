import Button from "@/components/form/Button";

export const primary = "!bg-blue-600 hover:!bg-blue-500 !text-white !border-transparent !rounded-lg !px-5 !py-3 justify-center font-semibold";

export default function WelcomeHeroSection({ start }: { start: () => void }) {
  return (
    <div className="grid w-full max-w-5xl items-center gap-12 md:grid-cols-2">
      <section>
        <h1 className="text-4xl font-semibold tracking-tight lg:text-5xl leading-tight">
          Your database<br />workspace
        </h1>
        <p className="mt-5 max-w-sm leading-7 text-text-muted">
          Browse tables, run SQL and pick up where you left off.
        </p>
        <ol className="my-8 space-y-5">
          {[
            ["Create your local account", "Choose a password for this workspace."],
            ["Connect to PostgreSQL", "Have your server address, database name and database credentials ready."],
          ].map(([title, note], index) => (
            <li key={title} className="flex gap-3">
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-accent/10 text-xs font-semibold text-accent">{index + 1}</span>
              <div>
                <p className="font-medium">{title}</p>
                <p className="mt-1 max-w-xs text-sm leading-5 text-text-muted">{note}</p>
              </div>
            </li>
          ))}
        </ol>
        <Button className={primary} onClick={start}>
          Get started <span aria-hidden className="material-symbols-outlined !text-lg">arrow_forward</span>
        </Button>
      </section>
      <div aria-hidden className="hidden md:block relative">
        <div className="absolute inset-0 blur-3xl bg-blue-500/15 rounded-full" />
        <div className="relative overflow-hidden rounded-2xl border border-white/15 bg-[#101722] text-slate-200 shadow-2xl">
          <div className="flex items-center gap-2 border-b border-white/10 bg-white/5 px-5 py-4 text-sm">
            <span className="material-symbols-outlined text-blue-400 !text-xl">database</span>
            PostgreSQL <span className="text-slate-500">/</span> sales
          </div>
          <div className="space-y-1.5 p-6 font-mono text-[13px] leading-6">
            <p><span className="text-blue-300">SELECT</span> product, units</p>
            <p><span className="text-blue-300">FROM</span> monthly_sales</p>
            <p><span className="text-blue-300">ORDER BY</span> units <span className="text-blue-300">DESC</span>;</p>
          </div>
          <table className="w-full text-left text-sm">
            <thead className="bg-white/5 text-slate-400"><tr><th className="px-6 py-2 font-medium">product</th><th className="px-6 py-2 font-medium">units</th></tr></thead>
            <tbody>
              {[["Flat white",18],["Cold brew",12],["Espresso",9]].map(([name,count]) => (
                <tr className="border-b border-white/5" key={name}>
                  <td className="px-6 py-3">{name}</td>
                  <td className="px-6 py-3"><div className="flex items-center gap-3"><span className="w-5 tabular-nums">{count}</span><div className="h-1.5 rounded bg-blue-400" style={{width: Number(count)*4}} /></div></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex items-center gap-2 px-6 py-4 text-xs text-slate-400"><span className="size-2 rounded-full bg-emerald-400" />3 rows</div>
        </div>
      </div>
    </div>
  );
}
