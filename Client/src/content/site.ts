const address =
  "21 Ajiegbe Street, off Ring Road (MKO Abiola Way, behind Dikat Building), Ibadan";

export const site = {
  name: "DPrince Printing Services",
  description:
    "DPrince Printing Services is a printing and branding Company in Ibadan. We specialize in quality printing, customized branding, promotional materials and personalized gift items for individuals, businesses and organizations. Our goal is to bring our customers' ideas to life through quality products and friendly, reliable service.",
  address,
  directionsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`,
  email: "dprincedigitalcraft@gmail.com",
  hours: "Monday to Saturday, 9am to 6pm",
  hoursShort: "Mon to Sat, 9am to 6pm",
  phones: [
    { display: "08105791856", href: "tel:+2348105791856" },
    { display: "09026784230", href: "tel:+2349026784230" },
  ],
  navLinks: [
    { label: "What we print", href: "#services" },
    { label: "How it works", href: "#how" },
    { label: "Why DPrince", href: "#why" },
    { label: "Visit us", href: "#visit" },
  ],
  quickFacts: [
    { label: "Open", value: "Monday to Saturday, 9am to 6pm" },
    { label: "Find us", value: "Ring Road, Ibadan" },
    { label: "We do", value: "Printing, branding and gifts" },
  ],
};