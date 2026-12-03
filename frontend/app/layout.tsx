import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Organization HRMS",
  description:
    "Organize employee information and manage everyday HR tasks in one workspace for your organization.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body className="flex min-h-dvh flex-col bg-white font-sans text-neutral-950 antialiased">
        {children}
      </body>
    </html>
  );
}
