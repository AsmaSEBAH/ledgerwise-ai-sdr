import Link from "next/link";
import { SidebarNav } from "@/components/app-shell/sidebar-nav";
import { UserMenu } from "@/components/app-shell/user-menu";
import { BrandMark } from "@/components/brand-mark";
import { requireSession } from "@/lib/auth/session";

// Shell shared by every signed-in page: top bar, menu, page content.
export default async function AppLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // The proxy has already sent logged-out visitors to /login; this gives us the email for the menu.
  // Reading the session cookie also makes these pages render on each request, never at build time.
  const session = await requireSession();

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-20 flex h-16 shrink-0 items-center justify-between border-b bg-card px-4 md:px-6">
        <Link href="/" className="flex items-center gap-3 rounded-lg">
          <BrandMark />
          <span className="text-sm font-semibold sm:text-base">
            Ledgerwise <span className="font-normal text-muted-foreground">· AI sales assistant</span>
          </span>
        </Link>
        <UserMenu email={session.email} />
      </header>

      <div className="flex flex-1 flex-col md:flex-row">
        <aside className="shrink-0 border-b bg-card md:sticky md:top-16 md:h-[calc(100vh-4rem)] md:w-64 md:border-r md:border-b-0">
          <SidebarNav />
        </aside>
        <main className="flex-1 px-4 py-8 md:px-10 md:py-10">
          <div className="mx-auto max-w-5xl space-y-8">{children}</div>
        </main>
      </div>
    </div>
  );
}
