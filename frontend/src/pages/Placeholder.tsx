import { Link } from 'react-router-dom';
import { BottomNav } from '../components/BottomNav';
import { AppShell } from '../components/ui';

/** Stand-in for a designed screen that is not built yet, so no link is dead. */
export default function Placeholder({
  title,
  note,
  public: isPublic = false,
}: {
  title: string;
  note: string;
  public?: boolean;
}) {
  return (
    <AppShell>
      <header className="sticky top-0 z-40 pt-safe bg-surface/80 backdrop-blur-xl shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
        <div className="h-16 px-margin flex items-center gap-2 lg:h-20 lg:px-8 xl:px-10">
          <Link
            aria-label="Back"
            className="w-11 h-11 -ms-3 flex items-center justify-center rounded-full text-on-surface"
            to={isPublic ? '/sign-in' : '/'}
          >
            <span className="material-symbols-outlined text-[22px] flip-rtl">arrow_back</span>
          </Link>
          <h1 className="font-title-md text-title-md text-on-surface truncate">{title}</h1>
        </div>
      </header>
      <main className="flex-1 px-margin pt-space-lg pb-28 lg:px-8 lg:pb-12 xl:px-10">
        <div className="rounded-xl bg-surface-container-lowest p-space-md shadow-sm lg:max-w-[720px]">
          <div className="flex items-start gap-3">
            <span className="material-symbols-outlined text-primary text-[22px]">construction</span>
            <p className="font-body-md text-body-md text-on-surface-variant">{note}</p>
          </div>
        </div>
      </main>
      {!isPublic && <BottomNav />}
    </AppShell>
  );
}
