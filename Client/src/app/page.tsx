// import Link from "next/link";
import Image from "next/image";
import { SiteHeader } from "@/components/site-header";
import { PhotoPlaceholder } from "@/components/photo-placeholder";
import { SiteFooter } from "@/components/site-footer";
import {
  site,
  services,
  priceExamples,
  steps,
  reasons,
  gallery,
  heroPhoto,
} from "@/content/site";
import { PlaceOrderLink } from "@/components/place-order-link";

// This is the home page of the DPrince Printing Services website. It includes sections for the hero, services, pricing examples, how it works, why choose DPrince, and a gallery of photos.
const galleryLayout = {
  big: "col-span-2 row-span-2",
  small: "",
  medium: "", // slot 7 used this name; "" keeps it looking exactly as it does today
  wide: "col-span-2",
} as const;

// The Home component renders the main content of the home page, including the hero section, services offered, pricing examples, how it works, why choose DPrince, and a gallery of photos.
export default function Home() {
  return (
    <>
      <SiteHeader />

      <main className="flex-1">
        {/* Hero (animates on load) */}
        <section className="bg-paper">
          <div className="mx-auto grid max-w-6xl items-center gap-8 px-4 py-10 md:py-14 lg:grid-cols-2">
            <div>
              <p className="hero-in text-sm font-semibold uppercase tracking-widest text-brand">
                Ibadan, Nigeria
              </p>
              <h1 className="hero-in hero-in-2 mt-3 font-heading text-4xl font-bold leading-tight text-ink md:text-5xl">
                Printing and branding company in Ibadan
              </h1>
              <p className="hero-in hero-in-3 mt-4 max-w-lg text-lg text-zinc-600">
                Banners, flyers, business cards, branded mugs and gift items,
                made for your business.
              </p>

              <div className="hero-in hero-in-4 mt-6 flex flex-wrap gap-3">
                <PlaceOrderLink className="btn-lift rounded-md bg-brand px-5 py-3 text-sm font-semibold text-white hover:bg-brand-dark">
                  Place an order
                </PlaceOrderLink>
                <a
                  href="#services"
                  className="btn-lift rounded-md border border-zinc-300 bg-white px-5 py-3 text-sm font-semibold text-ink hover:border-brand"
                >
                  See what we print
                </a>
              </div>

              <dl className="hero-in hero-in-5 mt-8 grid gap-4 border-t border-zinc-200 pt-5 sm:grid-cols-3">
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

            <div className="hero-in hero-in-3 relative">
              <div
                aria-hidden="true"
                className="absolute -bottom-3 -right-3 h-full w-full rounded-lg bg-accent"
              />
              <div className="relative aspect-[4/3] w-full">
                {heroPhoto ? (
                  <Image
                    src={heroPhoto.src}
                    alt={heroPhoto.alt}
                    fill
                    priority
                    sizes="(min-width: 1024px) 50vw, 100vw"
                    className="rounded-lg object-cover"
                  />
                ) : (
                  <PhotoPlaceholder
                    label="Hero photo: a finished DPrince job"
                    className="h-full w-full"
                  />
                )}
              </div>
            </div>
          </div>
        </section>

        {/* What we print */}
        <section id="services" className="bg-white">
          <div className="mx-auto max-w-6xl px-4 py-10 md:py-14">
            <h2 className="reveal font-heading text-3xl font-bold text-ink">
              What we print
            </h2>

            <div className="mt-6 grid gap-5 md:grid-cols-2">
              {services.map((service) => (
                <article key={service.id} className="reveal">
                  <div className="group relative aspect-[4/3] w-full overflow-hidden rounded-lg">
                    {service.photo ? (
                      <Image
                        src={service.photo.src}
                        alt={service.photo.alt}
                        fill
                        sizes="(min-width: 768px) 50vw, 100vw"
                        className="object-cover transition-transform duration-500 group-hover:scale-105"
                      />
                    ) : (
                      <PhotoPlaceholder
                        label={service.photoLabel}
                        className="h-full w-full"
                      />
                    )}
                  </div>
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

            <div className="reveal mt-8 rounded-lg bg-accent p-5 text-navy">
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
            <h2 className="reveal font-heading text-3xl font-bold">
              How it works
            </h2>

            <ol className="reveal mt-6 grid gap-x-6 gap-y-7 sm:grid-cols-2 lg:grid-cols-3">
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
            <h2 className="reveal font-heading text-3xl font-bold text-ink">
              Why DPrince
            </h2>

            <div className="reveal mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {reasons.map((reason) => (
                <div
                  key={reason.title}
                  className="card-lift border-t-4 border-accent bg-white p-5"
                >
                  <h3 className="font-semibold text-ink">{reason.title}</h3>
                  <p className="mt-2 text-sm text-zinc-600">{reason.text}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Recent work */}
        <section id="work" className="bg-white">
          <div className="mx-auto max-w-6xl px-4 py-10 md:py-14">
            <h2 className="reveal font-heading text-3xl font-bold text-ink">
              Recent work
            </h2>

            <div className="mt-6 grid auto-rows-[500px] grid-cols-2 gap-3 md:auto-rows-[220px] md:grid-cols-4">
              {gallery.map((item) => (
                <div
                  key={item.label}
                  className={`group reveal relative overflow-hidden rounded-lg ${galleryLayout[item.layout]}`}
                >
                  {item.src ? (
                    <Image
                      src={item.src}
                      alt={item.alt ?? item.label}
                      fill
                      sizes={
                        item.layout === "small"
                          ? "(min-width: 768px) 25vw, 50vw"
                          : "(min-width: 768px) 50vw, 100vw"
                      }
                      className="object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                  ) : (
                    <PhotoPlaceholder
                      label={item.label}
                      className="h-full w-full"
                    />
                  )}
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Call to action */}
        <section className="bg-navy text-white">
          <div className="reveal mx-auto flex max-w-6xl flex-col items-start justify-between gap-5 px-4 py-10 md:flex-row md:items-center md:py-12">
            <div>
              <h2 className="font-heading text-3xl font-bold">
                Ready to print?
              </h2>
              <p className="mt-2 max-w-xl text-white/75">
                Create an account to start your order, or call us on{" "}
                {site.phones[0].display}.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <PlaceOrderLink className="btn-lift rounded-md bg-accent px-5 py-3 text-sm font-semibold text-navy hover:brightness-70">
                Place an order
              </PlaceOrderLink>
              <a
                href={site.phones[0].href}
                className="btn-lift rounded-md border border-white/40 px-5 py-3 text-sm font-semibold hover:border-white"
              >
                Call us
              </a>
            </div>
          </div>
        </section>

        {/* Visit us */}
        <section id="visit" className="bg-paper">
          <div className="mx-auto max-w-4xl px-4 py-10 text-center md:py-14">
            <h2 className="reveal font-heading text-3xl font-bold text-ink">
              Visit us
            </h2>

            <dl className="reveal mt-8 grid gap-6 text-sm sm:grid-cols-2">
              <div>
                <dt className="font-semibold text-ink">Address</dt>
                <dd className="mt-1 text-zinc-600">{site.address}</dd>
              </div>
              <div>
                <dt className="font-semibold text-ink">Opening hours</dt>
                <dd className="mt-1 text-zinc-600">{site.hours}</dd>
              </div>
              <div>
                <dt className="font-semibold text-ink">Phone</dt>
                <dd className="mt-1 text-zinc-600">
                  {site.phones.map((phone, index) => (
                    <span key={phone.href}>
                      {index > 0 && " / "}
                      <a
                        href={phone.href}
                        className="text-brand hover:underline"
                      >
                        {phone.display}
                      </a>
                    </span>
                  ))}
                </dd>
              </div>
              <div>
                <dt className="font-semibold text-ink">Email</dt>
                <dd className="mt-1 text-zinc-600">
                  <a
                    href={`mailto:${site.email}`}
                    className="text-brand hover:underline"
                  >
                    {site.email}
                  </a>
                </dd>
              </div>
            </dl>
          </div>
        </section>
      </main>

      <SiteFooter />
    </>
  );
}