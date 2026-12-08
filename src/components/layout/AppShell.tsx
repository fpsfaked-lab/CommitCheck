import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Building2,
  ClipboardList,
  FileSpreadsheet,
  LayoutDashboard,
  Menu,
  Settings,
  ShieldAlert,
  Upload,
  X,
} from 'lucide-react';
import type { NavigationPage } from '../../types/domain';

interface NavItem {
  id: NavigationPage;
  label: string;
  icon: typeof LayoutDashboard;
  count?: number;
  countTone?: 'neutral' | 'danger';
}

interface BreadcrumbItem {
  label: string;
  onClick?: () => void;
}

interface AppShellProps {
  activePage: NavigationPage;
  onNavigate: (page: NavigationPage) => void;
  breadcrumbs: BreadcrumbItem[];
  headerActions?: ReactNode;
  topBanner?: ReactNode;
  counts: {
    suppliers: number;
    overdueCommitments: number;
    highRiskSuppliers: number;
  };
  children: ReactNode;
}

function CommitCheckMark() {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect x="2" y="2" width="20" height="20" rx="4" fill="#2563EB" />
      <path
        d="M7.5 12.5L10.6 15.6L16.8 8.8"
        stroke="#FFFFFF"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function AppShell({
  activePage,
  onNavigate,
  breadcrumbs,
  headerActions,
  topBanner,
  counts,
  children,
}: AppShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);
  const closeDrawerButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!mobileOpen) return;
    closeDrawerButtonRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMobileOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      menuButtonRef.current?.focus();
    };
  }, [mobileOpen]);

  const navItems: NavItem[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    {
      id: 'suppliers',
      label: 'Suppliers',
      icon: Building2,
      count: counts.suppliers > 0 ? counts.suppliers : undefined,
      countTone: 'neutral',
    },
    {
      id: 'commitments',
      label: 'Commitments',
      icon: ClipboardList,
      count: counts.overdueCommitments > 0 ? counts.overdueCommitments : undefined,
      countTone: 'danger',
    },
    { id: 'pipeline', label: 'Data Pipeline', icon: Upload },
    {
      id: 'risk',
      label: 'Risk Analysis',
      icon: ShieldAlert,
      count: counts.highRiskSuppliers > 0 ? counts.highRiskSuppliers : undefined,
      countTone: 'danger',
    },
    { id: 'reports', label: 'Reports', icon: FileSpreadsheet },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const handleSelect = (page: NavigationPage) => {
    onNavigate(page);
    setMobileOpen(false);
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#0B1728] text-slate-200 border-r border-[#162840]">
      <div className="px-5 py-5 border-b border-[#162840]">
        <button
          type="button"
          onClick={() => handleSelect('dashboard')}
          className="flex items-center gap-2.5 text-left w-full group"
        >
          <CommitCheckMark />
          <span className="font-display text-[17px] font-bold tracking-tight text-white whitespace-nowrap">
            CommitCheck
          </span>
        </button>
        <p className="text-[11px] text-slate-400 mt-2 leading-snug tracking-[0.01em]">
          Know who delivers. Know who delays.
        </p>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-0.5 overflow-y-auto" aria-label="Primary navigation">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activePage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelect(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded text-sm font-medium transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-[#172C49] text-white'
                  : 'text-slate-300 hover:bg-[#11223A] hover:text-white'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    isActive ? 'text-blue-400' : 'text-slate-400'
                  }`}
                  aria-hidden="true"
                />
                <span className="truncate tracking-[0.01em]">{item.label}</span>
              </span>
              {item.count !== undefined && (
                <span
                  className={`text-xs font-mono tabular-nums shrink-0 ${
                    item.countTone === 'danger'
                      ? 'text-red-300 font-semibold'
                      : 'text-slate-400'
                  }`}
                  title={
                    item.id === 'commitments'
                      ? `${item.count} overdue`
                      : item.id === 'risk'
                        ? `${item.count} high risk`
                        : `${item.count} total`
                  }
                >
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="px-5 py-4 border-t border-[#162840] text-[11px] text-slate-400 leading-relaxed">
        <p className="font-medium text-slate-300">Industries Vertical</p>
        <p className="mt-0.5">Deterministic scoring · Local persistence</p>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F5F7FA] text-slate-900">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[60] focus:px-3 focus:py-2 focus:bg-[#0B1728] focus:text-white focus:text-xs focus:font-semibold focus:rounded focus:shadow-lg no-print"
      >
        Skip to main content
      </a>

      {/* Desktop fixed sidebar */}
      <aside className="hidden lg:block w-[244px] shrink-0 no-print">
        <div className="fixed inset-y-0 left-0 w-[244px]">{sidebarContent}</div>
      </aside>

      {/* Mobile slide-over sidebar */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex bg-slate-950/50 no-print"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMobileOpen(false);
          }}
        >
          <aside className="w-[260px] max-w-[82vw] h-full relative">
            {sidebarContent}
            <button
              ref={closeDrawerButtonRef}
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="Close navigation menu"
              className="absolute top-4 right-3 p-2 text-slate-300 hover:text-white rounded"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </aside>
        </div>
      )}

      {/* Workspace column */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-14 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              ref={menuButtonRef}
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              aria-expanded={mobileOpen}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors shrink-0"
            >
              <Menu className="w-5 h-5" aria-hidden="true" />
            </button>

            <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm min-w-0">
              {breadcrumbs.map((crumb, index) => {
                const isLast = index === breadcrumbs.length - 1;
                return (
                  <span key={`${crumb.label}-${index}`} className="flex items-center gap-2 min-w-0">
                    {index > 0 && (
                      <span className="text-slate-300 select-none" aria-hidden="true">
                        /
                      </span>
                    )}
                    {crumb.onClick && !isLast ? (
                      <button
                        type="button"
                        onClick={crumb.onClick}
                        className="text-slate-500 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
                      >
                        {crumb.label}
                      </button>
                    ) : (
                      <span
                        className={`truncate ${
                          isLast ? 'font-semibold text-slate-900' : 'text-slate-500'
                        }`}
                      >
                        {crumb.label}
                      </span>
                    )}
                  </span>
                );
              })}
            </nav>
          </div>

          {headerActions && (
            <div className="flex items-center gap-2.5 shrink-0">{headerActions}</div>
          )}
        </header>

        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 focus:outline-none"
        >
          {topBanner}
          {children}
        </main>
      </div>
    </div>
  );
}
