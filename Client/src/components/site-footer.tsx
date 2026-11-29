import Link from "next/link";
import { Wordmark } from "@/components/wordmark";
import { site } from "@/content/site";

export function SiteFooter() {
  return (
    <footer className="bg-navy text-white">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 md:grid-cols-3">
        <div>
          <Wordmark light />
          <p className="mt-4 max-w-xs text-sm text-white/70">
            {site.description}
          </p>
        </div>

        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wider text-accent">
            Explore
          </h2>
          <ul className="mt-3 space-y-2 text-sm text-white/80">
            {site.navLinks.map((link) => (
              <li key={link.href}>
                <Link href={`/${link.href}`} className="hover:text-white">
                  {link.label}
                </Link>
              </li>
            ))}
            <li>
              <Link href="/login" className="hover:text-white">
                Log in
              </Link>
            </li>
            <li>
              <Link href="/register" className="hover:text-white">
                Register
              </Link>
            </li>
          </ul>
        </div>

        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wider text-accent">
            Contact
          </h2>
          <address className="mt-3 space-y-2 text-sm not-italic text-white/80">
            <p>{site.address}</p>
            <p>{site.hours}</p>
            <p>
              {site.phones.map((phone, index) => (
                <span key={phone.href}>
                  {index > 0 && " / "}
                  <a href={phone.href} className="hover:text-white">
                    {phone.display}
                  </a>
                </span>
              ))}
            </p>
            <p>
              <a href={`mailto:${site.email}`} className="hover:text-white">
                {site.email}
              </a>
            </p>
            {/* Social media links go here once you have them. */}
          </address>
        </div>
      </div>

      <div className="border-t border-white/10">
        <p className="mx-auto max-w-6xl px-4 py-4 text-xs text-white/60">
          © DPrince Printing Services.
        </p>
      </div>
    </footer>
  );
}