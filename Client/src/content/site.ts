const address =
  "21 Ajiegbe Street, off Ring Road (MKO Abiola Way, behind Dikat Building), Ibadan";

export const site = {
  name: "DPrince Printing Services",
  description:
    "DPrince Printing Services is a printing and branding Company in Ibadan. We specialize in quality printing, customized branding, promotional materials and personalized gift items for individuals, businesses and organizations. Our goal is to bring our customers' ideas to life through quality products and friendly, reliable service.",
  address,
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

// This is the content for the home page, which is used in the HomePage component.

type Service = {
  id: string;
  title: string;
  photoLabel: string;
  photo?: { src: string; alt: string };
  items: string[];
};

export const services = [
  {
    id: "printing",
    title: "Printing & Branding",
    photoLabel: "Photo: a large-format print or business cards",
     photo: {
      src: "/service/printing.webp",
      alt: "Printed sticker made by DPrince",
    },
    items: [
      "Large format prints (flex banners, stickers, flyers)",
      "DTF and 3D prints",
      "Roll-up banners",
      "Flyers",
      "Monogram branding",
      "Jotters",
      "Posters",
      "Stickers",
      "Customized t-shirts",
      "ID cards",
      "Exercise books",
      "Business cards",
      "Customized nylon",
      "Signages and billboards",
      "Paper bags",

    ],
  },
  {
    id: "souvenirs",
    title: "Souvenirs & Gift Items",
    photoLabel: "Photo: branded mugs, frames and gift items",
    photo: {
      src: "/service/Souvenirs-1.webp",
      alt: "Branded item gifts made by DPrince",
    },
    items: [
      "Branded mugs",
      "Branded water bottles",
      "Frames",
      "Throw pillows",
      "Wall clocks",
      "Keyholders",
      "Aprons",
      "Tote bags",
      "Cufflinks",
      "Paper bags",
      "Branded t-shirts",
      "Branded face-caps",
    ],
  },
];

// This is the content for the "Examples of our prices" section on the home page, which is used in the PriceExamples component.
export const priceExamples = {
  title: "Examples of our prices",
  rows: [
    { item: "100 acrylic keyholders", price: "₦35,000" },
    { item: "100 A2 paper bags", price: "₦150,000" },
    { item: "Branded mirror mugs", price: "from about ₦4,000 to ₦6,000" },
  ],
  note: "Prices depend on quantity and design. Request a quotation for an exact price.",
};

// This is the content for the "How it works" section on the home page, which is used in the HowItWorks component.
export const steps = [
  {
    title: "Tell us what you need",
    text: "Describe your job and upload your artwork, or ask us to design it for you.",
  },
  {
    title: "Approve your proof",
    text: "We send you a proof. Ask for changes if you need them, then approve the exact version to print.",
  },
  {
    title: "Accept your quotation",
    text: "We price the job from your size, quantity and material. You can accept it or ask for a revision.",
  },
  {
    title: "Pay by bank transfer",
    text: "Transfer the full amount to our company account and upload your evidence. We confirm once the money arrives.",
  },
  {
    title: "We print and check",
    text: "Printing starts after your approval and confirmed payment. We check the finished work against your proof.",
  },
  {
    title: "Collect or receive",
    text: "Collect your order from our shop, or have our rider deliver it.",
  },
];

// This is the content for the "Why DPrince" section on the home page, which is used in the WhyDPrince component.
export const reasons = [
  {
    title: "Quality you can trust",
    text: "We focus on producing quality printed and branded items that match your approved proof.",
  },
  {
    title: "Your needs come first",
    text: "We listen to what you want and work until the job matches it.",
  },
  {
    title: "Always available",
    text: "Reach us by phone, in person or through your account. We make ourselves available to attend to customer enquiries.",
  },
  {
    title: "Easy customer service",
    text: "One place to talk to us, send your artwork and follow your order.",
  },
];

// Gallery slots. Replace each label with a real photo when you have approved ones.
type GalleryItem = {
  label: string;
  layout: "big" | "small" | "medium";
  src?: string;
  alt?: string;
};

// Slots with a src show the photo. The rest stay placeholders.
export const gallery: GalleryItem[] = [
  {
    label: "Gallery photo 1",
    layout: "big",
    src: "/gallery/gallery-6.webp",
    alt: "Personalised name poster with a gold light background",
  },
  { label: "Gallery photo 2", layout: "small", src: "/gallery/gallery-4.webp"},
  { label: "Gallery photo 3", layout: "small", src: "/gallery/gallery-3.webp", },
  { label: "Gallery photo 4", layout: "big", src: "/gallery/gallery-1.webp" },
  { label: "Gallery photo 5", layout: "small", src:"/gallery/gallery-2.webp", },
  { label: "Gallery photo 6", layout: "small", src: "/gallery/gallery-7.webp", },
  { label: "Gallery photo 7", layout: "medium", src: "/gallery/gallery-9.webp", },
  { label: "Gallery photo 8", layout: "small", src: "/gallery/gallery-8.webp", },
  { label: "Gallery photo 9", layout: "small", src: "/gallery/gallery-10.webp", },
  { label: "Gallery photo 10", layout: "small", src: "/gallery/gallery-11.webp", },
];

export const heroPhoto: { src: string; alt: string } | null = {
  src: "/hero.webp",
  alt: "A finished printing job made at DPrince",
};