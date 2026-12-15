import type { Metadata } from "next";
import { Toaster } from "sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Market Radar", template: "%s · Market Radar" },
  description: "Market intelligence and opportunity discovery for TNQ Tech",
  icons: { icon: "/brand/icon.svg" },
};

const themeScript = `try{const t=localStorage.getItem('mr-theme');if(t==='dark'||(!t&&matchMedia('(prefers-color-scheme: dark)').matches))document.documentElement.classList.add('dark')}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-GB" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-screen">
        <TooltipProvider>{children}</TooltipProvider>
        <Toaster position="bottom-center" toastOptions={{ className: "!bg-[var(--glass-pop)] !text-fg !border-glass-border backdrop-blur-xl" }} />
      </body>
    </html>
  );
}
