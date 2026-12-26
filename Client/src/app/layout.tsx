
import type { Metadata } from "next";
import "@fontsource-variable/geist/wght.css";
import "@fontsource-variable/fraunces/wght.css";
import "./globals.css";
import { SessionProvider } from "@/components/session-provider";

export const metadata: Metadata = {
  title: "DPrince Printing Services",
  description:
    "Printing and branding in Ibadan: banners, flyers, business cards, branded gifts and more.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col">
        <SessionProvider>{children}</SessionProvider>
      </body>
    </html>
  );
}
