import Link from "next/link";
import { SiteHeader } from "@/components/site-header";
import { PhotoPlaceholder } from "@/components/photo-placeholder";
import { site } from "@/content/site";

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

            {/* Photo, with a yellow block offset behind it */}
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
      </main>
    </>
  );
}