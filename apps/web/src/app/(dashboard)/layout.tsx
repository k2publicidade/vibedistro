import { TopBar } from '@/components/layout/top-bar';

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-background">
      <TopBar />
      <main className="mx-auto max-w-[1440px] px-5 pb-24 pt-8 sm:px-8">{children}</main>
    </div>
  );
}
