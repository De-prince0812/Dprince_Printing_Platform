import Link from "next/link";
import { SiteHeader } from "@/components/site-header";
import { PhotoPlaceholder } from "@/components/photo-placeholder";
import { site, services, priceExamples, steps, reasons } from "@/content/site";

export default function Home() {
  return (
    <>
      <SiteHeader />

      <main className="flex-1">
        {/* Hero */}
        <section className="bg-paper">
          <div className="mx-auto grid max-w-6xl items-center gap-8 px-4 py-10 md:py-14 lg:grid-cols-2">
            <div>
              <p className="text-sm font-semibold uppercase tracking-widest text-brand">
                Ibadan, Nigeria
              </p>
              <h1 className="mt-3 font-heading text-4xl font-bold leading-tight text-ink md:text-5xl">
                Printing and branding in Ibadan
              </h1>
              <p className="mt-4 max-w-lg text-lg text-zinc-600">
                Banners, flyers, business cards, branded mugs and gift items,
                made for your business.
              </p>

              <div className="mt-6 flex flex-wrap gap-3">
                <Link
                  href="/register"
                  className="rounded-md bg-brand px-5 py-3 text-sm font-semibold text-white hover:bg-brand-dark"
                >
                  Create an account
                </Link>
                <a
                  href="#services"
                  className="rounded-md border border-zinc-300 bg-white px-5 py-3 text-sm font-semibold text-ink hover:border-brand"
                >
                  See what we print
                </a>
              </div>

              <dl className="mt-8 grid gap-4 border-t border-zinc-200 pt-5 sm:grid-cols-3">
                {site.quickFacts.map((fact) => (
                  <div key={fact.label}>
                    <dt className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                      {fact.label}
                    </dt>
                    <dd className="mt-1 text-sm font-medium text-ink">
                      {fact.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>

            <div className="relative">
              <div
                aria-hidden="true"
                className="absolute -bottom-3 -right-3 h-full w-full rounded-lg bg-accent"
              />
              <PhotoPlaceholder
                label="Hero photo: a finished DPrince job"
                className="relative aspect-[4/3] w-full"
              />
            </div>
          </div>
        </section>

        {/* What we print */}
        <section id="services" className="bg-white">
          <div className="mx-auto max-w-6xl px-4 py-10 md:py-14">
            <h2 className="font-heading text-3xl font-bold text-ink">
              What we print
            </h2>

            <div className="mt-6 grid gap-5 md:grid-cols-2">
              {services.map((service) => (
                <article key={service.id}>
                  <PhotoPlaceholder
                    label={service.photoLabel}
                    className="aspect-[16/9] w-full"
                  />
                  <h3 className="mt-4 font-heading text-xl font-bold text-ink">
                    {service.title}
                  </h3>
                  <ul className="mt-3 flex flex-wrap gap-2">
                    {service.items.map((item) => (
                      <li
                        key={item}
                        className="rounded-full bg-paper px-3 py-1 text-sm text-zinc-700"
                      >
                        {item}
                      </li>
                    ))}
                  </ul>
                </article>
              ))}
            </div>

            <div className="mt-8 rounded-lg bg-accent p-5 text-navy">
              <h3 className="font-heading text-lg font-bold">
                {priceExamples.title}
              </h3>
              <dl className="mt-3 divide-y divide-navy/15">
                {priceExamples.rows.map((row) => (
                  <div
                    key={row.item}
                    className="flex flex-wrap justify-between gap-x-4 py-2 text-sm"
                  >
                    <dt>{row.item}</dt>
                    <dd className="font-semibold">{row.price}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-3 text-sm">{priceExamples.note}</p>
            </div>
          </div>
        </section>

        {/* How it works */}
        <section id="how" className="bg-navy text-white">
          <div className="mx-auto max-w-6xl px-4 py-10 md:py-14">
            <h2 className="font-heading text-3xl font-bold">How it works</h2>

            <ol className="mt-6 grid gap-x-6 gap-y-7 sm:grid-cols-2 lg:grid-cols-3">
              {steps.map((step, index) => (
                <li key={step.title} className="flex gap-4">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent font-bold text-navy">
                    {index + 1}
                  </span>
                  <div>
                    <h3 className="font-semibold">{step.title}</h3>
                    <p className="mt-1 text-sm text-white/75">{step.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Why DPrince */}
        <section id="why" className="bg-paper">
          <div className="mx-auto max-w-6xl px-4 py-10 md:py-14">
            <h2 className="font-heading text-3xl font-bold text-ink">
              Why DPrince
            </h2>

            <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {reasons.map((reason) => (
                <div
                  key={reason.title}
                  className="border-t-4 border-accent bg-white p-5"
                >
                  <h3 className="font-semibold text-ink">{reason.title}</h3>
                  <p className="mt-2 text-sm text-zinc-600">{reason.text}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>
    </>
  );
}