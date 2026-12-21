import { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function PWAInstallButton() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(standalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const handleInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  if (isInstalled) return null;

  async function handleInstall() {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
    }
  }

  if (deferredPrompt) {
    return (
      <button
        type="button"
        onClick={() => void handleInstall()}
        className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl bg-[#0B4F4A] text-white text-xs font-semibold hover:opacity-95 transition-opacity"
      >
        <span className="inline-flex items-center gap-2">
          <Download className="w-4 h-4" />
          <span>تثبيت التطبيق على الجهاز</span>
        </span>
        <span className="text-[11px] opacity-85">يعمل بدون اتصال</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl border border-[#0B4F4A]/40 bg-[var(--bg-accent-soft)] text-[var(--ink-primary)] text-xs font-semibold"
        >
          <span className="inline-flex items-center gap-2">
            <Download className="w-4 h-4 text-[#0B4F4A] dark:text-[#7FD1A6]" />
            <span>تثبيت التطبيق على iPhone / iPad</span>
          </span>
        </button>

        {showIOSGuide && (
          <div
            dir="rtl"
            onClick={() => setShowIOSGuide(false)}
            className="fixed inset-0 z-[95] flex items-center justify-center bg-black/50 p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-2xl bg-[var(--bg-surface)] text-[var(--ink-primary)] border border-[var(--border-strong)] p-5 shadow-2xl space-y-3 text-xs"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold">تثبيت التطبيق على iOS</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="إغلاق"
                  className="w-8 h-8 rounded-lg bg-[var(--bg-subtle)] flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="leading-relaxed text-[var(--ink-secondary)]">
                1. اضغط على زر <strong>مشاركة (Share)</strong> في شريط Safari.<br />
                2. مرّر للأسفل واختر <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong>.
              </p>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
